package controlplane

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"
)

func strPtr(s string) *string { return &s }

func testAdapterManifest(id, name, kind, writeScope string, caps []string) AdapterManifest {
	return AdapterManifest{
		ID:              id,
		DisplayName:     name,
		ContractVersion: 1,
		Kind:            kind,
		Capabilities:    caps,
		WriteScope:      writeScope,
		SessionModel:    "native_root",
		Interrupt:       "confirmed",
		OutboundActions: []string{},
		Evidence:        AdapterEvidence{Diff: writeScope == "worktree", Transcript: "bounded", ValidationHook: true},
		Runtime:         AdapterRuntime{Binary: strPtr(id), MinVersion: strPtr("1.0.0")},
	}
}

func makeInternalDispatchToken(secret, userID, purpose string, exp int64) string {
	b64 := func(b []byte) string { return base64.RawURLEncoding.EncodeToString(b) }
	hdr := b64([]byte(`{"alg":"HS256","typ":"JWT"}`))
	claims, _ := json.Marshal(map[string]any{"sub": userID, "purpose": purpose, "iat": exp - 60, "exp": exp})
	signing := hdr + "." + b64(claims)
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = mac.Write([]byte(signing))
	return signing + "." + b64(mac.Sum(nil))
}

func TestValidateAdapterManifest(t *testing.T) {
	validCoding := testAdapterManifest("claude-code", "Claude Code", "coding", "worktree", []string{"code.read", "code.write.worktree", "shell.worktree"})
	if _, err := ValidateAdapterManifest(validCoding); err != nil {
		t.Fatalf("unexpected error for valid coding manifest: %v", err)
	}
	validResearch := AdapterManifest{
		ID:              "research",
		DisplayName:     "只读调研",
		ContractVersion: 1,
		Kind:            "research",
		Capabilities:    []string{"repo.read", "web.read"},
		WriteScope:      "none",
		SessionModel:    "stateless",
		Interrupt:       "best_effort",
		OutboundActions: []string{},
		Evidence:        AdapterEvidence{Diff: false, Transcript: "bounded", ValidationHook: false},
		Runtime:         AdapterRuntime{Binary: nil, MinVersion: nil},
	}
	if _, err := ValidateAdapterManifest(validResearch); err != nil {
		t.Fatalf("unexpected error for valid research manifest: %v", err)
	}

	cases := []struct {
		name string
		edit func(m *AdapterManifest)
	}{
		{"bad_id", func(m *AdapterManifest) { m.ID = "ClaudeCode" }},
		{"empty_display_name", func(m *AdapterManifest) { m.DisplayName = "  " }},
		{"bad_contract_version_0", func(m *AdapterManifest) { m.ContractVersion = 0 }},
		{"bad_contract_version_2", func(m *AdapterManifest) { m.ContractVersion = 2 }},
		{"unknown_kind", func(m *AdapterManifest) { m.Kind = "shell" }},
		{"empty_caps", func(m *AdapterManifest) { m.Capabilities = nil }},
		{"unknown_cap", func(m *AdapterManifest) { m.Capabilities = []string{"root.exec"} }},
		{"dup_cap", func(m *AdapterManifest) { m.Capabilities = []string{"code.read", "code.read"} }},
		{"none_scope_with_write", func(m *AdapterManifest) { m.WriteScope = "none" }},
		{"none_scope_with_shell", func(m *AdapterManifest) { m.WriteScope = "none"; m.Capabilities = []string{"shell.worktree"} }},
		{"bad_session_model", func(m *AdapterManifest) { m.SessionModel = "ephemeral" }},
		{"bad_interrupt", func(m *AdapterManifest) { m.Interrupt = "kill9" }},
		{"non_empty_outbound", func(m *AdapterManifest) { m.OutboundActions = []string{"vcs.push_branch"} }},
		{"bad_transcript", func(m *AdapterManifest) { m.Evidence.Transcript = "full" }},
		{"whitespace_binary", func(m *AdapterManifest) { m.Runtime.Binary = strPtr("claude --yolo") }},
		{"bad_min_version", func(m *AdapterManifest) { m.Runtime.MinVersion = strPtr("latest") }},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			m := testAdapterManifest("claude-code", "Claude Code", "coding", "worktree", []string{"code.read", "code.write.worktree"})
			tc.edit(&m)
			if _, err := ValidateAdapterManifest(m); err == nil {
				t.Fatalf("expected manifest validation error for %s", tc.name)
			}
		})
	}
}

