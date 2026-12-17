package controlplane

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestCronScheduleParsingAndMinInterval(t *testing.T) {
	shanghai, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		t.Fatal(err)
	}
	// Valid weekday morning 09:00
	sched, err := ParseCron("0 9 * * 1-5")
	if err != nil {
		t.Fatalf("unexpected cron error: %v", err)
	}
	base := time.Date(2026, 12, 11, 8, 30, 0, 0, shanghai) // Friday 08:30
	upcoming := sched.Upcoming(base, shanghai, 3)
	if len(upcoming) != 3 {
		t.Fatalf("expected 3 upcoming runs, got %d", len(upcoming))
	}
	// Friday 09:00, Monday 09:00, Tuesday 09:00
	if upcoming[0].Weekday() != time.Friday || upcoming[0].Hour() != 9 || upcoming[0].Minute() != 0 {
		t.Fatalf("unexpected first run: %v", upcoming[0])
	}
	if upcoming[1].Weekday() != time.Monday || upcoming[1].Day() != 14 {
		t.Fatalf("expected Monday Dec 14, got %v", upcoming[1])
	}
	if err := sched.ValidateMinInterval(base, shanghai, 15*time.Minute); err != nil {
		t.Fatalf("valid weekday schedule rejected: %v", err)
	}

	// Sunday as 7
	sun, err := ParseCron("30 10 * * 7")
	if err != nil {
		t.Fatalf("sunday=7 should be accepted: %v", err)
	}
	nextSun := sun.Next(base, shanghai)
	if nextSun.Weekday() != time.Sunday || nextSun.Hour() != 10 || nextSun.Minute() != 30 {
		t.Fatalf("expected Sunday 10:30, got %v", nextSun)
	}

	// Reject '?' and too-frequent expressions (< 15 minutes)
	if _, err := ParseCron("0 9 ? * 1-5"); err == nil {
		t.Fatal("expected '?' to be rejected")
	}
	fast, err := ParseCron("*/5 * * * *")
	if err != nil {
		t.Fatalf("parse failed: %v", err)
	}
	if err := fast.ValidateMinInterval(base, shanghai, 15*time.Minute); err == nil {
		t.Fatal("expected */5 cron to be rejected by 15-minute minimum interval")
	}
	quarter, err := ParseCron("*/15 * * * *")
	if err != nil {
		t.Fatalf("parse failed: %v", err)
	}
	if err := quarter.ValidateMinInterval(base, shanghai, 15*time.Minute); err != nil {
		t.Fatalf("expected */15 cron to pass 15-minute minimum interval: %v", err)
	}
}

