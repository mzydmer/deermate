package controlplane

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func testServerWithMockModels(t *testing.T, s *Store, handler func(w http.ResponseWriter, r *http.Request)) *Server {
	t.Helper()
	return testServer(t, s, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/models":
			respond(w, 200, map[string]any{"models": []map[string]any{{"name": "deepseek-chat"}}})
			return
		case "/api/plugins/deermate.continuous/actions/capabilities":
			respond(w, 200, map[string]any{"contract_version": continuousVersion, "bounded": true})
			return
		}
		if handler != nil {
			handler(w, r)
			return
		}
		respond(w, 200, map[string]any{})
	})
}

func completeFixtureFact(t *testing.T, s *Store, owner, factID, content, category, scope string, expiresAt int64) {
	t.Helper()
	ctx := context.Background()
	op, err := s.AdmitMemory(ctx, owner, "create", "", memoryMutation{
		OperationID: "op-" + strings.ReplaceAll(uuid(), "-", ""),
		Content:     content,
		Category:    category,
		Scope:       scope,
	})
	if err != nil {
		t.Fatal(err)
	}
	op, err = s.claimMemory(ctx, owner, op.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.finishMemory(ctx, op, 1, category, nil); err != nil {
		t.Fatal(err)
	}
	if expiresAt > 0 {
		if _, err = s.DB.Exec("UPDATE deermate_memory_refs SET expires_at=? WHERE owner=? AND id=?", expiresAt, owner, op.FactID); err != nil {
			t.Fatal(err)
		}
	}
	_ = factID
}

func TestWorkEpisodeGenerationTemporaryExclusionAndCrossOwnerIsolation(t *testing.T) {
	s := testStore(t)
	owner := account(t, s, "owner@example.com", "admin")
	other := account(t, s, "other@example.com", "user")

	tx, err := s.DB.Begin()
	if err != nil {
		t.Fatal(err)
	}
	// Normal work record generates episode + per-owner FTS5 and scrubs secret tokens
	w := newWork(owner.ID, "work", "active", "", map[string]any{
		"title":   "修复 DeerMate 控制端路由锁竞争",
		"goal":    "完成路由与记忆双时间轴检查并验证 backend/internal/controlplane/memory_governance.go",
		"project": "deermate",
		"stage":   "completed",
		"outcome": "completed",
		"verified": true,
		"preview": "Updated backend/internal/controlplane/memory_governance.go and tests/test_personal_memory.py cleanly",
		"thread_id": "thread-work-1",
	})
	if err = workPut(tx, &w); err != nil {
		t.Fatal(err)
	}
	if err = upsertWorkEpisodeTx(tx, w); err != nil {
		t.Fatal(err)
	}
	// Secret-containing work record is sanitized
	wSecret := newWork(owner.ID, "work", "active", "", map[string]any{
		"title":     "Leak test",
		"goal":      "Do not leak sk-secret-value-123456 in episodes",
		"project":   "deermate",
		"stage":     "failed",
		"outcome":   "failed",
		"verified":  false,
		"preview":   "failed",
		"thread_id": "thread-work-2",
	})
	if err = workPut(tx, &wSecret); err != nil {
		t.Fatal(err)
	}
	if err = upsertWorkEpisodeTx(tx, wSecret); err != nil {
		t.Fatal(err)
	}
	// Temporary conversation must never create a work episode (MEM-EP-01 / §4.5)
	if _, err = tx.Exec("INSERT INTO deermate_topic_memory(owner,thread_id,mode) VALUES(?,'temporary-ep','temporary')", owner.ID); err != nil {
		t.Fatal(err)
	}
	wTemp := newWork(owner.ID, "work", "active", "", map[string]any{
		"title":     "Temporary task",
		"goal":      "Temporary secretless work",
		"stage":     "completed",
		"outcome":   "completed",
		"thread_id": "temporary-ep",
	})
	if err = workPut(tx, &wTemp); err != nil {
		t.Fatal(err)
	}
	if err = upsertWorkEpisodeTx(tx, wTemp); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}

	srv := testServerWithMockModels(t, s, nil)
	bOwner := session(t, s, owner)
	bOther := session(t, s, other)

	res := request(srv, bOwner, "GET", "/api/me/memory/episodes?q=路由&project=deermate", "", nil)
	requireStatus(t, res, 200)
	var listResp struct {
		Items []WorkEpisode `json:"items"`
	}
	_ = json.Unmarshal(res.Body.Bytes(), &listResp)
	if len(listResp.Items) != 1 || listResp.Items[0].ValidationStatus != "passed" || len(listResp.Items[0].TouchedArtifacts) == 0 {
		t.Fatalf("unexpected episode query result: %s", res.Body.String())
	}

	allRes := request(srv, bOwner, "GET", "/api/me/memory/episodes?limit=10", "", nil)
	requireStatus(t, allRes, 200)
	var allResp struct {
		Items []WorkEpisode `json:"items"`
	}
	_ = json.Unmarshal(allRes.Body.Bytes(), &allResp)
	if len(allResp.Items) != 2 {
		t.Fatalf("expected 2 episodes (temporary skipped), got %d", len(allResp.Items))
	}
	if strings.Contains(allRes.Body.String(), "sk-secret") {
		t.Fatalf("secret leaked into episode response: %s", allRes.Body.String())
	}

	// Cross-owner (MEM-EP-10)
	otherList := request(srv, bOther, "GET", "/api/me/memory/episodes?limit=10", "", nil)
	requireStatus(t, otherList, 200)
	var otherResp struct {
		Items []WorkEpisode `json:"items"`
	}
	_ = json.Unmarshal(otherList.Body.Bytes(), &otherResp)
	if len(otherResp.Items) != 0 {
		t.Fatalf("cross-owner leaked episodes: %+v", otherResp.Items)
	}
	requireStatus(t, request(srv, bOther, "POST", "/api/me/memory/episodes/"+listResp.Items[0].ID+"/archive", `{"operation_id":"cross-arch-1"}`, map[string]string{"X-Expected-User-Id": other.ID}), 404)
}

