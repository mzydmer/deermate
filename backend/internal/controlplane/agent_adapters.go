package controlplane

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"
)

const adapterContractVersion = 1

var (
	adapterIDPattern      = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,63}$`)
	adapterVersionPattern = regexp.MustCompile(`^[0-9]+(?:\.[0-9]+){1,2}$`)
	knownAdapterKinds     = map[string]bool{"coding": true, "research": true, "browser": true, "desktop": true}
	knownCapabilities     = map[string]bool{
		"code.read":           true,
		"code.write.worktree": true,
		"shell.worktree":      true,
		"session.resume":      true,
		"repo.read":           true,
		"web.read":            true,
	}
	writeCapabilities = map[string]bool{
		"code.write.worktree": true,
		"shell.worktree":      true,
	}
	knownWriteScopes    = map[string]bool{"none": true, "worktree": true}
	knownSessionModels  = map[string]bool{"native_root": true, "stateless": true}
	knownInterruptModes = map[string]bool{"confirmed": true, "best_effort": true, "none": true}
	knownHealthStates   = map[string]bool{
		"ready":          true,
		"missing_binary": true,
		"version_low":    true,
		"needs_login":    true,
		"error":          true,
	}
)

type AdapterEvidence struct {
	Diff           bool   `json:"diff"`
	Transcript     string `json:"transcript"`
	ValidationHook bool   `json:"validation_hook"`
}

type AdapterRuntime struct {
	Binary     *string `json:"binary"`
	MinVersion *string `json:"min_version"`
}

type AdapterManifest struct {
	ID              string          `json:"id"`
	DisplayName     string          `json:"display_name"`
	ContractVersion int             `json:"contract_version"`
	Kind            string          `json:"kind"`
	Capabilities    []string        `json:"capabilities"`
	WriteScope      string          `json:"write_scope"`
	SessionModel    string          `json:"session_model"`
	Interrupt       string          `json:"interrupt"`
	OutboundActions []string        `json:"outbound_actions"`
	Evidence        AdapterEvidence `json:"evidence"`
	Runtime         AdapterRuntime  `json:"runtime"`
}

type DispatchRequest struct {
	ThreadID       string   `json:"thread_id"`
	Goal           string   `json:"goal"`
	Capabilities   []string `json:"capabilities"`
	Prefer         string   `json:"prefer,omitempty"`
	CurrentAdapter string   `json:"current_adapter,omitempty"`
	CurrentDevice  string   `json:"current_device,omitempty"`
}

type AdapterCandidate struct {
	DeviceID     string          `json:"device_id"`
	DeviceName   string          `json:"device_name"`
	DeviceOnline bool            `json:"device_online"`
	GrantValid   bool            `json:"grant_valid"`
	Enabled      bool            `json:"enabled"`
	Health       string          `json:"health"`
	IsDefault    bool            `json:"is_default"`
	Manifest     AdapterManifest `json:"manifest"`
}

type DispatchedTarget struct {
	DeviceID     string   `json:"device_id"`
	DeviceName   string   `json:"device_name"`
	AdapterID    string   `json:"adapter_id"`
	DisplayName  string   `json:"display_name"`
	Kind         string   `json:"kind"`
	WriteScope   string   `json:"write_scope"`
	Capabilities []string `json:"capabilities"`
}

type DispatchDecision struct {
	DecisionID string            `json:"decision_id,omitempty"`
	Status     string            `json:"status"`
	Admitted   bool              `json:"admitted"`
	Chosen     *DispatchedTarget `json:"chosen,omitempty"`
	Reason     string            `json:"reason"`
	Message    string            `json:"message"`
}

type adapterRecordView struct {
	DeviceID        string          `json:"device_id"`
	DeviceName      string          `json:"device_name"`
	DeviceOnline    bool            `json:"device_online"`
	GrantValid      bool            `json:"grant_valid"`
	AdapterID       string          `json:"adapter_id"`
	Health          string          `json:"health"`
	DetectedVersion string          `json:"detected_version"`
	HealthReason    string          `json:"health_reason"`
	Enabled         bool            `json:"enabled"`
	IsDefault       bool            `json:"is_default"`
	UpdatedAt       int64           `json:"updated_at"`
	Manifest        AdapterManifest `json:"manifest"`
}

func (s *Store) initializeAgentAdapters() error {
	_, err := s.DB.Exec(`CREATE TABLE IF NOT EXISTS deermate_agent_adapters(
  device TEXT NOT NULL,
  adapter TEXT NOT NULL,
  owner TEXT NOT NULL,
  manifest TEXT NOT NULL,
  health TEXT NOT NULL,
  detected_version TEXT NOT NULL DEFAULT '',
  health_reason TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL,
  PRIMARY KEY(device, adapter)
);
CREATE INDEX IF NOT EXISTS idx_deermate_agent_adapters_owner
  ON deermate_agent_adapters(owner, adapter);