func TestTriggersCRUDDirectModelExecutionAndIsolation(t *testing.T) {
	s := testStore(t)
	owner := account(t, s, "owner-trig@example.com", "admin")
	other := account(t, s, "other-trig@example.com", "user")
	briefingFixture(t, s, owner, "seed-thread")

	var modelExecCalls atomic.Int32
	srv := testServerWithMockModels(t, s, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/plugins/deermate.triggers/actions/execute" {
			modelExecCalls.Add(1)
			respond(w, 200, map[string]any{
				"ok":        true,
				"thread_id": "thr_scheduled_01",
				"run_id":    "run_scheduled_01",
				"summary":   "已完成例行巡检：发现 2 条待跟进事项。",
				"model":     "deepseek-chat",
			})
			return
		}
		respond(w, 200, map[string]any{})
	})

	bOwner := session(t, s, owner)
	bOther := session(t, s, other)
	hOwner := map[string]string{"X-Expected-User-Id": owner.ID}
	hOther := map[string]string{"X-Expected-User-Id": other.ID}

	// Direct browser access to internal trigger plugin must be blocked (403).
	requireStatus(t, request(srv, bOwner, "POST", "/api/plugins/deermate.triggers/actions/execute", `{}`, hOwner), 403)

	// Reject < 15min cron
	requireStatus(t, request(srv, bOwner, "POST", "/api/me/triggers", `{"title":"高频测试","kind":"new_chat_check","schedule_type":"cron","cron_expr":"*/5 * * * *","timezone":"Asia/Shanghai"}`, hOwner), 422)

	// Create a direct-model cron trigger
	createRes := request(srv, bOwner, "POST", "/api/me/triggers", `{
		"title":"每天晨间待办汇总",
		"prompt":"帮我梳理今天的重点待办和昨天未收尾的工作",
		"kind":"new_chat_check",
		"schedule_type":"cron",
		"cron_expr":"0 9 * * 1-5",
		"timezone":"Asia/Shanghai"
	}`, hOwner)
	requireStatus(t, createRes, 201)
	var created struct {
		Trigger Trigger `json:"trigger"`
	}
	if err := json.Unmarshal(createRes.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.Trigger.ID == "" || created.Trigger.NextFireAt == 0 || len(created.Trigger.UpcomingPreview) != 3 {
		t.Fatalf("unexpected created trigger: %+v", created.Trigger)
	}

	// Cross-owner isolation: other cannot read, patch, or delete owner's trigger
	requireStatus(t, request(srv, bOther, "GET", "/api/me/triggers/"+created.Trigger.ID, "", hOther), 404)
	requireStatus(t, request(srv, bOther, "PATCH", "/api/me/triggers/"+created.Trigger.ID, `{"state":"paused"}`, hOther), 404)
	requireStatus(t, request(srv, bOther, "DELETE", "/api/me/triggers/"+created.Trigger.ID, "", hOther), 404)

	// Optimistic lock mismatch -> 409; valid patch -> 200
	requireStatus(t, request(srv, bOwner, "PATCH", "/api/me/triggers/"+created.Trigger.ID, `{"title":"改名","expected_revision":99}`, hOwner), 409)
	requireStatus(t, request(srv, bOwner, "PATCH", "/api/me/triggers/"+created.Trigger.ID, `{"title":"工作日晨间汇总","expected_revision":1}`, hOwner), 200)

	// Run now -> invokes model executor directly & delivers into proactive inbox
	runRes := request(srv, bOwner, "POST", "/api/me/triggers/"+created.Trigger.ID+"/run-now", `{}`, hOwner)
	requireStatus(t, runRes, 200)
	if modelExecCalls.Load() != 1 {
		t.Fatalf("expected 1 direct model call, got %d", modelExecCalls.Load())
	}

	// Verify inbox received the model execution summary
	inboxRes := request(srv, bOwner, "GET", "/api/me/inbox?tab=actionable", "", hOwner)
	requireStatus(t, inboxRes, 200)
	var inbox struct {
		UnreadCount int                  `json:"unread_count"`
		Items       []ProactiveInboxItem `json:"items"`
	}
	if err := json.Unmarshal(inboxRes.Body.Bytes(), &inbox); err != nil {
		t.Fatal(err)
	}
	if inbox.UnreadCount != 1 || len(inbox.Items) != 1 || inbox.Items[0].SourceKind != "trigger_run" {
		t.Fatalf("expected 1 trigger_run inbox item, got %+v", inbox)
	}

	// Verify workspace-snapshot includes inbox_summary and upcoming_triggers
	snapRes := request(srv, bOwner, "GET", "/api/me/workspace-snapshot", "", hOwner)
	requireStatus(t, snapRes, 200)
	var snap struct {
		InboxSummary     InboxSummary `json:"inbox_summary"`
		UpcomingTriggers []Trigger    `json:"upcoming_triggers"`
	}
	if err := json.Unmarshal(snapRes.Body.Bytes(), &snap); err != nil {
		t.Fatal(err)
	}
	if snap.InboxSummary.UnreadCount != 1 || len(snap.UpcomingTriggers) != 1 {
		t.Fatalf("expected snapshot inbox_summary & upcoming_triggers, got %+v", snap)
	}

	// Mark item done -> unread drops to 0
	actRes := request(srv, bOwner, "POST", "/api/me/inbox/"+inbox.Items[0].ID+"/action", `{"action":"done"}`, hOwner)
	requireStatus(t, actRes, 200)
	inboxAfter := request(srv, bOwner, "GET", "/api/me/inbox?tab=actionable", "", hOwner)
	requireStatus(t, inboxAfter, 200)
	_ = json.Unmarshal(inboxAfter.Body.Bytes(), &inbox)
	if inbox.UnreadCount != 0 {
		t.Fatalf("expected unread_count=0 after done, got %d", inbox.UnreadCount)
	}
}