func TestLessonCategoryAndArchiveVsForgottenBarrier(t *testing.T) {
	s := testStore(t)
	owner := account(t, s, "lesson@example.com", "admin")
	enableMemory(t, s, owner)

	// Fast-path explicit lesson detection
	content, cat, ok := explicitMemory("记住教训：修改数据库表结构前先确认 Python 单测的正则 DDL 提取")
	if !ok || cat != "lesson" || !strings.Contains(content, "修改数据库") {
		t.Fatalf("expected fast-path lesson, got ok=%v cat=%q content=%q", ok, cat, content)
	}

	ctx := context.Background()
	op, err := s.AdmitMemory(ctx, owner.ID, "create", "", memoryMutation{
		OperationID: "lesson-1",
		Content:     "修改 DDL 前不要改动 base Exec 第一段定义",
		Category:    "lesson",
	})
	if err != nil {
		t.Fatal(err)
	}
	op, _ = s.claimMemory(ctx, owner.ID, op.ID)
	if err = s.finishMemory(ctx, op, 1, "lesson", nil); err != nil {
		t.Fatal(err)
	}

	srv := testServerWithMockModels(t, s, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/plugins/deermate.memory/actions/read" {
			respond(w, 200, map[string]any{"items": []map[string]any{{"id": op.FactID, "content": "修改 DDL 前不要改动 base Exec 第一段定义"}}})
			return
		}
		respond(w, 200, map[string]any{})
	})
	b := session(t, s, owner)
	h := map[string]string{"X-Expected-User-Id": owner.ID}

	// Archive and restore (MEM-EP-03)
	requireStatus(t, request(srv, b, "POST", "/api/me/memory/facts/"+op.FactID+"/archive", `{"operation_id":"arch-1"}`, h), 200)
	ref, err := scanMemoryRef(s.DB.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE id=?", op.FactID))
	if err != nil || ref.Status != "archived" || ref.LifecycleState != "archived" || ref.InvalidAt == 0 {
		t.Fatalf("expected archived ref, got %+v err=%v", ref, err)
	}
	requireStatus(t, request(srv, b, "POST", "/api/me/memory/facts/"+op.FactID+"/restore", `{"operation_id":"rest-1"}`, h), 200)
	ref, _ = scanMemoryRef(s.DB.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE id=?", op.FactID))
	if ref.Status != "active" || ref.LifecycleState != "active" || ref.InvalidAt != 0 {
		t.Fatalf("expected restored active ref, got %+v", ref)
	}

	// Forget creates irreversible barrier: restore and archive MUST reject with 409 (MEM-EP-03)
	delOp, err := s.AdmitMemory(ctx, owner.ID, "delete", op.FactID, memoryMutation{OperationID: "del-lesson-1", ExpectedRevision: 1})
	if err != nil {
		t.Fatal(err)
	}
	delOp, _ = s.claimMemory(ctx, owner.ID, delOp.ID)
	_ = s.finishMemory(ctx, delOp, 1, "lesson", nil)
	requireStatus(t, request(srv, b, "POST", "/api/me/memory/facts/"+op.FactID+"/restore", `{"operation_id":"rest-after-forget"}`, h), 409)
	requireStatus(t, request(srv, b, "POST", "/api/me/memory/facts/"+op.FactID+"/archive", `{"operation_id":"arch-after-forget"}`, h), 409)
}

func TestDeterministicStalePatrol(t *testing.T) {
	s := testStore(t)
	owner := account(t, s, "stale@example.com", "admin")
	enableMemory(t, s, owner)
	ctx := context.Background()
	now := time.Now().Unix()

	// 1. Expired TTL fact
	opExp, err := s.AdmitMemory(ctx, owner.ID, "create", "", memoryMutation{OperationID: "exp-1", Content: "临时冲刺阶段任务", Category: "context"})
	if err != nil {
		t.Fatal(err)
	}
	opExp, _ = s.claimMemory(ctx, owner.ID, opExp.ID)
	_ = s.finishMemory(ctx, opExp, 1, "context", nil)
	_, _ = s.DB.Exec("UPDATE deermate_memory_refs SET expires_at=?,updated_at=? WHERE id=?", now-100, now-31*86400, opExp.FactID)

	// 2. Unused ephemeral fact (>14 days old, zero recalls)
	opUnused, err := s.AdmitMemory(ctx, owner.ID, "create", "", memoryMutation{OperationID: "unused-1", Content: "14天未使用的阶段目标", Category: "context"})
	if err != nil {
		t.Fatal(err)
	}
	opUnused, _ = s.claimMemory(ctx, owner.ID, opUnused.ID)
	_ = s.finishMemory(ctx, opUnused, 1, "context", nil)
	_, _ = s.DB.Exec("UPDATE deermate_memory_refs SET expires_at=?,updated_at=?,recall_count=0 WHERE id=?", now+15*86400, now-15*86400, opUnused.FactID)

	// 3. Permanent preference should remain active
	opPref, err := s.AdmitMemory(ctx, owner.ID, "create", "", memoryMutation{OperationID: "pref-1", Content: "回答先给结论再展开细节", Category: "preference"})
	if err != nil {
		t.Fatal(err)
	}
	opPref, _ = s.claimMemory(ctx, owner.ID, opPref.ID)
	_ = s.finishMemory(ctx, opPref, 1, "preference", nil)
	_, _ = s.DB.Exec("UPDATE deermate_memory_refs SET expires_at=0,updated_at=? WHERE id=?", now-60*86400, opPref.FactID)

	if err = s.SweepStaleMemories(ctx, owner.ID, now); err != nil {
		t.Fatal(err)
	}
	refExp, _ := scanMemoryRef(s.DB.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE id=?", opExp.FactID))
	if refExp.Status != "archived" || refExp.StaleReason != "ttl_expired" {
		t.Fatalf("expected ttl_expired archive, got %+v", refExp)
	}
	refUnused, _ := scanMemoryRef(s.DB.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE id=?", opUnused.FactID))
	if refUnused.LifecycleState != "stale_candidate" || refUnused.StaleReason != "unused_ephemeral" {
		t.Fatalf("expected unused_ephemeral stale_candidate, got %+v", refUnused)
	}
	refPref, _ := scanMemoryRef(s.DB.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE id=?", opPref.FactID))
	if refPref.Status != "active" || refPref.LifecycleState != "active" {
		t.Fatalf("permanent preference should stay active, got %+v", refPref)
	}
}

func TestConsolidationLifecycleQuotaEvidenceBarriersUndoAndUncertain(t *testing.T) {
	s := testStore(t)
	owner := account(t, s, "cons@example.com", "admin")
	other := account(t, s, "other-cons@example.com", "user")
	enableMemory(t, s, owner)
	ctx := context.Background()

	// Seed 2 facts
	op1, _ := s.AdmitMemory(ctx, owner.ID, "create", "", memoryMutation{OperationID: "c1", Content: "回复时先给总结再写原因", Category: "preference"})
	op1, _ = s.claimMemory(ctx, owner.ID, op1.ID)
	_ = s.finishMemory(ctx, op1, 1, "preference", nil)

	op2, _ := s.AdmitMemory(ctx, owner.ID, "create", "", memoryMutation{OperationID: "c2", Content: "请不要把测试脚本写入产品目录", Category: "context"})
	op2, _ = s.claimMemory(ctx, owner.ID, op2.ID)
	_ = s.finishMemory(ctx, op2, 1, "context", nil)

	bodies := map[string]string{
		op1.FactID: "回复时先给总结再写原因",
		op2.FactID: "请不要把测试脚本写入产品目录",
	}
	var consolidateCalls atomic.Int32
	srv := testServerWithMockModels(t, s, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/plugins/deermate.memory/actions/read":
			var items []map[string]any
			for id, content := range bodies {
				items = append(items, map[string]any{"id": id, "content": content})
			}
			respond(w, 200, map[string]any{"items": items})
		case "/api/plugins/deermate.memory/actions/apply":
			var req struct {
				OperationID string `json:"operation_id"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			respond(w, 200, map[string]any{"revision": 1, "category": "lesson"})
		case "/api/plugins/deermate.memory/actions/consolidate":
			callNum := consolidateCalls.Add(1)
			var req struct {
				RunID string `json:"run_id"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			if callNum == 2 {
				// Simulate timeout / unconfirmed receipt -> uncertain (MEM-EP-09)
				w.WriteHeader(503)
				return
			}
			// Include 1 valid extract_lesson, 1 valid merge, and 1 hallucinated item without verbatim evidence (MEM-EP-06)
			rawResult, _ := json.Marshal(map[string]any{
				"actions": []map[string]any{
					{
						"action_kind":     "extract_lesson",
						"source_fact_ids": []string{op2.FactID},
						"content":         "不要把测试脚本放进产品目录",
						"category":        "lesson",
						"scope":           "personal",
						"evidence":        "不要把测试脚本写入产品目录",
						"reason":          "提炼为长期避坑教训",
					},
					{
						"action_kind":     "supersede",
						"source_fact_ids": []string{op1.FactID},
						"reason":          "测试归档来源事实以便验证撤销",
					},
					{
						"action_kind":     "merge",
						"source_fact_ids": []string{op1.FactID},
						"content":         "编造的虚假偏好",
						"category":        "preference",
						"scope":           "personal",
						"evidence":        "原文中不存在的幻觉片段",
						"reason":          "应当被校验拒绝",
					},
				},
			})
			_, _ = s.DB.Exec("UPDATE deermate_memory_consolidations SET provider_state='completed',raw_result=? WHERE id=?", string(rawResult), req.RunID)
			respond(w, 200, map[string]any{"known": true, "state": "completed"})
		default:
			respond(w, 200, map[string]any{})
		}
	})

	b := session(t, s, owner)
	h := map[string]string{"X-Expected-User-Id": owner.ID}

	// Run #1: mixed valid + hallucinated output -> partial status & actions recorded (MEM-EP-06)
	res := request(srv, b, "POST", "/api/me/memory/consolidations", `{"operation_id":"manual-run-1"}`, h)
	requireStatus(t, res, 202)
	var run1 ConsolidationRun
	_ = json.Unmarshal(res.Body.Bytes(), &run1)
	if run1.Status != "partial" || run1.Receipt.LessonsAdded != 1 || run1.Receipt.Superseded != 1 || len(run1.Actions) != 2 {
		t.Fatalf("expected partial with 2 verified actions, got %+v (body=%s)", run1, res.Body.String())
	}

	// Verify op1 is archived now
	r1, _ := scanMemoryRef(s.DB.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE id=?", op1.FactID))
	if r1.Status != "archived" || r1.LifecycleState != "archived" {
		t.Fatalf("expected op1 archived by supersede, got %+v", r1)
	}

	// Undo run #1 -> archives created lesson target & restores op1 back to active (MEM-EP-08)
	undoRes := request(srv, b, "POST", "/api/me/memory/consolidations/"+run1.ID+"/undo", `{"operation_id":"undo-run-1"}`, h)
	requireStatus(t, undoRes, 200)
	r1After, _ := scanMemoryRef(s.DB.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE id=?", op1.FactID))
	if r1After.Status != "active" || r1After.LifecycleState != "active" {
		t.Fatalf("expected op1 restored on undo, got %+v", r1After)
	}
	lessonRef, _ := scanMemoryRef(s.DB.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE id=?", run1.Actions[0].TargetFactID))
	if lessonRef.Status != "archived" || lessonRef.StaleReason != "consolidation_undone" {
		t.Fatalf("expected extracted lesson archived on undo, got %+v", lessonRef)
	}

	// Cross-owner (Member B) cannot inspect or undo Owner A's consolidation (MEM-EP-10)
	bOther := session(t, s, other)
	requireStatus(t, request(srv, bOther, "POST", "/api/me/memory/consolidations/"+run1.ID+"/undo", `{"operation_id":"cross-undo"}`, map[string]string{"X-Expected-User-Id": other.ID}), 404)

	// Run #2: provider 503 -> uncertain & idempotent non-replay (MEM-EP-09)
	res2 := request(srv, b, "POST", "/api/me/memory/consolidations", `{"operation_id":"manual-run-2"}`, h)
	requireStatus(t, res2, 202)
	var run2 ConsolidationRun
	_ = json.Unmarshal(res2.Body.Bytes(), &run2)
	if run2.Status != "uncertain" {
		t.Fatalf("expected uncertain status on provider 503, got %+v", run2)
	}
	// Duplicate call with same operation_id must NOT re-invoke model
	res2Dup := request(srv, b, "POST", "/api/me/memory/consolidations", `{"operation_id":"manual-run-2"}`, h)
	requireStatus(t, res2Dup, 202)
	if consolidateCalls.Load() != 2 {
		t.Fatalf("uncertain consolidation re-invoked model: calls=%d", consolidateCalls.Load())
	}

	// Run #3: daily quota limit reached (max 2 manual per UTC day) -> 409 (MEM-EP-05)
	requireStatus(t, request(srv, b, "POST", "/api/me/memory/consolidations", `{"operation_id":"manual-run-3"}`, h), 409)

	// Scheduled consolidation with schedule=daily & NO changes since last run -> short-circuits with 0 calls (MEM-EP-05)
	srv.tickScheduledConsolidations(ctx)
	if consolidateCalls.Load() != 2 {
		t.Fatalf("schedule=off triggered consolidation call")
	}
	p, _ := s.PersonalProfile(owner.ID)
	p.ConsolidationSchedule = "daily"
	_, err := s.UpdatePersonalProfile(ctx, p, p.Revision)
	if err != nil {
		t.Fatal(err)
	}
	srv.tickScheduledConsolidations(ctx)
	if consolidateCalls.Load() != 2 {
		var lastRunAt int64
		_ = s.DB.QueryRow("SELECT coalesce(max(created_at),0) FROM deermate_memory_consolidations WHERE owner=? AND status IN ('queued','running','uncertain','completed','partial')", owner.ID).Scan(&lastRunAt)
		var refDump, runDump []string
		if rr, e := s.DB.Query("SELECT id,status,lifecycle_state,updated_at,expires_at,stale_reason FROM deermate_memory_refs WHERE owner=?", owner.ID); e == nil {
			for rr.Next() {
				var id, st, life, reason string
				var upd, exp int64
				_ = rr.Scan(&id, &st, &life, &upd, &exp, &reason)
				refDump = append(refDump, id+":"+st+"/"+life+"/upd="+time.Unix(upd, 0).UTC().Format("15:04:05")+":"+reason)
			}
			rr.Close()
		}
		if rc, e := s.DB.Query("SELECT id,trigger_kind,status,provider_state,created_at FROM deermate_memory_consolidations WHERE owner=?", owner.ID); e == nil {
			for rc.Next() {
				var id, tk, st, ps string
				var ca int64
				_ = rc.Scan(&id, &tk, &st, &ps, &ca)
				runDump = append(runDump, id+":"+tk+"/"+st+"/"+ps+"/ca="+time.Unix(ca, 0).UTC().Format("15:04:05"))
			}
			rc.Close()
		}
		t.Fatalf("unchanged owner with schedule=daily triggered unexpected model call: calls=%d lastRunAt=%s refs=%v runs=%v",
			consolidateCalls.Load(), time.Unix(lastRunAt, 0).UTC().Format("15:04:05"), refDump, runDump)
	}
}