func TestAdmitAgentDispatchDeterministic(t *testing.T) {
	codingCaps := []string{"code.read", "code.write.worktree", "shell.worktree", "session.resume"}
	researchCaps := []string{"repo.read", "web.read"}

	candidates := []AdapterCandidate{
		{
			DeviceID: "dev-2", DeviceName: "Desktop", DeviceOnline: true, GrantValid: true,
			Enabled: true, Health: "ready", IsDefault: false,
			Manifest: testAdapterManifest("codex", "Codex", "coding", "worktree", codingCaps),
		},
		{
			DeviceID: "dev-1", DeviceName: "MacBook", DeviceOnline: true, GrantValid: true,
			Enabled: true, Health: "ready", IsDefault: true,
			Manifest: testAdapterManifest("codex", "Codex", "coding", "worktree", codingCaps),
		},
		{
			DeviceID: "dev-1", DeviceName: "MacBook", DeviceOnline: true, GrantValid: true,
			Enabled: true, Health: "ready", IsDefault: false,
			Manifest: testAdapterManifest("claude-code", "Claude Code", "coding", "worktree", codingCaps),
		},
		{
			DeviceID: "dev-1", DeviceName: "MacBook", DeviceOnline: true, GrantValid: true,
			Enabled: true, Health: "ready", IsDefault: false,
			Manifest: testAdapterManifest("research", "只读调研", "research", "none", researchCaps),
		},
	}

	// 1. Default wins over lexicographic ID when no prefer/current thread
	reqDefault := DispatchRequest{ThreadID: "t1", Goal: "fix auth", Capabilities: []string{"code.read", "code.write.worktree"}}
	d1 := AdmitAgentDispatch(reqDefault, candidates)
	if !d1.Admitted || d1.Chosen.AdapterID != "codex" || d1.Chosen.DeviceID != "dev-1" || d1.Reason != "user_default" {
		t.Fatalf("unexpected default admission: %+v", d1)
	}

	// 2. Permutation invariance under shuffled input slices
	shuffled := []AdapterCandidate{candidates[3], candidates[0], candidates[2], candidates[1]}
	dShuffled := AdmitAgentDispatch(reqDefault, shuffled)
	if !dShuffled.Admitted || dShuffled.Chosen.AdapterID != d1.Chosen.AdapterID || dShuffled.Chosen.DeviceID != d1.Chosen.DeviceID {
		t.Fatalf("admission depended on slice order: %+v vs %+v", d1, dShuffled)
	}

	// 3. Current thread beats user default, exact (device, adapter) beats another device
	reqThread := DispatchRequest{
		ThreadID: "t1", Goal: "continue", Capabilities: []string{"code.read", "code.write.worktree"},
		CurrentAdapter: "claude-code", CurrentDevice: "dev-1",
	}
	dThread := AdmitAgentDispatch(reqThread, candidates)
	if !dThread.Admitted || dThread.Chosen.AdapterID != "claude-code" || dThread.Reason != "current_thread" {
		t.Fatalf("expected current_thread continuity: %+v", dThread)
	}

	// 4. User prefer beats current thread and default
	reqPrefer := reqThread
	reqPrefer.Prefer = "codex"
	dPrefer := AdmitAgentDispatch(reqPrefer, shuffled)
	if !dPrefer.Admitted || dPrefer.Chosen.AdapterID != "codex" || dPrefer.Reason != "preferred" {
		t.Fatalf("expected prefer to beat current_thread: %+v", dPrefer)
	}

	// 5. Never degrades: asking for write capabilities ignores research adapter even if all coding adapters disabled
	onlyResearchReady := []AdapterCandidate{
		{
			DeviceID: "dev-1", DeviceName: "MacBook", DeviceOnline: true, GrantValid: true,
			Enabled: false, Health: "ready", IsDefault: true,
			Manifest: testAdapterManifest("codex", "Codex", "coding", "worktree", codingCaps),
		},
		candidates[3],
	}
	dNoDegrade := AdmitAgentDispatch(reqDefault, onlyResearchReady)
	if dNoDegrade.Admitted || dNoDegrade.Status != "not_admitted" || dNoDegrade.Reason != "capability_mismatch" {
		t.Fatalf("expected capability_mismatch refusal, got %+v", dNoDegrade)
	}

	// 6. Diagnostic reasons for empty/offline/disabled/not_ready
	if d := AdmitAgentDispatch(reqDefault, nil); d.Admitted || d.Reason != "no_adapters_registered" {
		t.Fatalf("expected no_adapters_registered: %+v", d)
	}
	offline := []AdapterCandidate{{
		DeviceID: "dev-1", DeviceOnline: false, GrantValid: true, Enabled: true, Health: "ready",
		Manifest: testAdapterManifest("codex", "Codex", "coding", "worktree", codingCaps),
	}}
	if d := AdmitAgentDispatch(reqDefault, offline); d.Admitted || d.Reason != "no_online_authorized_device" {
		t.Fatalf("expected no_online_authorized_device: %+v", d)
	}
	notReady := []AdapterCandidate{{
		DeviceID: "dev-1", DeviceOnline: true, GrantValid: true, Enabled: true, Health: "missing_binary",
		Manifest: testAdapterManifest("codex", "Codex", "coding", "worktree", codingCaps),
	}}
	if d := AdmitAgentDispatch(reqDefault, notReady); d.Admitted || d.Reason != "adapter_not_ready" {
		t.Fatalf("expected adapter_not_ready: %+v", d)
	}
}