func TestTriggerAntiReplayMisfireCircuitBreakerAndQuarantine(t *testing.T) {
	s := testStore(t)
	owner := account(t, s, "owner-rel@example.com", "admin")

	var modelCalls atomic.Int32
	var shouldFail atomic.Bool
	srv := testServerWithMockModels(t, s, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/plugins/deermate.triggers/actions/execute" {
			modelCalls.Add(1)
			if shouldFail.Load() {
				respond(w, 502, map[string]any{"ok": false, "error": "upstream provider timeout"})
				return
			}
			respond(w, 200, map[string]any{"ok": true, "thread_id": "t1", "run_id": "r1", "summary": "ok", "model": "deepseek-chat"})
			return
		}
		respond(w, 200, map[string]any{})
	})

	b := session(t, s, owner)
	h := map[string]string{"X-Expected-User-Id": owner.ID}

	// 1. reminder_only trigger fires without calling model
	fireAt := time.Now().Add(2 * time.Minute).Unix()
	res := request(srv, b, "POST", "/api/me/triggers", `{
		"title":"复查发布清单",
		"prompt":"检查版本号与校验和",
		"kind":"reminder_only",
		"schedule_type":"one_off",
		"fire_at":`+jsonInt(fireAt)+`,
		"timezone":"UTC"
	}`, h)
	requireStatus(t, res, 201)
	var c1 struct {
		Trigger Trigger `json:"trigger"`
	}
	_ = json.Unmarshal(res.Body.Bytes(), &c1)

	// Concurrent admission race for the exact same slot -> only 1 succeeds!
	fireNow := time.Unix(fireAt+5, 0)
	var admittedCount atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			trig, run, ok := srv.admitScheduledTrigger(context.Background(), c1.Trigger.ID, fireNow)
			if ok {
				admittedCount.Add(1)
				srv.executeTriggerRun(context.Background(), trig, run, fireNow)
			}
		}()
	}
	wg.Wait()
	if admittedCount.Load() != 1 {
		t.Fatalf("anti-replay barrier failed: expected 1 admission, got %d", admittedCount.Load())
	}
	if modelCalls.Load() != 0 {
		t.Fatalf("reminder_only should never call model, got %d calls", modelCalls.Load())
	}

	// 2. Misfire policy = skip when downtime > 120s
	res2 := request(srv, b, "POST", "/api/me/triggers", `{
		"title":"每小时例行检查",
		"kind":"reminder_only",
		"schedule_type":"cron",
		"cron_expr":"0 * * * *",
		"misfire_policy":"skip",
		"timezone":"UTC"
	}`, h)
	requireStatus(t, res2, 201)
	var c2 struct {
		Trigger Trigger `json:"trigger"`
	}
	_ = json.Unmarshal(res2.Body.Bytes(), &c2)
	missedNow := time.Unix(c2.Trigger.NextFireAt+600, 0) // 10 min late
	_, _, shouldExec := srv.admitScheduledTrigger(context.Background(), c2.Trigger.ID, missedNow)
	if shouldExec {
		t.Fatal("expected misfire_policy=skip to skip missed slot")
	}

	// 3. Circuit breaker: 3 consecutive failures -> state='error' + urgent inbox alert
	shouldFail.Store(true)
	res3 := request(srv, b, "POST", "/api/me/triggers", `{
		"title":"连续失败熔断测试",
		"kind":"new_chat_check",
		"schedule_type":"cron",
		"cron_expr":"0 9 * * *",
		"timezone":"UTC"
	}`, h)
	requireStatus(t, res3, 201)
	var c3 struct {
		Trigger Trigger `json:"trigger"`
	}
	_ = json.Unmarshal(res3.Body.Bytes(), &c3)
	for i := 0; i < 3; i++ {
		requireStatus(t, request(srv, b, "POST", "/api/me/triggers/"+c3.Trigger.ID+"/run-now", `{}`, h), 200)
	}
	detailRes := request(srv, b, "GET", "/api/me/triggers/"+c3.Trigger.ID, "", h)
	requireStatus(t, detailRes, 200)
	var detail struct {
		Trigger Trigger `json:"trigger"`
	}
	_ = json.Unmarshal(detailRes.Body.Bytes(), &detail)
	if detail.Trigger.State != "error" || detail.Trigger.ConsecutiveErrors != 3 {
		t.Fatalf("expected circuit breaker state=error errors=3, got %+v", detail.Trigger)
	}

	// 4. RestoreQuarantine freezes new creations & run-now, allows pausing/deleting
	srv.cfg.RestoreQuarantine = true
	requireStatus(t, request(srv, b, "POST", "/api/me/triggers", `{"title":"冻结期禁止","kind":"reminder_only","schedule_type":"cron","cron_expr":"0 9 * * *"}`, h), 503)
	requireStatus(t, request(srv, b, "POST", "/api/me/triggers/"+c2.Trigger.ID+"/run-now", `{}`, h), 503)
	requireStatus(t, request(srv, b, "PATCH", "/api/me/triggers/"+c2.Trigger.ID, `{"state":"paused"}`, h), 200)
	requireStatus(t, request(srv, b, "DELETE", "/api/me/triggers/"+c2.Trigger.ID, "", h), 200)
}

