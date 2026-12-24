package controlplane

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"
)

func seedOnlineCodingAdapter(t *testing.T, s *Store, owner, deviceID, deviceName, adapterID, displayName string) {
	t.Helper()
	now := time.Now().Unix()
	dev := agentDevice{
		ID:         deviceID,
		Owner:      owner,
		Name:       deviceName,
		Instance:   "inst-" + deviceID,
		Worker:     "reachable",
		Continuous: "work-orders-v1",
		LastSeen:   now,
	}
	devRaw, _ := json.Marshal(dev)
	if _, err := s.DB.Exec(
		"INSERT OR REPLACE INTO deermate_agent_devices(id, owner, token_hash, data) VALUES(?,?,?,?)",
		deviceID, owner, digest("tok-"+deviceID), string(devRaw),
	); err != nil {
		t.Fatal(err)
	}
	exp := now + 3600
	grant := agentGrant{
		ID:       "grt-" + deviceID,
		Owner:    owner,
		Device:   deviceID,
		Name:     deviceName,
		Instance: dev.Instance,
		Version:  1,
		Active: &agentPolicy{
			Projects:     []string{"proj-1"},
			Operations:   []string{"submit", "continue", "cancel"},
			Duration:     "1h",
			ExpiresAt:    &exp,
			ExpiryPolicy: "reject_new",
		},
	}
	grantRaw, _ := json.Marshal(grant)
	if _, err := s.DB.Exec(
		"INSERT OR REPLACE INTO deermate_agent_grants(id, owner, device, data) VALUES(?,?,?,?)",
		grant.ID, owner, deviceID, string(grantRaw),
	); err != nil {
		t.Fatal(err)
	}
	manifest := AdapterManifest{
		ID:              adapterID,
		DisplayName:     displayName,
		ContractVersion: 1,
		Kind:            "coding",
		Capabilities:    []string{"code.read", "code.write.worktree", "shell.worktree", "session.resume"},
		WriteScope:      "worktree",
		SessionModel:    "native_root",
		Interrupt:       "confirmed",
		OutboundActions: []string{},
		Evidence:        AdapterEvidence{Diff: true, Transcript: "bounded", ValidationHook: true},
	}
	manRaw, _ := json.Marshal(manifest)
	if _, err := s.DB.Exec(
		`INSERT OR REPLACE INTO deermate_agent_adapters
		 (device, adapter, owner, manifest, health, detected_version, health_reason, enabled, is_default, updated)
		 VALUES(?,?,?,?,?,?,?,?,?,?)`,
		deviceID, adapterID, owner, string(manRaw), "ready", "1.0.0", "", 1, 1, now,
	); err != nil {
		t.Fatal(err)
	}
}

func delegationHeaders(userID string) map[string]string {
	return map[string]string{"X-Expected-User-Id": userID}
}