func TestAgentAdaptersReportManageDispatchAndQuarantine(t *testing.T) {
	store := testStore(t)
	owner := account(t, store, "adapter-owner@example.com", "admin")
	other := account(t, store, "adapter-other@example.com", "admin")
	regular := account(t, store, "adapter-user@example.com", "user")
	b := session(t, store, owner)
	server := testServer(t, store, func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(`{}`)) })

	// Seed an online device with active submit grant for owner.
	d := agentDevice{
		ID: uuid(), Name: "MacBook Pro", Owner: owner.ID,
		Instance: strings.Repeat("a", 32), Projects: []string{"demo"},
		LastSeen: time.Now().Unix(), Worker: "reachable", Continuous: "work-orders-v1",
	}
	devJSON, _ := json.Marshal(d)
	devToken := strings.Repeat("d", 43)
	if _, err := store.DB.Exec("INSERT INTO deermate_agent_devices VALUES(?,?,?,?)", d.ID, owner.ID, digest(devToken), string(devJSON)); err != nil {
		t.Fatal(err)
	}
	g := agentGrant{
		ID: uuid(), Owner: owner.ID, Device: d.ID, Instance: d.Instance, Version: 1,
		Active: &agentPolicy{Projects: []string{"demo"}, Operations: []string{"submit", "status", "continue", "cancel"}, Duration: "until_revoked", ExpiryPolicy: "finish"},
	}
	tx, _ := store.DB.Begin()
	if err := server.agentSave(tx, g, "fixture"); err != nil {
		t.Fatal(err)
	}
	_ = tx.Commit()
	devHeaders := map[string]string{"Authorization": "Bearer " + devToken}

	// 1. Invalid manifest report must fail 422 without inserting anything.
	badManifest := testAdapterManifest("codex", "Codex", "coding", "none", []string{"code.write.worktree"})
	badPayload, _ := json.Marshal(map[string]any{
		"adapters": []map[string]any{{"manifest": badManifest, "health": "ready", "detected_version": "0.98.0", "reason": ""}},
	})
	requireStatus(t, request(server, browser{}, "POST", "/api/agent-devices/adapters", string(badPayload), devHeaders), 422)
	var cnt int
	_ = store.DB.QueryRow("SELECT count(*) FROM deermate_agent_adapters").Scan(&cnt)
	if cnt != 0 {
		t.Fatalf("expected 0 rows after rejected manifest report, got %d", cnt)
	}

	// 2. Valid report inserts adapters disabled by default.
	codexM := testAdapterManifest("codex", "Codex", "coding", "worktree", []string{"code.read", "code.write.worktree", "shell.worktree", "session.resume"})
	claudeM := testAdapterManifest("claude-code", "Claude Code", "coding", "worktree", []string{"code.read", "code.write.worktree", "shell.worktree"})
	goodPayload, _ := json.Marshal(map[string]any{
		"adapters": []map[string]any{
			{"manifest": codexM, "health": "ready", "detected_version": "0.98.0", "reason": ""},
			{"manifest": claudeM, "health": "ready", "detected_version": "2.3.0", "reason": ""},
		},
	})
	requireStatus(t, request(server, browser{}, "POST", "/api/agent-devices/adapters", string(goodPayload), devHeaders), 200)

	// Non-admin user and cross-owner isolation.
	requireStatus(t, request(server, session(t, store, regular), "GET", "/api/agent-adapters", "", nil), 403)
	otherList := request(server, session(t, store, other), "GET", "/api/agent-adapters", "", nil)
	requireStatus(t, otherList, 200)
	if !strings.Contains(otherList.Body.String(), `"adapters":[]`) {
		t.Fatalf("other owner saw foreign adapters: %s", otherList.Body.String())
	}
	requireStatus(t, request(server, session(t, store, other), "PATCH", "/api/agent-adapters/"+d.ID+"/codex", `{"enabled":true}`, nil), 404)

	// Cannot set disabled adapter as default.
	requireStatus(t, request(server, b, "PATCH", "/api/agent-adapters/"+d.ID+"/codex", `{"is_default":true}`, nil), 422)

	// Enable both, make codex default, then switch default to claude-code (clears codex default).
	requireStatus(t, request(server, b, "PATCH", "/api/agent-adapters/"+d.ID+"/codex", `{"enabled":true,"is_default":true}`, nil), 200)
	requireStatus(t, request(server, b, "PATCH", "/api/agent-adapters/"+d.ID+"/claude-code", `{"enabled":true,"is_default":true}`, nil), 200)

	// Re-reporting from device must preserve owner's enabled and is_default flags.
	reReport, _ := json.Marshal(map[string]any{
		"adapters": []map[string]any{
			{"manifest": codexM, "health": "ready", "detected_version": "0.99.0", "reason": ""},
			{"manifest": claudeM, "health": "ready", "detected_version": "2.3.1", "reason": ""},
		},
	})
	requireStatus(t, request(server, browser{}, "POST", "/api/agent-devices/adapters", string(reReport), devHeaders), 200)

	listResp := request(server, b, "GET", "/api/agent-adapters", "", nil)
	requireStatus(t, listResp, 200)
	var listBody struct {
		Adapters []adapterRecordView `json:"adapters"`
	}
	if err := json.Unmarshal(listResp.Body.Bytes(), &listBody); err != nil {
		t.Fatal(err)
	}
	if len(listBody.Adapters) != 2 {
		t.Fatalf("expected 2 adapters, got %d", len(listBody.Adapters))
	}
	byID := map[string]adapterRecordView{}
	for _, item := range listBody.Adapters {
		byID[item.AdapterID] = item
	}
	if !byID["claude-code"].Enabled || !byID["claude-code"].IsDefault || byID["claude-code"].DetectedVersion != "2.3.1" {
		t.Fatalf("claude-code state wrong after re-report: %+v", byID["claude-code"])
	}
	if !byID["codex"].Enabled || byID["codex"].IsDefault || byID["codex"].DetectedVersion != "0.99.0" {
		t.Fatalf("codex state wrong after re-report: %+v", byID["codex"])
	}

	// 3. Internal dispatch endpoint verifies JWT and enforces thread continuity.
	internalPath := "/internal/deermate/agent-dispatch"
	requireStatus(t, request(server, browser{}, "POST", internalPath, `{"thread_id":"thr-1","goal":"fix","capabilities":["code.read"]}`, nil), 401)
	badPurpose := makeInternalDispatchToken(server.cfg.JWTSecret, owner.ID, "wrong-purpose", time.Now().Add(time.Minute).Unix())
	requireStatus(t, request(server, browser{}, "POST", internalPath, `{"thread_id":"thr-1","goal":"fix","capabilities":["code.read"]}`, map[string]string{"Authorization": "Bearer " + badPurpose}), 401)
	expired := makeInternalDispatchToken(server.cfg.JWTSecret, owner.ID, "deermate-agent-dispatch", time.Now().Add(-time.Minute).Unix())
	requireStatus(t, request(server, browser{}, "POST", internalPath, `{"thread_id":"thr-1","goal":"fix","capabilities":["code.read"]}`, map[string]string{"Authorization": "Bearer " + expired}), 401)

	validTok := makeInternalDispatchToken(server.cfg.JWTSecret, owner.ID, "deermate-agent-dispatch", time.Now().Add(time.Minute).Unix())
	firstDisp := request(server, browser{}, "POST", internalPath, `{"thread_id":"thr-1","goal":"fix","capabilities":["code.read"],"prefer":"codex"}`, map[string]string{"Authorization": "Bearer " + validTok})
	requireStatus(t, firstDisp, 200)
	var dec1 DispatchDecision
	_ = json.Unmarshal(firstDisp.Body.Bytes(), &dec1)
	if !dec1.Admitted || dec1.Chosen.AdapterID != "codex" || dec1.Reason != "preferred" {
		t.Fatalf("expected codex preferred decision, got %+v", dec1)
	}

	// Second dispatch in thr-1 without prefer uses persisted thread continuity (codex over default claude-code).
	secondDisp := request(server, b, "POST", "/api/agent-adapters/dispatch", `{"thread_id":"thr-1","goal":"follow up","capabilities":["code.read"]}`, nil)
	requireStatus(t, secondDisp, 200)
	var dec2 DispatchDecision
	_ = json.Unmarshal(secondDisp.Body.Bytes(), &dec2)
	if !dec2.Admitted || dec2.Chosen.AdapterID != "codex" || dec2.Reason != "current_thread" {
		t.Fatalf("expected thread continuity to keep codex, got %+v", dec2)
	}

	// 4. RestoreQuarantine pauses mutations while allowing read-only inspection.
	server.cfg.RestoreQuarantine = true
	requireStatus(t, request(server, b, "GET", "/api/agent-adapters", "", nil), 200)
	requireStatus(t, request(server, b, "PATCH", "/api/agent-adapters/"+d.ID+"/codex", `{"enabled":false}`, nil), 503)
	requireStatus(t, request(server, b, "POST", "/api/agent-adapters/dispatch", `{"thread_id":"thr-1","goal":"blocked","capabilities":["code.read"]}`, nil), 503)
	requireStatus(t, request(server, browser{}, "POST", internalPath, `{"thread_id":"thr-1","goal":"blocked","capabilities":["code.read"]}`, map[string]string{"Authorization": "Bearer " + validTok}), 503)
}