CREATE TABLE IF NOT EXISTS deermate_dispatch_decisions(
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  request TEXT NOT NULL,
  chosen TEXT,
  reason TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deermate_dispatch_decisions_owner
  ON deermate_dispatch_decisions(owner, created DESC);`)
	return err
}

func ValidateAdapterHealth(health string) error {
	if !knownHealthStates[health] {
		return fmt.Errorf("unknown health state: %q", health)
	}
	return nil
}

func ValidateAdapterManifest(m AdapterManifest) (AdapterManifest, error) {
	if !adapterIDPattern.MatchString(m.ID) {
		return AdapterManifest{}, fmt.Errorf("invalid adapter id: %q", m.ID)
	}
	name := strings.TrimSpace(m.DisplayName)
	if name == "" || len(name) > 80 || strings.ContainsRune(name, '\x00') {
		return AdapterManifest{}, errors.New("display_name must be 1..80 characters")
	}
	m.DisplayName = name
	if m.ContractVersion != adapterContractVersion {
		return AdapterManifest{}, fmt.Errorf("unsupported contract_version: %d", m.ContractVersion)
	}
	if !knownAdapterKinds[m.Kind] {
		return AdapterManifest{}, fmt.Errorf("unknown adapter kind: %q", m.Kind)
	}
	if len(m.Capabilities) == 0 {
		return AdapterManifest{}, errors.New("capabilities must not be empty")
	}
	seen := map[string]bool{}
	for _, capName := range m.Capabilities {
		if !knownCapabilities[capName] {
			return AdapterManifest{}, fmt.Errorf("unknown capability: %q", capName)
		}
		if seen[capName] {
			return AdapterManifest{}, fmt.Errorf("duplicate capability: %q", capName)
		}
		seen[capName] = true
	}
	if !knownWriteScopes[m.WriteScope] {
		return AdapterManifest{}, fmt.Errorf("unknown write_scope: %q", m.WriteScope)
	}
	if m.WriteScope == "none" {
		for _, capName := range m.Capabilities {
			if writeCapabilities[capName] {
				return AdapterManifest{}, fmt.Errorf("write_scope=none cannot declare %q", capName)
			}
		}
	}
	if !knownSessionModels[m.SessionModel] {
		return AdapterManifest{}, fmt.Errorf("unknown session_model: %q", m.SessionModel)
	}
	if !knownInterruptModes[m.Interrupt] {
		return AdapterManifest{}, fmt.Errorf("unknown interrupt mode: %q", m.Interrupt)
	}
	if len(m.OutboundActions) > 0 {
		return AdapterManifest{}, errors.New("outbound_actions must be empty in Contract v1")
	}
	m.OutboundActions = []string{}
	if m.Evidence.Transcript != "bounded" && m.Evidence.Transcript != "none" {
		return AdapterManifest{}, fmt.Errorf("unknown evidence.transcript: %q", m.Evidence.Transcript)
	}
	if m.Runtime.Binary != nil {
		bin := *m.Runtime.Binary
		if bin == "" || len(bin) > 128 || strings.ContainsAny(bin, " \t\r\n\x00") {
			return AdapterManifest{}, errors.New("runtime.binary must be non-empty without whitespace")
		}
	}
	if m.Runtime.MinVersion != nil {
		if !adapterVersionPattern.MatchString(*m.Runtime.MinVersion) {
			return AdapterManifest{}, errors.New("runtime.min_version must match X.Y or X.Y.Z")
		}
	}
	return m, nil
}

func manifestHasAll(m AdapterManifest, required []string) bool {
	have := make(map[string]bool, len(m.Capabilities))
	for _, capName := range m.Capabilities {
		have[capName] = true
	}
	for _, capName := range required {
		if !have[capName] {
			return false
		}
	}
	return true
}

func threadContinuityTier(req DispatchRequest, c AdapterCandidate) int {
	if req.CurrentAdapter == "" || c.Manifest.ID != req.CurrentAdapter {
		return 0
	}
	if req.CurrentDevice != "" && c.DeviceID == req.CurrentDevice {
		return 2
	}
	return 1
}

// AdmitAgentDispatch deterministically selects at most one eligible adapter for a
// capability request. It never degrades capabilities or relaxes health/grant checks.
func AdmitAgentDispatch(req DispatchRequest, candidates []AdapterCandidate) DispatchDecision {
	goal := strings.TrimSpace(req.Goal)
	if goal == "" || len(goal) > 4000 || strings.ContainsRune(goal, '\x00') {
		return DispatchDecision{Status: "not_admitted", Admitted: false, Reason: "invalid_request", Message: "请提供有效的任务目标。"}
	}
	if len(req.Capabilities) == 0 {
		return DispatchDecision{Status: "not_admitted", Admitted: false, Reason: "invalid_request", Message: "请指定至少一项所需能力。"}
	}
	needsWrite := false
	seenReq := map[string]bool{}
	for _, capName := range req.Capabilities {
		if !knownCapabilities[capName] || seenReq[capName] {
			return DispatchDecision{Status: "not_admitted", Admitted: false, Reason: "invalid_request", Message: "存在未知或重复的能力要求。"}
		}
		seenReq[capName] = true
		if writeCapabilities[capName] {
			needsWrite = true
		}
	}
	if req.Prefer != "" && !adapterIDPattern.MatchString(req.Prefer) {
		return DispatchDecision{Status: "not_admitted", Admitted: false, Reason: "invalid_request", Message: "指定的执行 Agent 标识无效。"}
	}

	if len(candidates) == 0 {
		return DispatchDecision{Status: "not_admitted", Admitted: false, Reason: "no_adapters_registered", Message: "还没有已连接的执行 Agent，请先在设备上安装并上报能力。"}
	}

	onlineAuthorized := 0
	enabledCount := 0
	readyCount := 0
	eligible := make([]AdapterCandidate, 0, len(candidates))

	for _, c := range candidates {
		validManifest, err := ValidateAdapterManifest(c.Manifest)
		if err != nil {
			continue
		}
		c.Manifest = validManifest
		if !c.DeviceOnline || !c.GrantValid {
			continue
		}
		onlineAuthorized++
		if !c.Enabled {
			continue
		}
		enabledCount++
		if c.Health != "ready" {
			continue
		}
		readyCount++
		if needsWrite && c.Manifest.WriteScope != "worktree" {
			continue
		}
		if !manifestHasAll(c.Manifest, req.Capabilities) {
			continue
		}
		eligible = append(eligible, c)
	}

	if len(eligible) == 0 {
		switch {
		case onlineAuthorized == 0:
			return DispatchDecision{Status: "not_admitted", Admitted: false, Reason: "no_online_authorized_device", Message: "当前没有在线且授权有效的设备可执行任务。"}
		case enabledCount == 0:
			return DispatchDecision{Status: "not_admitted", Admitted: false, Reason: "adapter_disabled", Message: "在线设备上的执行 Agent 尚未启用。"}
		case readyCount == 0:
			return DispatchDecision{Status: "not_admitted", Admitted: false, Reason: "adapter_not_ready", Message: "已启用的执行 Agent 未就绪，请检查本机安装或登录状态。"}
		default:
			return DispatchDecision{Status: "not_admitted", Admitted: false, Reason: "capability_mismatch", Message: "没有在线且已启用的 Agent 满足所需能力，不会自动降级执行。"}
		}
	}

	slices.SortFunc(eligible, func(a, b AdapterCandidate) int {
		aPref := req.Prefer != "" && a.Manifest.ID == req.Prefer
		bPref := req.Prefer != "" && b.Manifest.ID == req.Prefer
		if aPref != bPref {
			if aPref {
				return -1
			}
			return 1
		}
		aTier := threadContinuityTier(req, a)
		bTier := threadContinuityTier(req, b)
		if aTier != bTier {
			if aTier > bTier {
				return -1
			}
			return 1
		}
		if a.IsDefault != b.IsDefault {
			if a.IsDefault {
				return -1
			}
			return 1
		}
		if c := strings.Compare(a.Manifest.ID, b.Manifest.ID); c != 0 {
			return c
		}
		return strings.Compare(a.DeviceID, b.DeviceID)
	})

	chosen := eligible[0]
	reason := "deterministic_first"
	switch {
	case req.Prefer != "" && chosen.Manifest.ID == req.Prefer:
		reason = "preferred"
	case req.CurrentAdapter != "" && chosen.Manifest.ID == req.CurrentAdapter:
		reason = "current_thread"
	case chosen.IsDefault:
		reason = "user_default"
	}

	deviceLabel := chosen.DeviceName
	if deviceLabel == "" {
		deviceLabel = chosen.DeviceID
	}
	caps := make([]string, len(chosen.Manifest.Capabilities))
	copy(caps, chosen.Manifest.Capabilities)

	return DispatchDecision{
		Status:   "admitted",
		Admitted: true,
		Chosen: &DispatchedTarget{
			DeviceID:     chosen.DeviceID,
			DeviceName:   chosen.DeviceName,
			AdapterID:    chosen.Manifest.ID,
			DisplayName:  chosen.Manifest.DisplayName,
			Kind:         chosen.Manifest.Kind,
			WriteScope:   chosen.Manifest.WriteScope,
			Capabilities: caps,
		},
		Reason:  reason,
		Message: fmt.Sprintf("已由 Go 准入选择 %s（设备 %s）。", chosen.Manifest.DisplayName, deviceLabel),
	}
}

func (s *Server) adapterWriteTx(ctx context.Context) (*sql.Tx, error) {
	tx, err := s.Store.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE deermate_agent_adapters SET updated=updated WHERE 0"); err != nil {
		tx.Rollback()
		return nil, err
	}
	return tx, nil
}

func (s *Server) agentAdapterRoutes() {
	s.mux.HandleFunc("POST /api/agent-devices/adapters", s.agentDeviceAdaptersReport)
	s.mux.HandleFunc("GET /api/agent-adapters", s.protected(true, s.listAgentAdapters))
	s.mux.HandleFunc("PATCH /api/agent-adapters/{device}/{adapter}", s.protected(true, s.updateAgentAdapter))
	s.mux.HandleFunc("POST /api/agent-adapters/dispatch", s.protected(true, s.dispatchAgentHTTP))
	s.mux.HandleFunc("POST /internal/deermate/agent-dispatch", s.dispatchAgentInternal)
}

func (s *Server) agentDeviceAdaptersReport(w http.ResponseWriter, r *http.Request) {
	d, ok := s.agentDeviceAuth(w, r)
	if !ok {
		return
	}
	var body struct {
		Adapters []struct {
			Manifest        AdapterManifest `json:"manifest"`
			Health          string          `json:"health"`
			DetectedVersion string          `json:"detected_version"`
			Reason          string          `json:"reason"`
		} `json:"adapters"`
	}
	if !decode(w, r, &body) {
		return
	}
	if len(body.Adapters) == 0 || len(body.Adapters) > 32 {
		fail(w, 422, "invalid_input", "Provide between 1 and 32 adapters")
		return
	}
	type preparedAdapter struct {
		manifestJSON    string
		id              string
		health          string
		detectedVersion string
		reason          string
	}
	prepared := make([]preparedAdapter, 0, len(body.Adapters))
	seen := map[string]bool{}
	for _, item := range body.Adapters {
		manifest, err := ValidateAdapterManifest(item.Manifest)
		if err != nil {
			fail(w, 422, "invalid_manifest", err.Error())
			return
		}
		if seen[manifest.ID] {
			fail(w, 422, "invalid_manifest", "duplicate adapter id in report: "+manifest.ID)
			return
		}
		seen[manifest.ID] = true
		if err := ValidateAdapterHealth(item.Health); err != nil {
			fail(w, 422, "invalid_manifest", err.Error())
			return
		}
		ver := strings.TrimSpace(item.DetectedVersion)
		if len(ver) > 64 || strings.ContainsRune(ver, '\x00') {
			fail(w, 422, "invalid_input", "detected_version exceeds 64 bytes")
			return
		}
		raw, err := json.Marshal(manifest)
		if err != nil {
			fail(w, 422, "invalid_manifest", "cannot serialize manifest")
			return
		}
		prepared = append(prepared, preparedAdapter{
			manifestJSON:    string(raw),
			id:              manifest.ID,
			health:          item.Health,
			detectedVersion: ver,
			reason:          safeWorkText(item.Reason, 256),
		})
	}

	now := time.Now().Unix()
	tx, err := s.adapterWriteTx(r.Context())
	if err != nil {
		storeError(w, err)
		return
	}
	defer tx.Rollback()
	for _, item := range prepared {
		if _, err := tx.Exec(
			`INSERT INTO deermate_agent_adapters
			 (device, adapter, owner, manifest, health, detected_version, health_reason, enabled, is_default, updated)
			 VALUES(?,?,?,?,?,?,?,0,0,?)
			 ON CONFLICT(device, adapter) DO UPDATE SET
			   owner=excluded.owner,
			   manifest=excluded.manifest,
			   health=excluded.health,
			   detected_version=excluded.detected_version,
			   health_reason=excluded.health_reason,
			   updated=excluded.updated`,
			d.ID, item.id, d.Owner, item.manifestJSON, item.health, item.detectedVersion, item.reason, now,
		); err != nil {
			storeError(w, err)
			return
		}
	}
	if err := tx.Commit(); err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"device_id": d.ID, "accepted": len(prepared), "updated_at": now})
}

func (s *Server) loadOwnerAdapters(ctx context.Context, owner string) ([]adapterRecordView, error) {
	now := time.Now().Unix()
	devices := map[string]agentDevice{}
	devRows, err := s.Store.DB.QueryContext(ctx, "SELECT data FROM deermate_agent_devices WHERE owner=? LIMIT 128", owner)
	if err != nil {
		return nil, err
	}
	for devRows.Next() {
		var data string
		var d agentDevice
		if devRows.Scan(&data) == nil && json.Unmarshal([]byte(data), &d) == nil {
			devices[d.ID] = d
		}
	}
	if err := devRows.Err(); err != nil {
		devRows.Close()
		return nil, err
	}
	devRows.Close()

	validDevices := map[string]bool{}
	grants, err := s.agentGrants(owner)
	if err != nil {
		return nil, err
	}
	for _, g := range grants {
		state := grantState(g, now)
		if state != "active" && state != "expiring" {
			continue
		}
		if d, ok := devices[g.Device]; ok && d.Instance == g.Instance && g.Active != nil && slices.Contains(g.Active.Operations, "submit") {
			validDevices[g.Device] = true
		}
	}

	rows, err := s.Store.DB.QueryContext(
		ctx,
		`SELECT device, adapter, manifest, health, detected_version, health_reason, enabled, is_default, updated
		 FROM deermate_agent_adapters WHERE owner=? ORDER BY adapter, device LIMIT 256`,
		owner,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []adapterRecordView{}
	for rows.Next() {
		var deviceID, adapterID, manifestRaw, health, detectedVersion, healthReason string
		var enabledInt, defaultInt int
		var updatedAt int64
		if err := rows.Scan(&deviceID, &adapterID, &manifestRaw, &health, &detectedVersion, &healthReason, &enabledInt, &defaultInt, &updatedAt); err != nil {
			return nil, err
		}
		var manifest AdapterManifest
		if err := json.Unmarshal([]byte(manifestRaw), &manifest); err != nil {
			continue
		}
		d, hasDevice := devices[deviceID]
		online := hasDevice && d.Worker == "reachable" && now-d.LastSeen <= 90
		out = append(out, adapterRecordView{
			DeviceID:        deviceID,
			DeviceName:      d.Name,
			DeviceOnline:    online,
			GrantValid:      validDevices[deviceID],
			AdapterID:       adapterID,
			Health:          health,
			DetectedVersion: detectedVersion,
			HealthReason:    healthReason,
			Enabled:         enabledInt == 1,
			IsDefault:       defaultInt == 1,
			UpdatedAt:       updatedAt,
			Manifest:        manifest,
		})
	}
	return out, rows.Err()
}

func (s *Server) listAgentAdapters(w http.ResponseWriter, r *http.Request) {
	items, err := s.loadOwnerAdapters(r.Context(), sessionOf(r).User.ID)
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{
		"adapters":    items,
		"quarantined": s.cfg.RestoreQuarantine,
	})
}

func (s *Server) updateAgentAdapter(w http.ResponseWriter, r *http.Request) {
	owner := sessionOf(r).User.ID
	deviceID := r.PathValue("device")
	adapterID := r.PathValue("adapter")
	if deviceID == "" || !adapterIDPattern.MatchString(adapterID) {
		fail(w, 422, "invalid_input", "Valid device and adapter IDs are required")
		return
	}
	var body struct {
		Enabled   *bool `json:"enabled"`
		IsDefault *bool `json:"is_default"`
	}
	if !decode(w, r, &body) {
		return
	}
	if body.Enabled == nil && body.IsDefault == nil {
		fail(w, 422, "invalid_input", "Specify enabled and/or is_default")
		return
	}

	tx, err := s.adapterWriteTx(r.Context())
	if err != nil {
		storeError(w, err)
		return
	}
	defer tx.Rollback()

	var curEnabledInt, curDefaultInt int
	err = tx.QueryRowContext(
		r.Context(),
		"SELECT enabled, is_default FROM deermate_agent_adapters WHERE device=? AND adapter=? AND owner=?",
		deviceID, adapterID, owner,
	).Scan(&curEnabledInt, &curDefaultInt)
	if errors.Is(err, sql.ErrNoRows) {
		storeError(w, ErrNotFound)
		return
	}
	if err != nil {
		storeError(w, err)
		return
	}

	nextEnabled := curEnabledInt == 1
	if body.Enabled != nil {
		nextEnabled = *body.Enabled
	}
	nextDefault := curDefaultInt == 1
	if body.IsDefault != nil {
		nextDefault = *body.IsDefault
	}
	if !nextEnabled {
		if body.IsDefault != nil && *body.IsDefault {
			fail(w, 422, "invalid_input", "Enable this adapter before setting it as default")
			return
		}
		nextDefault = false
	}
	if nextDefault {
		if _, err := tx.ExecContext(r.Context(), "UPDATE deermate_agent_adapters SET is_default=0 WHERE owner=?", owner); err != nil {
			storeError(w, err)
			return
		}
	}
	enabledVal, defaultVal := 0, 0
	if nextEnabled {
		enabledVal = 1
	}
	if nextDefault {
		defaultVal = 1
	}
	now := time.Now().Unix()
	if _, err := tx.ExecContext(
		r.Context(),
		"UPDATE deermate_agent_adapters SET enabled=?, is_default=?, updated=? WHERE device=? AND adapter=? AND owner=?",
		enabledVal, defaultVal, now, deviceID, adapterID, owner,
	); err != nil {
		storeError(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{
		"device_id":  deviceID,
		"adapter_id": adapterID,
		"enabled":    nextEnabled,
		"is_default": nextDefault,
		"updated_at": now,
	})
}

func (s *Server) executeDispatchForOwner(ctx context.Context, owner string, req DispatchRequest) (DispatchDecision, error) {
	if req.CurrentAdapter == "" && req.ThreadID != "" {
		var chosenRaw sql.NullString
		err := s.Store.DB.QueryRowContext(
			ctx,
			"SELECT chosen FROM deermate_dispatch_decisions WHERE owner=? AND thread_id=? AND chosen IS NOT NULL ORDER BY created DESC, rowid DESC LIMIT 1",
			owner, req.ThreadID,
		).Scan(&chosenRaw)
		if err == nil && chosenRaw.Valid {
			var prev DispatchedTarget
			if json.Unmarshal([]byte(chosenRaw.String), &prev) == nil {
				req.CurrentAdapter = prev.AdapterID
				req.CurrentDevice = prev.DeviceID
			}
		}
	}

	items, err := s.loadOwnerAdapters(ctx, owner)
	if err != nil {
		return DispatchDecision{}, err
	}
	candidates := make([]AdapterCandidate, 0, len(items))
	for _, item := range items {
		candidates = append(candidates, AdapterCandidate{
			DeviceID:     item.DeviceID,
			DeviceName:   item.DeviceName,
			DeviceOnline: item.DeviceOnline,
			GrantValid:   item.GrantValid,
			Enabled:      item.Enabled,
			Health:       item.Health,
			IsDefault:    item.IsDefault,
			Manifest:     item.Manifest,
		})
	}

	decision := AdmitAgentDispatch(req, candidates)
	decisionID := "disp_" + uuid()[:16]
	decision.DecisionID = decisionID

	reqBytes, _ := json.Marshal(req)
	var chosenArg any
	if decision.Chosen != nil {
		chosenBytes, _ := json.Marshal(decision.Chosen)
		chosenArg = string(chosenBytes)
	}

	tx, err := s.adapterWriteTx(ctx)
	if err != nil {
		return DispatchDecision{}, err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(
		ctx,
		`INSERT INTO deermate_dispatch_decisions(id, owner, thread_id, request, chosen, reason, created)
		 VALUES(?,?,?,?,?,?,?)`,
		decisionID, owner, req.ThreadID, string(reqBytes), chosenArg, decision.Reason, time.Now().Unix(),
	); err != nil {
		return DispatchDecision{}, err
	}
	if err := tx.Commit(); err != nil {
		return DispatchDecision{}, err
	}
	return decision, nil
}

func (s *Server) dispatchAgentHTTP(w http.ResponseWriter, r *http.Request) {
	var req DispatchRequest
	if !decode(w, r, &req) {
		return
	}
	decision, err := s.executeDispatchForOwner(r.Context(), sessionOf(r).User.ID, req)
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, decision)
}

func (s *Server) verifyInternalPurposeToken(token, expectedPurpose string) (User, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return User{}, ErrCredentials
	}
	headerBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return User{}, ErrCredentials
	}
	var hdr struct {
		Alg string `json:"alg"`
		Typ string `json:"typ"`
	}
	if json.Unmarshal(headerBytes, &hdr) != nil || hdr.Alg != "HS256" {
		return User{}, ErrCredentials
	}
	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return User{}, ErrCredentials
	}
	mac := hmac.New(sha256.New, []byte(s.cfg.JWTSecret))
	_, _ = mac.Write([]byte(parts[0] + "." + parts[1]))
	expectedSig := mac.Sum(nil)
	if len(sigBytes) != len(expectedSig) || subtle.ConstantTimeCompare(sigBytes, expectedSig) != 1 {
		return User{}, ErrCredentials
	}
	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return User{}, ErrCredentials
	}
	var claims struct {
		Sub     string `json:"sub"`
		Purpose string `json:"purpose"`
		Iat     int64  `json:"iat"`
		Exp     int64  `json:"exp"`
	}
	now := time.Now().Unix()
	if json.Unmarshal(payloadBytes, &claims) != nil || claims.Sub == "" || claims.Purpose != expectedPurpose || claims.Exp <= now || claims.Iat > now+60 || claims.Exp-claims.Iat > 300 {
		return User{}, ErrCredentials
	}
	u, err := s.Store.User(claims.Sub)
	if err != nil || u.Disabled || u.Role != "admin" {
		return User{}, ErrCredentials
	}
	return u, nil
}

func (s *Server) dispatchAgentInternal(w http.ResponseWriter, r *http.Request) {
	authHeader := r.Header.Get("Authorization")
	if !strings.HasPrefix(authHeader, "Bearer ") {
		fail(w, 401, "token_invalid", "Internal bearer authorization required")
		return
	}
	token := strings.TrimPrefix(authHeader, "Bearer ")
	u, err := s.verifyInternalPurposeToken(token, "deermate-agent-dispatch")
	if err != nil {
		fail(w, 401, "token_invalid", "Internal dispatch authorization rejected")
		return
	}
	var req DispatchRequest
	if !decode(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.ThreadID) == "" {
		fail(w, 422, "invalid_input", "thread_id is required")
		return
	}
	decision, err := s.executeDispatchForOwner(r.Context(), u.ID, req)
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, decision)
}