func TestNotificationGovernorQuietHoursAndRelease(t *testing.T) {
	s := testStore(t)
	owner := account(t, s, "owner-quiet@example.com", "admin")
	srv := testServerWithMockModels(t, s, nil)
	b := session(t, s, owner)
	h := map[string]string{"X-Expected-User-Id": owner.ID}

	// Configure cross-midnight quiet hours 22:30 -> 08:00 in Asia/Shanghai
	profRes := request(srv, b, "GET", "/api/me/personal-profile", "", h)
	requireStatus(t, profRes, 200)
	var prof struct {
		Revision int64 `json:"policy_revision"`
	}
	_ = json.Unmarshal(profRes.Body.Bytes(), &prof)
	requireStatus(t, request(srv, b, "PATCH", "/api/me/personal-profile", `{"timezone":"Asia/Shanghai","expected_revision":`+jsonInt(prof.Revision)+`}`, h), 200)
	requireStatus(t, request(srv, b, "PATCH", "/api/me/notification-preferences", `{
		"quiet_hours_enabled":true,
		"quiet_start_local":"22:30",
		"quiet_end_local":"08:00",
		"allow_urgent_during_quiet":true,
		"daily_proactive_cap":2
	}`, h), 200)

	shanghai, _ := time.LoadLocation("Asia/Shanghai")
	lateNight := time.Date(2026, 12, 14, 23, 15, 0, 0, shanghai)

	// Normal item during quiet hours -> deferred_quiet until next morning 08:00
	item1, created, err := s.DeliverInboxItem(context.Background(), InboxDeliverInput{
		Owner:       owner.ID,
		SourceKind:  "trigger_reminder",
		SourceRefID: "r1",
		DedupeKey:   "fp:1",
		Priority:    "normal",
		Title:       "非紧急夜间提醒",
		Summary:     "明早再看",
	}, lateNight)
	if err != nil || !created || item1.State != "deferred_quiet" {
		t.Fatalf("expected deferred_quiet, got state=%s err=%v", item1.State, err)
	}
	expectedRelease := time.Date(2026, 12, 15, 8, 0, 0, 0, shanghai).Unix()
	if item1.DeliverAfter != expectedRelease {
		t.Fatalf("expected deliver_after=%d, got %d", expectedRelease, item1.DeliverAfter)
	}

	// Dedupe check: same fingerprint returns existing item without duplicating
	dup, created2, err := s.DeliverInboxItem(context.Background(), InboxDeliverInput{
		Owner:       owner.ID,
		SourceKind:  "trigger_reminder",
		SourceRefID: "r1",
		DedupeKey:   "fp:1",
		Priority:    "normal",
		Title:       "重复提醒",
	}, lateNight)
	if err != nil || created2 || dup.ID != item1.ID {
		t.Fatalf("expected dedupe hit, got created=%v id=%s", created2, dup.ID)
	}

	// Urgent item during quiet hours overrides quiet hours -> unread immediately
	urgent, _, err := s.DeliverInboxItem(context.Background(), InboxDeliverInput{
		Owner:       owner.ID,
		SourceKind:  "task_attention",
		SourceRefID: "w1",
		DedupeKey:   "fp:urgent",
		Priority:    "urgent",
		Title:       "任务执行失败需处理",
	}, lateNight)
	if err != nil || urgent.State != "unread" {
		t.Fatalf("expected urgent item to bypass quiet hours, got state=%s err=%v", urgent.State, err)
	}

	// After 08:00 -> ReleaseDueInboxItems promotes deferred_quiet to unread
	morning := time.Date(2026, 12, 15, 8, 1, 0, 0, shanghai)
	released, err := s.ReleaseDueInboxItems(context.Background(), morning)
	if err != nil || released != 1 {
		t.Fatalf("expected 1 released item, got %d err=%v", released, err)
	}
	summary, err := s.InboxSummaryForOwner(owner.ID, morning)
	if err != nil || summary.UnreadCount != 2 || summary.DeferredQuietCount != 0 {
		t.Fatalf("expected unread=2 deferred=0 after morning release, got %+v", summary)
	}
}