func TestAgentGrantLeaseExpiringInboxReminder(t *testing.T) {
	store := testStore(t)
	owner := account(t, store, "lease-owner@example.com", "admin")
	server := testServer(t, store, func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(`{}`)) })

	now := time.Unix(1_760_000_000, 0).UTC()
	dev := agentDevice{
		ID: uuid(), Name: "Workstation Pro", Owner: owner.ID,
		Instance: strings.Repeat("b", 32), Projects: []string{"demo"},
		LastSeen: now.Unix(), Worker: "reachable", Continuous: "work-orders-v1",
	}
	devJSON, _ := json.Marshal(dev)
	if _, err := store.DB.Exec("INSERT INTO deermate_agent_devices VALUES(?,?,?,?)", dev.ID, owner.ID, digest(strings.Repeat("x", 43)), string(devJSON)); err != nil {
		t.Fatal(err)
	}

	expSoon := now.Unix() + 6*3600
	expFar := now.Unix() + 72*3600
	expPast := now.Unix() - 3600
	expRevoked := now.Unix() + 2*3600

	saveGrant := func(g agentGrant) {
		tx, err := store.DB.Begin()
		if err != nil {
			t.Fatal(err)
		}
		if err := server.agentSave(tx, g, "fixture"); err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(); err != nil {
			t.Fatal(err)
		}
	}

	soonID := uuid()
	saveGrant(agentGrant{
		ID: soonID, Owner: owner.ID, Device: dev.ID, Name: dev.Name, Instance: dev.Instance, Version: 1,
		Active: &agentPolicy{Projects: []string{"demo"}, Operations: []string{"submit"}, Duration: "24h", ExpiresAt: &expSoon, ExpiryPolicy: "finish"},
	})
	saveGrant(agentGrant{
		ID: uuid(), Owner: owner.ID, Device: dev.ID, Name: dev.Name, Instance: dev.Instance, Version: 1,
		Active: &agentPolicy{Projects: []string{"demo"}, Operations: []string{"submit"}, Duration: "72h", ExpiresAt: &expFar, ExpiryPolicy: "finish"},
	})
	saveGrant(agentGrant{
		ID: uuid(), Owner: owner.ID, Device: dev.ID, Name: dev.Name, Instance: dev.Instance, Version: 1,
		Active: &agentPolicy{Projects: []string{"demo"}, Operations: []string{"submit"}, Duration: "1h", ExpiresAt: &expPast, ExpiryPolicy: "finish"},
	})
	saveGrant(agentGrant{
		ID: uuid(), Owner: owner.ID, Device: dev.ID, Name: dev.Name, Instance: dev.Instance, Version: 1, Revoked: true,
		Active: &agentPolicy{Projects: []string{"demo"}, Operations: []string{"submit"}, Duration: "2h", ExpiresAt: &expRevoked, ExpiryPolicy: "finish"},
	})

	ctx := context.Background()
	// RestoreQuarantine must suppress expiring-lease reminders.
	server.cfg.RestoreQuarantine = true
	if n := server.notifyExpiringAgentGrants(ctx, now); n != 0 {
		t.Fatalf("expected 0 reminders during RestoreQuarantine, got %d", n)
	}
	server.cfg.RestoreQuarantine = false

	// Pump twice -> delivers exactly once (deduplicated per grant + expiry window).
	server.pumpTriggers(ctx, now)
	server.pumpTriggers(ctx, now.Add(5*time.Minute))

	summary, err := store.InboxSummaryForOwner(owner.ID, now)
	if err != nil {
		t.Fatal(err)
	}
	if summary.UnreadCount != 1 || len(summary.TopActionable) != 1 {
		t.Fatalf("expected exactly 1 lease_expiring reminder, got unread=%d items=%+v", summary.UnreadCount, summary.TopActionable)
	}
	item := summary.TopActionable[0]
	if item.SourceKind != "lease_expiring" || item.SourceRefID != soonID {
		t.Fatalf("unexpected inbox item identity: %+v", item)
	}
	if !strings.Contains(item.Title, "Workstation Pro") || item.Evidence["grant_id"] != soonID || item.SuggestedAction["kind"] != "renew_grant" {
		t.Fatalf("unexpected lease_expiring item payload: %+v", item)
	}

	// Renewing the grant to a new <=24h window delivers a fresh reminder for the new expiry timestamp.
	renewedExp := now.Unix() + 12*3600
	saveGrant(agentGrant{
		ID: soonID, Owner: owner.ID, Device: dev.ID, Name: dev.Name, Instance: dev.Instance, Version: 2,
		Active: &agentPolicy{Projects: []string{"demo"}, Operations: []string{"submit"}, Duration: "12h", ExpiresAt: &renewedExp, ExpiryPolicy: "finish"},
	})
	server.pumpTriggers(ctx, now.Add(10*time.Minute))
	summary2, err := store.InboxSummaryForOwner(owner.ID, now.Add(10*time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	if summary2.UnreadCount != 2 {
		t.Fatalf("expected 2 unread reminders after renewed lease expiry window, got %d", summary2.UnreadCount)
	}
}

func TestAgentAdaptersSlice4ReportAndResearchDispatch(t *testing.T) {
	store := testStore(t)
	owner := account(t, store, "slice4-owner@example.com", "admin")
	b := session(t, store, owner)
	server := testServer(t, store, func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(`{}`)) })

	dev := agentDevice{
		ID: uuid(), Name: "Mac Studio", Owner: owner.ID,
		Instance: strings.Repeat("c", 32), Projects: []string{"demo"},
		LastSeen: time.Now().Unix(), Worker: "reachable", Continuous: "work-orders-v1",
	}
	devJSON, _ := json.Marshal(dev)
	devToken := strings.Repeat("e", 43)
	if _, err := store.DB.Exec("INSERT INTO deermate_agent_devices VALUES(?,?,?,?)", dev.ID, owner.ID, digest(devToken), string(devJSON)); err != nil {
		t.Fatal(err)
	}
	g := agentGrant{
		ID: uuid(), Owner: owner.ID, Device: dev.ID, Instance: dev.Instance, Version: 1,
		Active: &agentPolicy{Projects: []string{"demo"}, Operations: []string{"submit", "status", "continue", "cancel"}, Duration: "until_revoked", ExpiryPolicy: "finish"},
	}
	tx, _ := store.DB.Begin()
	if err := server.agentSave(tx, g, "fixture"); err != nil {
		t.Fatal(err)
	}
	_ = tx.Commit()

	codexM := testAdapterManifest("codex", "Codex", "coding", "worktree", []string{"code.read", "code.write.worktree", "shell.worktree", "session.resume"})
	claudeM := testAdapterManifest("claude-code", "Claude Code", "coding", "worktree", []string{"code.read", "code.write.worktree", "shell.worktree", "session.resume"})
	researchM := AdapterManifest{
		ID:              "research",
		DisplayName:     "只读调研",
		ContractVersion: 1,
		Kind:            "research",
		Capabilities:    []string{"repo.read", "web.read"},
		WriteScope:      "none",
		SessionModel:    "stateless",
		Interrupt:       "best_effort",
		OutboundActions: []string{},
		Evidence:        AdapterEvidence{Diff: false, Transcript: "bounded", ValidationHook: false},
		Runtime:         AdapterRuntime{Binary: nil, MinVersion: nil},
	}

	payload, _ := json.Marshal(map[string]any{
		"adapters": []map[string]any{
			{"manifest": codexM, "health": "ready", "detected_version": "0.99.0", "reason": ""},
			{"manifest": claudeM, "health": "ready", "detected_version": "2.3.1", "reason": ""},
			{"manifest": researchM, "health": "ready", "detected_version": "", "reason": ""},
		},
	})
	devHeaders := map[string]string{"Authorization": "Bearer " + devToken}
	requireStatus(t, request(server, browser{}, "POST", "/api/agent-devices/adapters", string(payload), devHeaders), 200)

	// Enable all three; set research enabled without making it default over codex.
	requireStatus(t, request(server, b, "PATCH", "/api/agent-adapters/"+dev.ID+"/codex", `{"enabled":true,"is_default":true}`, nil), 200)
	requireStatus(t, request(server, b, "PATCH", "/api/agent-adapters/"+dev.ID+"/claude-code", `{"enabled":true}`, nil), 200)
	requireStatus(t, request(server, b, "PATCH", "/api/agent-adapters/"+dev.ID+"/research", `{"enabled":true}`, nil), 200)

	// Dispatch asking for repo.read + web.read admits research cleanly.
	resDisp := request(server, b, "POST", "/api/agent-adapters/dispatch", `{"thread_id":"thr-res","goal":"inspect docs","capabilities":["repo.read","web.read"]}`, nil)
	requireStatus(t, resDisp, 200)
	var decRes DispatchDecision
	_ = json.Unmarshal(resDisp.Body.Bytes(), &decRes)
	if !decRes.Admitted || decRes.Chosen.AdapterID != "research" {
		t.Fatalf("expected research admission for repo.read+web.read, got %+v", decRes)
	}

	// Disable coding adapters and ask for code.write.worktree -> never degrades to research.
	requireStatus(t, request(server, b, "PATCH", "/api/agent-adapters/"+dev.ID+"/codex", `{"enabled":false}`, nil), 200)
	requireStatus(t, request(server, b, "PATCH", "/api/agent-adapters/"+dev.ID+"/claude-code", `{"enabled":false}`, nil), 200)
	deniedDisp := request(server, b, "POST", "/api/agent-adapters/dispatch", `{"thread_id":"thr-write","goal":"edit","capabilities":["code.write.worktree"]}`, nil)
	requireStatus(t, deniedDisp, 200)
	var decDenied DispatchDecision
	_ = json.Unmarshal(deniedDisp.Body.Bytes(), &decDenied)
	if decDenied.Admitted || decDenied.Reason != "capability_mismatch" {
		t.Fatalf("expected capability_mismatch refusal without degrading to research, got %+v", decDenied)
	}
}