func TestDelegationDraftAndBriefRules(t *testing.T) {
	s := testStore(t)
	srv := testServer(t, s, func(w http.ResponseWriter, r *http.Request) {})
	owner := account(t, s, "owner@example.com", "admin")
	b := session(t, s, owner)

	// Temporary topic cannot create delegation items.
	if _, err := s.DB.Exec(
		"INSERT INTO deermate_topic_memory(owner, thread_id, mode) VALUES(?,?,?)",
		owner.ID, "tmp-thread-1", "temporary",
	); err != nil {
		t.Fatal(err)
	}
	w := request(srv, b, "POST", "/api/me/items/draft", `{"goal":"check queue","source_thread_id":"tmp-thread-1"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 403)

	// Create normal draft; zero work records should be created before confirmation (AC-DL-01).
	w = request(srv, b, "POST", "/api/me/items/draft", `{"goal":"任务队列要不要从 SQLite 换到 Postgres？","operation_id":"op_draft_1"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var resp struct {
		Item DelegationItem `json:"item"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.Item.BriefStatus != delegationBriefDraft || resp.Item.ItemState != delegationStatePreparing {
		t.Fatalf("unexpected draft state: %s / %s", resp.Item.BriefStatus, resp.Item.ItemState)
	}
	if len(resp.Item.Brief.Questions) > 3 {
		t.Fatalf("expected <=3 questions, got %d", len(resp.Item.Brief.Questions))
	}
	var workCount int
	_ = s.DB.QueryRow("SELECT count(*) FROM deermate_work_records WHERE owner=? AND kind='work'", owner.ID).Scan(&workCount)
	if workCount != 0 {
		t.Fatalf("draft must not create executions, got %d", workCount)
	}

	// Reject >3 questions (AC-DL-02).
	tooMany := `{"expected_revision":1,"questions":[
		{"id":"q1","prompt":"p1","default_key":"a","options":[{"key":"a","label":"A"}]},
		{"id":"q2","prompt":"p2","default_key":"a","options":[{"key":"a","label":"A"}]},
		{"id":"q3","prompt":"p3","default_key":"a","options":[{"key":"a","label":"A"}]},
		{"id":"q4","prompt":"p4","default_key":"a","options":[{"key":"a","label":"A"}]}
	]}`
	w = request(srv, b, "PATCH", "/api/me/items/"+resp.Item.ID+"/brief", tooMany, delegationHeaders(owner.ID))
	requireStatus(t, w, 422)

	// One-click apply defaults + rename step succeeds.
	patch := `{"expected_revision":1,"apply_defaults":true,"steps":[
		{"title":"查 SQLite 官方文档","kind":"research","access_mode":"read_only","estimated_calls":1},
		{"title":"核对队列代码","kind":"repo_read","access_mode":"read_only","estimated_calls":1}
	]}`
	w = request(srv, b, "PATCH", "/api/me/items/"+resp.Item.ID+"/brief", patch, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	for _, q := range resp.Item.Brief.Questions {
		if q.AnswerKey != q.DefaultKey {
			t.Fatalf("expected default answer for %s, got %q", q.ID, q.AnswerKey)
		}
	}
	if len(resp.Item.Steps) != 2 || resp.Item.Steps[0].Title != "查 SQLite 官方文档" {
		t.Fatalf("step edit failed: %+v", resp.Item.Steps)
	}
}

func TestDelegationConfirmIdempotencyAndAdmission(t *testing.T) {
	s := testStore(t)
	srv := testServer(t, s, func(w http.ResponseWriter, r *http.Request) {})
	owner := account(t, s, "owner@example.com", "admin")
	b := session(t, s, owner)

	// Without any online coding adapter, confirming a repo_read step fails admission and stays in draft.
	w := request(srv, b, "POST", "/api/me/items/draft", `{"goal":"评估升级 Go 1.25 的影响","template":"decision"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var draft struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &draft)

	w = request(srv, b, "POST", "/api/me/items/"+draft.Item.ID+"/confirm", `{"operation_id":"op_confirm_fail","expected_revision":1}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 409)
	var admErr struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &admErr)
	if admErr.Item.BriefStatus != delegationBriefDraft || admErr.Item.Brief.AdmissionError == "" {
		t.Fatalf("expected draft with admission_error, got %+v", admErr.Item)
	}

	// Register an online authorized Codex adapter and confirm twice with same operation_id (AC-DL-03).
	seedOnlineCodingAdapter(t, s, owner.ID, "dev_mac", "MacBook Pro", "codex", "Codex")
	w = request(srv, b, "POST", "/api/me/items/"+draft.Item.ID+"/confirm", `{"operation_id":"op_confirm_ok","expected_revision":2}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var confirmed struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &confirmed)
	if confirmed.Item.BriefStatus != delegationBriefAdmitted || confirmed.Item.ItemState != delegationStateRunning {
		t.Fatalf("expected admitted/running, got %s/%s", confirmed.Item.BriefStatus, confirmed.Item.ItemState)
	}
	if confirmed.Item.Steps[0].State != "running" || confirmed.Item.Steps[1].State != "pending" {
		t.Fatalf("steps must execute sequentially: %+v", confirmed.Item.Steps)
	}

	// Re-submitting same operation_id returns the same item idempotently.
	w = request(srv, b, "POST", "/api/me/items/"+draft.Item.ID+"/confirm", `{"operation_id":"op_confirm_ok","expected_revision":999}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var replayed struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &replayed)
	if replayed.Item.ID != confirmed.Item.ID {
		t.Fatalf("idempotency mismatch: %s vs %s", replayed.Item.ID, confirmed.Item.ID)
	}

	// Regular user cannot create drafts.
	member := account(t, s, "member@example.com", "user")
	mb := session(t, s, member)
	w = request(srv, mb, "POST", "/api/me/items/draft", `{"goal":"nope"}`, delegationHeaders(member.ID))
	requireStatus(t, w, 403)
	// Regular user GET returns empty list.
	w = request(srv, mb, "GET", "/api/me/items", "", delegationHeaders(member.ID))
	requireStatus(t, w, 200)
}

func TestDelegationFiveStatesAndStopSemantics(t *testing.T) {
	s := testStore(t)
	srv := testServer(t, s, func(w http.ResponseWriter, r *http.Request) {})
	owner := account(t, s, "owner@example.com", "admin")
	b := session(t, s, owner)
	seedOnlineCodingAdapter(t, s, owner.ID, "dev_mac", "MacBook Pro", "codex", "Codex")

	// Create and confirm a code_change item.
	w := request(srv, b, "POST", "/api/me/items/draft", `{"goal":"给 /api/work 补分页并开 PR","template":"code_change"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var created struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &created)
	w = request(srv, b, "POST", "/api/me/items/"+created.Item.ID+"/confirm", `{"operation_id":"op_c1","expected_revision":1}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)

	// Default decision item hides executor on read-only non-failed step (FR-DL-11).
	w = request(srv, b, "POST", "/api/me/items/draft", `{"goal":"比较两个缓存方案","template":"decision"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var decCreated struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &decCreated)
	w = request(srv, b, "POST", "/api/me/items/"+decCreated.Item.ID+"/confirm", `{"operation_id":"op_c2","expected_revision":1}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var decItem struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &decItem)
	if decItem.Item.Steps[0].ExecutorVisible {
		t.Fatalf("expected research step executor hidden by default (FR-DL-11)")
	}

	// Single-shot stop keeps item in needs_you/stop_requested until confirmed (AC-DL-05).
	w = request(srv, b, "POST", "/api/me/items/"+decItem.Item.ID+"/stop", `{"operation_id":"op_stop_1"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var stopping struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &stopping)
	if stopping.Item.ItemState != delegationStateNeedsYou || stopping.Item.NeedsReason != "stop_requested" {
		t.Fatalf("stop request must not fake ended: %s / %s", stopping.Item.ItemState, stopping.Item.NeedsReason)
	}
	// Repeating stop returns idempotently without changing timestamp.
	w = request(srv, b, "POST", "/api/me/items/"+decItem.Item.ID+"/stop", `{"operation_id":"op_stop_2"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var stopping2 struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &stopping2)
	if stopping2.Item.StopRequestedAt != stopping.Item.StopRequestedAt {
		t.Fatalf("stop request must send once")
	}
	// Confirming stop transitions to ended.
	w = request(srv, b, "POST", "/api/me/items/"+decItem.Item.ID+"/confirm-stop", `{}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var stopped struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &stopped)
	if stopped.Item.ItemState != delegationStateEnded {
		t.Fatalf("expected ended after confirm-stop, got %s", stopped.Item.ItemState)
	}

	// Failed write step must refuse fallback_research (AC-DL-12).
	writeStepID := created.Item.Steps[0].ID
	if _, err := s.DB.Exec("UPDATE deermate_delegation_steps SET state='failed', error_message='offline' WHERE id=?", writeStepID); err != nil {
		t.Fatal(err)
	}
	w = request(srv, b, "POST", "/api/me/items/"+created.Item.ID+"/steps/"+writeStepID+"/recover", `{"action":"fallback_research","operation_id":"op_fb_1"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 409)

	// Wait for device works and moves to preparing.
	w = request(srv, b, "POST", "/api/me/items/"+created.Item.ID+"/steps/"+writeStepID+"/recover", `{"action":"wait_device","operation_id":"op_wait_1"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var waited struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &waited)
	if waited.Item.ItemState != delegationStatePreparing || !waited.Item.Steps[0].WaitForDevice {
		t.Fatalf("expected preparing/wait_for_device, got %+v", waited.Item)
	}

	// outcome_unknown accepts explicit reconcile_done only (AC-DL-13).
	if _, err := s.DB.Exec("UPDATE deermate_delegation_steps SET state='outcome_unknown' WHERE id=?", writeStepID); err != nil {
		t.Fatal(err)
	}
	w = request(srv, b, "POST", "/api/me/items/"+created.Item.ID+"/steps/"+writeStepID+"/recover", `{"action":"skip_step","operation_id":"op_skip_bad"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 409)
	w = request(srv, b, "POST", "/api/me/items/"+created.Item.ID+"/steps/"+writeStepID+"/recover", `{"action":"reconcile_done","operation_id":"op_rec_ok"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var rec struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &rec)
	if rec.Item.Steps[0].State != "completed" || rec.Item.Steps[1].State != "running" {
		t.Fatalf("expected step 1 completed and step 2 running: %+v", rec.Item.Steps)
	}

	// Verify context cancellation unused lint avoidance.
	_ = context.Background()
}

func TestAttentionQueueUnifiedAndSorting(t *testing.T) {
	s := testStore(t)
	srv := testServer(t, s, func(w http.ResponseWriter, r *http.Request) {})
	owner := account(t, s, "owner@example.com", "admin")
	b := session(t, s, owner)
	seedOnlineCodingAdapter(t, s, owner.ID, "dev_mac", "MacBook Pro", "codex", "Codex")
	now := time.Now().Unix()

	// Create one item with a decision (earliest deadline), one failed step, and one lease_expiring inbox row.
	w := request(srv, b, "POST", "/api/me/items/draft", `{"goal":"SQLite 换 Postgres","template":"decision"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var itemResp struct {
		Item DelegationItem `json:"item"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &itemResp)
	it := itemResp.Item

	if _, err := s.DB.Exec(
		`INSERT INTO deermate_delegation_decisions
		 (id,item_id,step_id,owner,kind,title,prompt,options_json,recommended_key,allow_default_continue,default_disallow_reason,timeout_sec,deadline_at,quiet_paused,user_held,state,chosen_key,chosen_by,answer_text,revision,created_at,updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"dec_1", it.ID, it.Steps[0].ID, owner.ID, "choice", "两个方案差不多", "请选方向",
		`[{"key":"A","label":"保持 SQLite","recommended":true},{"key":"B","label":"迁 Postgres"}]`,
		"A", 1, "", 1200, now+600, 0, 0, "pending", "", "", "", 1, now, now,
	); err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.Exec(
		"UPDATE deermate_delegation_steps SET state='failed', error_message='MacBook Pro 离线', updated_at=? WHERE id=?",
		now, it.Steps[1].ID,
	); err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.Exec(
		`INSERT INTO deermate_policy_decisions
		 (operation_id,owner,action_kind,intent,rule_verdict,state,expires_at,revision,created,updated)
		 VALUES(?,?,?,?,?,?,?,?,?,?)`,
		"pop_1", owner.ID, "vcs.open_pr",
		`{"action_kind":"vcs.open_pr","target":"mzydmer/deermate#pr","title":"推送草稿 PR"}`,
		"require_approval", "pending_approval", now+3600, 1, now, now,
	); err != nil {
		t.Fatal(err)
	}
	if _, err := s.DB.Exec(
		`INSERT INTO deermate_proactive_inbox
		 (id,owner,source_kind,source_ref_id,dedupe_fingerprint,priority,title,summary,evidence_json,suggested_action_json,state,snoozed_until,deliver_after,occurred_at,created_at,updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		"inb_lease_1", owner.ID, "lease_expiring", "grt-1", "lease:grt-1", "urgent",
		"MacBook Pro 授权将在 24 小时内到期", "请续期", "{}", "{}", "unread", 0, 0, now, now, now,
	); err != nil {
		t.Fatal(err)
	}

	w = request(srv, b, "GET", "/api/me/attention-queue", "", delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	var qResp struct {
		Items []AttentionQueueItem `json:"items"`
		Count int                  `json:"count"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &qResp); err != nil {
		t.Fatal(err)
	}
	if qResp.Count != 4 || len(qResp.Items) != 4 {
		t.Fatalf("expected 4 unified queue items, got %d: %+v", qResp.Count, qResp.Items)
	}
	// Earliest deadline comes first (decide at +600s before approve at +3600s).
	if qResp.Items[0].Kind != "decide" || qResp.Items[1].Kind != "approve" {
		t.Fatalf("expected deadline-sorted decide -> approve, got %s -> %s", qResp.Items[0].Kind, qResp.Items[1].Kind)
	}

	// Resolving the failed step removes it immediately from the unified queue (AC-DL-06).
	w = request(srv, b, "POST", "/api/me/items/"+it.ID+"/steps/"+it.Steps[1].ID+"/recover", `{"action":"skip_step","operation_id":"op_skip_q"}`, delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	w = request(srv, b, "GET", "/api/me/attention-queue", "", delegationHeaders(owner.ID))
	requireStatus(t, w, 200)
	_ = json.Unmarshal(w.Body.Bytes(), &qResp)
	if qResp.Count != 3 {
		t.Fatalf("expected queue count to drop to 3 after recovery, got %d", qResp.Count)
	}
}