func jsonInt(v int64) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func TestTriggersP2AutonomyLevelL2(t *testing.T) {
	s := testStore(t)
	owner := account(t, s, "owner-l2@example.com", "admin")
	srv := testServerWithMockModels(t, s, nil)
	b := session(t, s, owner)
	h := map[string]string{"X-Expected-User-Id": owner.ID}

	// L3 must still be rejected in P2 UI/API
	bad := request(srv, b, "POST", "/api/me/triggers", `{
		"title":"不允许L3",
		"kind":"reminder_only",
		"schedule_type":"cron",
		"cron_expr":"0 9 * * *",
		"autonomy_level":"L3"
	}`, h)
	requireStatus(t, bad, 422)

	// L2 trigger creation and run-now must succeed and mark draft_ready_for_approval
	created := request(srv, b, "POST", "/api/me/triggers", `{
		"title":"L2 待批草稿",
		"kind":"reminder_only",
		"schedule_type":"cron",
		"cron_expr":"0 9 * * *",
		"autonomy_level":"L2"
	}`, h)
	requireStatus(t, created, 201)
	var body struct {
		Trigger Trigger `json:"trigger"`
	}
	_ = json.Unmarshal(created.Body.Bytes(), &body)
	if body.Trigger.AutonomyLevel != "L2" {
		t.Fatalf("expected L2 autonomy_level, got %q", body.Trigger.AutonomyLevel)
	}

	// Patch L1 -> L2 validation works
	patched := request(srv, b, "PATCH", "/api/me/triggers/"+body.Trigger.ID, `{"autonomy_level":"L1","expected_revision":`+jsonInt(body.Trigger.Revision)+`}`, h)
	requireStatus(t, patched, 200)
	_ = json.Unmarshal(patched.Body.Bytes(), &body)
	patchedL2 := request(srv, b, "PATCH", "/api/me/triggers/"+body.Trigger.ID, `{"autonomy_level":"L2","expected_revision":`+jsonInt(body.Trigger.Revision)+`}`, h)
	requireStatus(t, patchedL2, 200)

	runNow := request(srv, b, "POST", "/api/me/triggers/"+body.Trigger.ID+"/run-now", `{}`, h)
	requireStatus(t, runNow, 200)

	inboxRes := request(srv, b, "GET", "/api/me/inbox?tab=actionable&limit=10", "", h)
	requireStatus(t, inboxRes, 200)
	var inboxBody struct {
		Items []struct {
			Evidence map[string]any `json:"evidence"`
		} `json:"items"`
	}
	_ = json.Unmarshal(inboxRes.Body.Bytes(), &inboxBody)
	if len(inboxBody.Items) == 0 {
		t.Fatal("expected inbox item from L2 run-now")
	}
	if inboxBody.Items[0].Evidence["autonomy_level"] != "L2" || inboxBody.Items[0].Evidence["draft_ready_for_approval"] != true {
		t.Fatalf("expected L2 draft_ready_for_approval evidence, got %+v", inboxBody.Items[0].Evidence)
	}
}