func TestAgentAdaptersSlice5AllFiveAdaptersReportAndDispatch(t *testing.T) {
	store := testStore(t)
	owner := account(t, store, "slice5-owner@example.com", "admin")
	b := session(t, store, owner)
	server := testServer(t, store, func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(`{}`)) })

	dev := agentDevice{
		ID: uuid(), Name: "Dev Laptop", Owner: owner.ID,
		Instance: strings.Repeat("f", 32), Projects: []string{"demo"},
		LastSeen: time.Now().Unix(), Worker: "reachable", Continuous: "work-orders-v1",
	}
	devJSON, _ := json.Marshal(dev)
	devToken := strings.Repeat("g", 43)
	if _, err := store.DB.Exec("INSERT INTO deermate_agent_devices VALUES(?,?,?,?)", dev.ID, owner.ID, digest(devToken), string(devJSON)); err != nil {
		t.Fatal(err)
	}
	g := agentGrant{
		ID: uuid(), Owner: owner.ID, Device: dev.ID, Instance: dev.Instance, Version: 1,
		Active: &agentPolicy{Projects: []string{"demo"}, Operations: []string{"submit", "status", "continue", "cancel"}, Duration: "until_revoked", ExpiryPolicy: "finish"},
	}
	tx, _ := store.DB.Begin()
	if err := server.agentSave(tx, g, "fixture"); err != nil {
		t.Fatal(err)
	}
	_ = tx.Commit()

	codingCaps := []string{"code.read", "code.write.worktree", "shell.worktree", "session.resume"}
	researchM := AdapterManifest{
		ID: "research", DisplayName: "只读调研", ContractVersion: 1, Kind: "research",
		Capabilities: []string{"repo.read", "web.read"}, WriteScope: "none",
		SessionModel: "stateless", Interrupt: "best_effort", OutboundActions: []string{},
		Evidence: AdapterEvidence{Diff: false, Transcript: "bounded", ValidationHook: false},
		Runtime:  AdapterRuntime{Binary: nil, MinVersion: nil},
	}
	payload, _ := json.Marshal(map[string]any{
		"adapters": []map[string]any{
			{"manifest": testAdapterManifest("codex", "Codex", "coding", "worktree", codingCaps), "health": "ready", "detected_version": "0.99.0", "reason": ""},
			{"manifest": testAdapterManifest("claude-code", "Claude Code", "coding", "worktree", codingCaps), "health": "ready", "detected_version": "2.3.1", "reason": ""},
			{"manifest": testAdapterManifest("gemini-cli", "Gemini CLI", "coding", "worktree", codingCaps), "health": "ready", "detected_version": "0.25.0", "reason": ""},
			{"manifest": testAdapterManifest("qoder-cli", "Qoder CLI", "coding", "worktree", codingCaps), "health": "ready", "detected_version": "0.3.2", "reason": ""},
			{"manifest": researchM, "health": "ready", "detected_version": "", "reason": ""},
		},
	})
	devHeaders := map[string]string{"Authorization": "Bearer " + devToken}
	requireStatus(t, request(server, browser{}, "POST", "/api/agent-devices/adapters", string(payload), devHeaders), 200)

	for _, id := range []string{"codex", "claude-code", "gemini-cli", "qoder-cli", "research"} {
		body := `{"enabled":true}`
		if id == "codex" {
			body = `{"enabled":true,"is_default":true}`
		}
		requireStatus(t, request(server, b, "PATCH", "/api/agent-adapters/"+dev.ID+"/"+id, body, nil), 200)
	}

	// Prefer gemini-cli in thr-gem, then verify thread continuity keeps gemini-cli.
	gem1 := request(server, b, "POST", "/api/agent-adapters/dispatch", `{"thread_id":"thr-gem","goal":"fix","capabilities":["code.read","code.write.worktree"],"prefer":"gemini-cli"}`, nil)
	requireStatus(t, gem1, 200)
	var dGem1 DispatchDecision
	_ = json.Unmarshal(gem1.Body.Bytes(), &dGem1)
	if !dGem1.Admitted || dGem1.Chosen.AdapterID != "gemini-cli" || dGem1.Reason != "preferred" {
		t.Fatalf("expected gemini-cli preferred, got %+v", dGem1)
	}
	gem2 := request(server, b, "POST", "/api/agent-adapters/dispatch", `{"thread_id":"thr-gem","goal":"follow up","capabilities":["code.read"]}`, nil)
	requireStatus(t, gem2, 200)
	var dGem2 DispatchDecision
	_ = json.Unmarshal(gem2.Body.Bytes(), &dGem2)
	if !dGem2.Admitted || dGem2.Chosen.AdapterID != "gemini-cli" || dGem2.Reason != "current_thread" {
		t.Fatalf("expected thread continuity to keep gemini-cli, got %+v", dGem2)
	}

	// Prefer qoder-cli in thr-qod.
	qod := request(server, b, "POST", "/api/agent-adapters/dispatch", `{"thread_id":"thr-qod","goal":"refactor","capabilities":["code.read","code.write.worktree"],"prefer":"qoder-cli"}`, nil)
	requireStatus(t, qod, 200)
	var dQod DispatchDecision
	_ = json.Unmarshal(qod.Body.Bytes(), &dQod)
	if !dQod.Admitted || dQod.Chosen.AdapterID != "qoder-cli" || dQod.Reason != "preferred" {
		t.Fatalf("expected qoder-cli preferred, got %+v", dQod)
	}

	// Unknown capability is rejected as invalid_request; unsatisfiable known capabilities return capability_mismatch.
	unk := request(server, b, "POST", "/api/agent-adapters/dispatch", `{"thread_id":"thr-unk","goal":"browse","capabilities":["browser.read"]}`, nil)
	requireStatus(t, unk, 200)
	var dUnk DispatchDecision
	_ = json.Unmarshal(unk.Body.Bytes(), &dUnk)
	if dUnk.Admitted || dUnk.Reason != "invalid_request" {
		t.Fatalf("expected invalid_request refusal for unknown capability, got %+v", dUnk)
	}

	miss := request(server, b, "POST", "/api/agent-adapters/dispatch", `{"thread_id":"thr-miss","goal":"edit and browse","capabilities":["code.write.worktree","web.read"]}`, nil)
	requireStatus(t, miss, 200)
	var dMiss DispatchDecision
	_ = json.Unmarshal(miss.Body.Bytes(), &dMiss)
	if dMiss.Admitted || dMiss.Reason != "capability_mismatch" {
		t.Fatalf("expected capability_mismatch refusal, got %+v", dMiss)
	}
}
