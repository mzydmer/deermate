package controlplane

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
)

var artifactPathPattern = regexp.MustCompile(`(?:[a-zA-Z0-9_.-]+/)+[a-zA-Z0-9_.-]+\.[a-zA-Z0-9]{1,12}|[a-zA-Z0-9_.-]+\.(?:go|py|ts|tsx|js|jsx|md|json|sql|yaml|yml|toml)`)

type WorkEpisode struct {
	ID               string   `json:"id"`
	Owner            string   `json:"-"`
	WorkID           string   `json:"work_id"`
	ThreadID         string   `json:"thread_id"`
	ProjectLabel     string   `json:"project_label"`
	Title            string   `json:"title"`
	GoalSummary      string   `json:"goal_summary"`
	OutcomeStatus    string   `json:"outcome_status"`
	ValidationStatus string   `json:"validation_status"`
	TouchedArtifacts []string `json:"touched_artifacts"`
	OpenIssues       string   `json:"open_issues"`
	SourceRevision   int64    `json:"source_revision"`
	UpdatedAt        int64    `json:"updated_at"`
	ArchivedAt       int64    `json:"archived_at"`
}

type StaleMemoryItem struct {
	ID                 string `json:"id"`
	Category           string `json:"category"`
	Scope              string `json:"scope"`
	Status             string `json:"status"`
	Revision           int64  `json:"revision"`
	UpdatedAt          int64  `json:"updated_at"`
	ExpiresAt          int64  `json:"expires_at,omitempty"`
	LifecycleState     string `json:"lifecycle_state"`
	ValidAt            int64  `json:"valid_at,omitempty"`
	InvalidAt          int64  `json:"invalid_at,omitempty"`
	SupersededBy       string `json:"superseded_by,omitempty"`
	StaleReason        string `json:"stale_reason,omitempty"`
	LastRecalledAt     int64  `json:"last_recalled_at,omitempty"`
	RecallCount        int64  `json:"recall_count,omitempty"`
	ConsolidationRunID string `json:"consolidation_run_id,omitempty"`
	Content            string `json:"content"`
}

type ConsolidationActionRecord struct {
	ID             string   `json:"id"`
	RunID          string   `json:"run_id"`
	ActionKind     string   `json:"action_kind"`
	SourceFactIDs  []string `json:"source_fact_ids"`
	TargetFactID   string   `json:"target_fact_id,omitempty"`
	Reason         string   `json:"reason"`
	UndoneAt       int64    `json:"undone_at"`
	TargetContent  string   `json:"target_content,omitempty"`
	SourcePreviews []string `json:"source_previews,omitempty"`
}

type ConsolidationReceipt struct {
	Merged         int    `json:"merged"`
	Superseded     int    `json:"superseded"`
	Archived       int    `json:"archived"`
	LessonsAdded   int    `json:"lessons_added"`
	Checked        int    `json:"checked"`
	Remaining      int    `json:"remaining,omitempty"`
	ShortCircuited bool   `json:"short_circuited,omitempty"`
	Note           string `json:"note,omitempty"`
}

type ConsolidationRun struct {
	ID               string                      `json:"id"`
	Owner            string                      `json:"-"`
	TriggerKind      string                      `json:"trigger_kind"`
	Status           string                      `json:"status"`
	ProviderState    string                      `json:"provider_state"`
	PolicyRevision   int64                       `json:"policy_revision"`
	DeletionRevision int64                       `json:"deletion_revision"`
	ModelFrozen      string                      `json:"model_frozen,omitempty"`
	InputCount       int                         `json:"input_count"`
	Receipt          ConsolidationReceipt        `json:"receipt"`
	FailureCode      string                      `json:"failure_code,omitempty"`
	CreatedAt        int64                       `json:"created_at"`
	CompletedAt      int64                       `json:"completed_at,omitempty"`
	Actions          []ConsolidationActionRecord `json:"actions"`
}

type consolidationCandidateFact struct {
	Ref     MemoryReference `json:"ref"`
	Content string          `json:"content"`
}

type consolidationModelAction struct {
	ActionKind    string   `json:"action_kind"`
	SourceFactIDs []string `json:"source_fact_ids"`
	Content       string   `json:"content"`
	Category      string   `json:"category"`
	Scope         string   `json:"scope"`
	Project       string   `json:"project"`
	Evidence      string   `json:"evidence"`
	Reason        string   `json:"reason"`
}

type consolidationPriorState struct {
	FactID         string `json:"fact_id"`
	Status         string `json:"status"`
	LifecycleState string `json:"lifecycle_state"`
	InvalidAt      int64  `json:"invalid_at"`
	SupersededBy   string `json:"superseded_by"`
	StaleReason    string `json:"stale_reason"`
}

func (s *Store) initializeMemoryGovernance() error {
	if err := ensureTableColumns(s.DB, "deermate_personal_profiles", []struct{ name, definition string }{
		{"episode_recall_enabled", "INTEGER NOT NULL DEFAULT 1"},
		{"consolidation_schedule", "TEXT NOT NULL DEFAULT 'off'"},
	}); err != nil {
		return err
	}
	if err := ensureTableColumns(s.DB, "deermate_memory_refs", []struct{ name, definition string }{
		{"lifecycle_state", "TEXT NOT NULL DEFAULT 'active'"},
		{"valid_at", "INTEGER NOT NULL DEFAULT 0"},
		{"invalid_at", "INTEGER NOT NULL DEFAULT 0"},
		{"superseded_by", "TEXT NOT NULL DEFAULT ''"},
		{"stale_reason", "TEXT NOT NULL DEFAULT ''"},
		{"last_recalled_at", "INTEGER NOT NULL DEFAULT 0"},
		{"recall_count", "INTEGER NOT NULL DEFAULT 0"},
		{"consolidation_run_id", "TEXT NOT NULL DEFAULT ''"},
	}); err != nil {
		return err
	}
	_, err := s.DB.Exec(`
UPDATE deermate_memory_refs SET valid_at=updated_at WHERE valid_at=0 AND status='active';
UPDATE deermate_memory_refs SET lifecycle_state='forgotten' WHERE status IN ('deleted','suppressed') AND lifecycle_state='active';
CREATE TABLE IF NOT EXISTS deermate_work_episodes (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL REFERENCES users(id),
 work_id TEXT NOT NULL,
 thread_id TEXT NOT NULL,
 project_label TEXT NOT NULL DEFAULT '',
 title TEXT NOT NULL,
 goal_summary TEXT NOT NULL,
 outcome_status TEXT NOT NULL,
 validation_status TEXT NOT NULL,
 touched_artifacts TEXT NOT NULL DEFAULT '[]',
 open_issues TEXT NOT NULL DEFAULT '',
 source_revision INTEGER NOT NULL DEFAULT 0,
 updated_at INTEGER NOT NULL,
 archived_at INTEGER NOT NULL DEFAULT 0,
 UNIQUE(owner,work_id));
CREATE INDEX IF NOT EXISTS deermate_work_episodes_owner ON deermate_work_episodes(owner,archived_at,updated_at DESC);
CREATE TABLE IF NOT EXISTS deermate_memory_consolidations (
 id TEXT PRIMARY KEY,
 owner TEXT NOT NULL REFERENCES users(id),
 trigger_kind TEXT NOT NULL,
 status TEXT NOT NULL,
 provider_state TEXT NOT NULL DEFAULT 'reserved',
 policy_revision INTEGER NOT NULL,
 deletion_revision INTEGER NOT NULL,
 model_frozen TEXT NOT NULL DEFAULT '',
 input_count INTEGER NOT NULL DEFAULT 0,
 candidate_ids TEXT NOT NULL DEFAULT '[]',
 raw_result TEXT NOT NULL DEFAULT '',
 receipt_json TEXT NOT NULL DEFAULT '{}',
 failure_code TEXT NOT NULL DEFAULT '',
 lease_until INTEGER NOT NULL DEFAULT 0,
 request_hash TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL,
 completed_at INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS deermate_memory_consolidations_queue ON deermate_memory_consolidations(status,lease_until,created_at);
CREATE TABLE IF NOT EXISTS deermate_memory_consolidation_actions (
 id TEXT PRIMARY KEY,
 run_id TEXT NOT NULL REFERENCES deermate_memory_consolidations(id),
 owner TEXT NOT NULL REFERENCES users(id),
 action_kind TEXT NOT NULL,
 source_fact_ids TEXT NOT NULL,
 target_fact_id TEXT NOT NULL DEFAULT '',
 prior_states_json TEXT NOT NULL DEFAULT '[]',
 reason TEXT NOT NULL,
 undone_at INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS deermate_memory_consolidation_actions_run ON deermate_memory_consolidation_actions(owner,run_id);
CREATE TABLE IF NOT EXISTS deermate_memory_consolidation_budget (
 owner TEXT NOT NULL REFERENCES users(id),
 window_key TEXT NOT NULL,
 used INTEGER NOT NULL,
 PRIMARY KEY(owner,window_key));`)
	return err
}

func ensureTableColumns(db *sql.DB, table string, defs []struct{ name, definition string }) error {
	rows, err := db.Query("PRAGMA table_info(" + table + ")")
	if err != nil {
		return err
	}
	existing := map[string]bool{}
	for rows.Next() {
		var cid, notnull, pk int
		var name, kind string
		var def any
		if err = rows.Scan(&cid, &name, &kind, &notnull, &def, &pk); err != nil {
			rows.Close()
			return err
		}
		existing[name] = true
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, col := range defs {
		if !existing[col.name] {
			if _, err = db.Exec("ALTER TABLE " + table + " ADD COLUMN " + col.name + " " + col.definition); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *Server) memoryGovernanceRoutes() {
	s.mux.HandleFunc("GET /api/me/memory/episodes", s.protected(false, s.memoryEpisodes))
	s.mux.HandleFunc("POST /api/me/memory/episodes/{id}/archive", s.protected(false, s.memoryEpisodeArchive))
	s.mux.HandleFunc("GET /api/me/memory/stale", s.protected(false, s.memoryStale))
	s.mux.HandleFunc("POST /api/me/memory/stale/archive-all", s.protected(false, s.memoryArchiveAllStale))
	s.mux.HandleFunc("POST /api/me/memory/facts/{id}/archive", s.protected(false, s.memoryFactArchive))
	s.mux.HandleFunc("POST /api/me/memory/facts/{id}/keep", s.protected(false, s.memoryFactKeep))
	s.mux.HandleFunc("POST /api/me/memory/facts/{id}/restore", s.protected(false, s.memoryFactRestore))
	s.mux.HandleFunc("GET /api/me/memory/consolidations", s.protected(false, s.memoryConsolidationsList))
	s.mux.HandleFunc("POST /api/me/memory/consolidations", s.protected(false, s.memoryConsolidationStart))
	s.mux.HandleFunc("POST /api/me/memory/consolidations/{id}/undo", s.protected(false, s.memoryConsolidationUndo))
	s.mux.HandleFunc("PATCH /api/me/memory/settings", s.protected(false, s.personalProfile))
}

func truncateUTF8(value string, maxBytes int) string {
	value = strings.TrimSpace(value)
	if len(value) <= maxBytes {
		return value
	}
	runes := []rune(value)
	for len(string(runes)) > maxBytes && len(runes) > 0 {
		runes = runes[:len(runes)-1]
	}
	return strings.TrimSpace(string(runes))
}

func sanitizeEpisodeText(raw string, maxBytes int) string {
	var b strings.Builder
	for _, r := range strings.TrimSpace(raw) {
		if unicode.IsControl(r) && r != ' ' && r != '\t' && r != '\n' {
			continue
		}
		if r == '\n' || r == '\t' {
			b.WriteRune(' ')
			continue
		}
		b.WriteRune(r)
	}
	cleaned := strings.Join(strings.Fields(b.String()), " ")
	if cleaned == "" {
		return ""
	}
	if !validMemoryText(cleaned) {
		return "[redacted]"
	}
	return truncateUTF8(cleaned, maxBytes)
}

func extractRelativeArtifacts(v workRecord) []string {
	seen := map[string]bool{}
	out := []string{}
	add := func(candidate string) {
		candidate = strings.TrimSpace(candidate)
		if candidate == "" || strings.HasPrefix(candidate, "/") || strings.Contains(candidate, "..") || len(candidate) > 120 {
			return
		}
		if !validMemoryText(candidate) || seen[candidate] {
			return
		}
		seen[candidate] = true
		if len(out) < 10 {
			out = append(out, candidate)
		}
	}
	if rawList, ok := v.Data["touched_artifacts"].([]any); ok {
		for _, item := range rawList {
			if s, ok := item.(string); ok {
				add(s)
			}
		}
	}
	preview := workString(v, "preview")
	for _, match := range artifactPathPattern.FindAllString(preview, 20) {
		add(match)
	}
	return out
}

func episodeFTSTable(owner string) string {
	return "deermate_episode_fts_" + digest(owner)[:24]
}

func ensureEpisodeFTSTx(tx *sql.Tx, owner string) (string, error) {
	table := episodeFTSTable(owner)
	_, err := tx.Exec("CREATE VIRTUAL TABLE IF NOT EXISTS " + table + " USING fts5(id UNINDEXED,title,body,tokenize='trigram')")
	return table, err
}

func episodeIndexTx(tx *sql.Tx, ep WorkEpisode) error {
	table, err := ensureEpisodeFTSTx(tx, ep.Owner)
	if err != nil {
		return err
	}
	if _, err = tx.Exec("DELETE FROM "+table+" WHERE id=?", ep.ID); err != nil {
		return err
	}
	if ep.ArchivedAt != 0 {
		return nil
	}
	body := strings.TrimSpace(ep.ProjectLabel + " " + ep.GoalSummary + " " + strings.Join(ep.TouchedArtifacts, " ") + " " + ep.OpenIssues)
	_, err = tx.Exec("INSERT INTO "+table+"(id,title,body) VALUES(?,?,?)", ep.ID, ep.Title, body)
	return err
}

func upsertWorkEpisodeTx(tx *sql.Tx, v workRecord) error {
	if v.Kind != "work" {
		return nil
	}
	thread := workString(v, "thread_id")
	if thread != "" {
		mode, err := topicMemoryMode(tx, v.Owner, thread)
		if err != nil {
			return err
		}
		if mode == "temporary" {
			return nil
		}
	}
	outcome := workString(v, "outcome")
	stage := workString(v, "stage")
	outcomeStatus := "unverified"
	switch {
	case outcome == "completed" || stage == "completed":
		outcomeStatus = "completed"
	case outcome == "failed" || outcome == "error" || stage == "failed" || stage == "error":
		outcomeStatus = "failed"
	case outcome == "cancelled" || outcome == "cancelled_before_dispatch" || outcome == "not_needed" || stage == "cancelled" || v.State == "closed":
		outcomeStatus = "cancelled"
	}
	validationStatus := "not_checked"
	verified, hasVerified := v.Data["verified"].(bool)
	switch {
	case verified:
		validationStatus = "passed"
	case hasVerified && outcomeStatus == "failed":
		validationStatus = "failed"
	case outcomeStatus == "completed":
		validationStatus = "unverified"
	}
	if stage == "verification_required" && validationStatus == "not_checked" {
		validationStatus = "unverified"
	}
	artifacts := extractRelativeArtifacts(v)
	artifactsJSON, _ := json.Marshal(artifacts)
	openIssues := ""
	if outcomeStatus == "failed" || validationStatus == "unverified" || stage == "verification_required" || stage == "handoff" {
		openIssues = sanitizeEpisodeText(workString(v, "preview"), 400)
	}
	title := sanitizeEpisodeText(workString(v, "title"), 160)
	if title == "" {
		title = sanitizeEpisodeText(workString(v, "goal"), 160)
	}
	if title == "" {
		title = "Work " + v.ID
	}
	goalSummary := sanitizeEpisodeText(workString(v, "goal"), 400)
	projectLabel := sanitizeEpisodeText(workString(v, "project"), 100)
	now := time.Now().Unix()
	epID := "ep_" + digest(v.Owner+"\x00work\x00"+v.ID)[:32]
	_, err := tx.Exec(`
INSERT INTO deermate_work_episodes(id,owner,work_id,thread_id,project_label,title,goal_summary,outcome_status,validation_status,touched_artifacts,open_issues,source_revision,updated_at,archived_at)
VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0)
ON CONFLICT(owner,work_id) DO UPDATE SET
 thread_id=excluded.thread_id,
 project_label=excluded.project_label,
 title=excluded.title,
 goal_summary=excluded.goal_summary,
 outcome_status=excluded.outcome_status,
 validation_status=excluded.validation_status,
 touched_artifacts=excluded.touched_artifacts,
 open_issues=excluded.open_issues,
 source_revision=excluded.source_revision,
 updated_at=excluded.updated_at`,
		epID, v.Owner, v.ID, thread, projectLabel, title, goalSummary, outcomeStatus, validationStatus, string(artifactsJSON), openIssues, v.Revision, now)
	if err != nil {
		return err
	}
	var archivedAt int64
	if err = tx.QueryRow("SELECT archived_at FROM deermate_work_episodes WHERE id=? AND owner=?", epID, v.Owner).Scan(&archivedAt); err != nil {
		return err
	}
	return episodeIndexTx(tx, WorkEpisode{
		ID:               epID,
		Owner:            v.Owner,
		WorkID:           v.ID,
		ThreadID:         thread,
		ProjectLabel:     projectLabel,
		Title:            title,
		GoalSummary:      goalSummary,
		OutcomeStatus:    outcomeStatus,
		ValidationStatus: validationStatus,
		TouchedArtifacts: artifacts,
		OpenIssues:       openIssues,
		SourceRevision:   v.Revision,
		UpdatedAt:        now,
		ArchivedAt:       archivedAt,
	})
}

func (s *Store) syncTerminalTaskEpisodes(ctx context.Context, owner string) error {
	var hasTasks, hasThreads int
	if err := s.DB.QueryRow("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='mcp_tasks'").Scan(&hasTasks); err != nil || hasTasks == 0 {
		return nil
	}
	if err := s.DB.QueryRow("SELECT count(*) FROM sqlite_master WHERE type='table' AND name='threads_meta'").Scan(&hasThreads); err != nil || hasThreads == 0 {
		return nil
	}
	rows, err := s.DB.QueryContext(ctx, `
SELECT m.id,m.thread_id,coalesce(t.display_name,''),m.status,coalesce(m.result,''),coalesce(CAST(strftime('%s',m.updated_at) AS INTEGER),0)
FROM mcp_tasks m
JOIN threads_meta t ON t.thread_id=m.thread_id AND t.user_id=m.user_id
WHERE m.user_id=? AND t.project_id IS NULL AND coalesce(json_extract(t.metadata_json,'$.deerflow_archived'),0)=0
AND m.status IN ('completed','failed','cancelled')
ORDER BY m.updated_at DESC,m.id DESC LIMIT 20`, owner)
	if err != nil {
		return nil
	}
	type taskRow struct {
		id, thread, title, status, result string
		updated                           int64
	}
	tasks := []taskRow{}
	for rows.Next() {
		var r taskRow
		if rows.Scan(&r.id, &r.thread, &r.title, &r.status, &r.result, &r.updated) == nil {
			tasks = append(tasks, r)
		}
	}
	rows.Close()
	if len(tasks) == 0 {
		return nil
	}
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, task := range tasks {
		mode, err := topicMemoryMode(tx, owner, task.thread)
		if err != nil || mode == "temporary" {
			continue
		}
		epID := "ep_" + digest(owner+"\x00task\x00"+task.id)[:32]
		title := sanitizeEpisodeText(task.title, 160)
		if title == "" {
			title = "Task " + task.id
		}
		var parsed struct {
			Summary          string `json:"summary"`
			ValidationStatus string `json:"validation_status"`
		}
		_ = json.Unmarshal([]byte(task.result), &parsed)
		goalSummary := sanitizeEpisodeText(parsed.Summary, 400)
		if goalSummary == "" {
			goalSummary = title
		}
		validation := "not_checked"
		switch parsed.ValidationStatus {
		case "passed", "failed", "unverified", "not_checked":
			validation = parsed.ValidationStatus
		default:
			if task.status == "completed" {
				validation = "unverified"
			}
		}
		updatedAt := task.updated
		if updatedAt <= 0 {
			updatedAt = time.Now().Unix()
		}
		res, err := tx.Exec(`INSERT OR IGNORE INTO deermate_work_episodes(id,owner,work_id,thread_id,project_label,title,goal_summary,outcome_status,validation_status,touched_artifacts,open_issues,source_revision,updated_at,archived_at) VALUES(?,?,?,?,'',?,?,?,?,'[]','',1,?,0)`,
			epID, owner, "task:"+task.id, task.thread, title, goalSummary, task.status, validation, updatedAt)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 1 {
			if err = episodeIndexTx(tx, WorkEpisode{
				ID:               epID,
				Owner:            owner,
				WorkID:           "task:" + task.id,
				ThreadID:         task.thread,
				Title:            title,
				GoalSummary:      goalSummary,
				OutcomeStatus:    task.status,
				ValidationStatus: validation,
				TouchedArtifacts: []string{},
				UpdatedAt:        updatedAt,
			}); err != nil {
				return err
			}
		}
	}
	return tx.Commit()
}

func scanEpisode(row scanner) (WorkEpisode, error) {
	var ep WorkEpisode
	var rawArtifacts string
	err := row.Scan(&ep.ID, &ep.Owner, &ep.WorkID, &ep.ThreadID, &ep.ProjectLabel, &ep.Title, &ep.GoalSummary, &ep.OutcomeStatus, &ep.ValidationStatus, &rawArtifacts, &ep.OpenIssues, &ep.SourceRevision, &ep.UpdatedAt, &ep.ArchivedAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	ep.TouchedArtifacts = []string{}
	_ = json.Unmarshal([]byte(rawArtifacts), &ep.TouchedArtifacts)
	if ep.TouchedArtifacts == nil {
		ep.TouchedArtifacts = []string{}
	}
	return ep, err
}

const episodeColumns = "id,owner,work_id,thread_id,project_label,title,goal_summary,outcome_status,validation_status,touched_artifacts,open_issues,source_revision,updated_at,archived_at"

func (s *Server) memoryEpisodes(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	if !s.cfg.RestoreQuarantine {
		_ = s.Store.syncTerminalTaskEpisodes(r.Context(), owner)
	}
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	project := strings.TrimSpace(r.URL.Query().Get("project"))
	includeArchived := r.URL.Query().Get("include_archived") == "1"
	limit := 10
	if raw := r.URL.Query().Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 20 {
			memoryError(w, ErrCredentials)
			return
		}
		limit = n
	}
	if len(q) > 256 || len(project) > 100 {
		memoryError(w, ErrCredentials)
		return
	}
	items := []WorkEpisode{}
	degraded := false
	archivePredicate := "archived_at=0"
	if includeArchived {
		archivePredicate = "1=1"
	}
	projectPredicate := "(?='' OR lower(project_label)=lower(?))"
	var rows *sql.Rows
	var err error
	if q == "" {
		rows, err = s.Store.DB.Query("SELECT "+episodeColumns+" FROM deermate_work_episodes WHERE owner=? AND "+archivePredicate+" AND "+projectPredicate+" ORDER BY updated_at DESC,id DESC LIMIT ?", owner, project, project, limit)
	} else {
		table := episodeFTSTable(owner)
		var exists int
		if e := s.Store.DB.QueryRow("SELECT count(*) FROM sqlite_master WHERE type='table' AND name=?", table).Scan(&exists); e != nil {
			storeError(w, e)
			return
		}
		if exists == 0 {
			respond(w, 200, map[string]any{"items": items, "fts_degraded": false})
			return
		}
		if len([]rune(q)) >= 3 {
			ftsQuery := `"` + strings.ReplaceAll(q, `"`, `""`) + `"`
			rows, err = s.Store.DB.Query("SELECT e.id,e.owner,e.work_id,e.thread_id,e.project_label,e.title,e.goal_summary,e.outcome_status,e.validation_status,e.touched_artifacts,e.open_issues,e.source_revision,e.updated_at,e.archived_at FROM "+table+" f JOIN deermate_work_episodes e ON e.id=f.id AND e.owner=? WHERE "+table+" MATCH ? AND e."+archivePredicate+" AND "+projectPredicate+" ORDER BY f.rowid DESC LIMIT ?", owner, ftsQuery, project, project, limit)
			if err != nil {
				degraded = true
				err = nil
			}
		} else {
			rows, err = s.Store.DB.Query("SELECT "+episodeColumns+" FROM (SELECT "+episodeColumns+" FROM deermate_work_episodes WHERE owner=? AND "+archivePredicate+" AND "+projectPredicate+" ORDER BY updated_at DESC LIMIT 100) WHERE instr(lower(title),lower(?))>0 OR instr(lower(goal_summary),lower(?))>0 OR instr(lower(project_label),lower(?))>0 LIMIT ?", owner, project, project, q, q, q, limit)
		}
	}
	if err != nil {
		storeError(w, err)
		return
	}
	if rows != nil {
		defer rows.Close()
		for rows.Next() {
			ep, e := scanEpisode(rows)
			if e == nil {
				items = append(items, ep)
			}
		}
	}
	respond(w, 200, map[string]any{"items": items, "fts_degraded": degraded})
}

func (s *Server) memoryEpisodeArchive(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	var body struct {
		OperationID string `json:"operation_id"`
		Restore     bool   `json:"restore"`
	}
	if !decode(w, r, &body) {
		return
	}
	if !resourceID.MatchString(body.OperationID) {
		memoryError(w, ErrCredentials)
		return
	}
	owner, id := sessionOf(r).User.ID, r.PathValue("id")
	tx, err := s.Store.DB.BeginTx(r.Context(), nil)
	if err != nil {
		storeError(w, err)
		return
	}
	defer tx.Rollback()
	ep, err := scanEpisode(tx.QueryRow("SELECT "+episodeColumns+" FROM deermate_work_episodes WHERE owner=? AND id=?", owner, id))
	if err != nil {
		storeError(w, err)
		return
	}
	archivedAt := time.Now().Unix()
	if body.Restore {
		archivedAt = 0
	}
	ep.ArchivedAt = archivedAt
	if _, err = tx.Exec("UPDATE deermate_work_episodes SET archived_at=?,updated_at=? WHERE owner=? AND id=?", archivedAt, time.Now().Unix(), owner, id); err != nil {
		storeError(w, err)
		return
	}
	if err = episodeIndexTx(tx, ep); err != nil {
		storeError(w, err)
		return
	}
	if err = tx.Commit(); err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, ep)
}

// SweepStaleMemories deterministically marks expired and stale memory refs without any model call.
func (s *Store) SweepStaleMemories(ctx context.Context, owner string, now int64) error {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "UPDATE deermate_memory_refs SET owner=owner WHERE 0"); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `
UPDATE deermate_memory_refs SET
 status='archived',
 lifecycle_state='archived',
 invalid_at=CASE WHEN invalid_at=0 THEN ? ELSE invalid_at END,
 stale_reason=CASE WHEN stale_reason='' THEN 'ttl_expired' ELSE stale_reason END,
 updated_at=?
WHERE owner=? AND status='active' AND expires_at>0 AND expires_at<=?`, now, now, owner, now); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `
UPDATE deermate_memory_refs SET
 lifecycle_state='stale_candidate',
 stale_reason='work_closed'
WHERE owner=? AND status='active' AND lifecycle_state='active' AND scope LIKE 'topic:%'
AND (
 EXISTS (SELECT 1 FROM deermate_memory_stage_ends e WHERE e.owner=deermate_memory_refs.owner AND e.thread_id=substr(deermate_memory_refs.scope,7))
 OR EXISTS (SELECT 1 FROM deermate_work_records w WHERE w.owner=deermate_memory_refs.owner AND w.kind='work' AND (w.state='closed' OR json_extract(w.data,'$.stage')='cancelled') AND json_extract(w.data,'$.thread_id')=substr(deermate_memory_refs.scope,7))
)`, owner); err != nil {
		return err
	}
	cutoff := now - 14*86400
	if _, err = tx.ExecContext(ctx, `
UPDATE deermate_memory_refs SET
 lifecycle_state='stale_candidate',
 stale_reason='unused_ephemeral'
WHERE owner=? AND status='active' AND lifecycle_state='active'
AND (scope LIKE 'topic:%' OR expires_at>0)
AND updated_at<=? AND recall_count=0
AND NOT EXISTS (SELECT 1 FROM deermate_memory_usage u WHERE u.owner=deermate_memory_refs.owner AND u.fact_id=deermate_memory_refs.id AND u.last_used>?)`, owner, cutoff, cutoff); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Server) readFactBodies(ctx context.Context, r *http.Request, ids []string) (map[string]string, error) {
	bodies := map[string]string{}
	if len(ids) == 0 {
		return bodies, nil
	}
	payload, _ := json.Marshal(map[string]any{"ids": ids, "query": "", "include_archived": true})
	cctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	raw, err := s.engine.query(cctx, r, "POST", "/api/plugins/deermate.memory/actions/read", payload)
	if err != nil {
		return bodies, err
	}
	var parsed struct {
		Items []struct {
			ID      string `json:"id"`
			Content string `json:"content"`
		} `json:"items"`
	}
	if json.Unmarshal(raw, &parsed) != nil {
		return bodies, errors.New("unexpected memory read payload")
	}
	for _, item := range parsed.Items {
		bodies[item.ID] = item.Content
	}
	return bodies, nil
}

func (s *Server) memoryStale(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	if !s.cfg.RestoreQuarantine {
		_ = s.Store.SweepStaleMemories(r.Context(), owner, time.Now().Unix())
	}
	rows, err := s.Store.DB.Query("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE owner=? AND ((status='active' AND lifecycle_state='stale_candidate') OR status='archived') AND NOT EXISTS (SELECT 1 FROM deermate_memory_barriers b WHERE b.owner=deermate_memory_refs.owner AND b.fact_id=deermate_memory_refs.id) ORDER BY updated_at DESC,id DESC LIMIT 200", owner)
	if err != nil {
		storeError(w, err)
		return
	}
	refs := []MemoryReference{}
	ids := []string{}
	for rows.Next() {
		ref, e := scanMemoryRef(rows)
		if e == nil {
			refs = append(refs, ref)
			ids = append(ids, ref.ID)
		}
	}
	rows.Close()
	bodies, _ := s.readFactBodies(r.Context(), r, ids)
	stale := []StaleMemoryItem{}
	archived := []StaleMemoryItem{}
	for _, ref := range refs {
		item := StaleMemoryItem{
			ID:                 ref.ID,
			Category:           ref.Category,
			Scope:              ref.Scope,
			Status:             ref.Status,
			Revision:           ref.Revision,
			UpdatedAt:          ref.Updated,
			ExpiresAt:          ref.Expires,
			LifecycleState:     ref.LifecycleState,
			ValidAt:            ref.ValidAt,
			InvalidAt:          ref.InvalidAt,
			SupersededBy:       ref.SupersededBy,
			StaleReason:        ref.StaleReason,
			LastRecalledAt:     ref.LastRecalledAt,
			RecallCount:        ref.RecallCount,
			ConsolidationRunID: ref.ConsolidationRunID,
			Content:            bodies[ref.ID],
		}
		if ref.Status == "archived" {
			archived = append(archived, item)
		} else {
			stale = append(stale, item)
		}
	}
	respond(w, 200, map[string]any{"stale_candidates": stale, "archived": archived})
}

func (s *Server) archiveFactLifecycle(ctx context.Context, owner, factID, reason string) error {
	now := time.Now().Unix()
	tx, err := s.Store.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var barrier int
	if err = tx.QueryRow("SELECT count(*) FROM deermate_memory_barriers WHERE owner=? AND fact_id=?", owner, factID).Scan(&barrier); err != nil {
		return err
	}
	if barrier > 0 {
		return ErrConflict
	}
	ref, err := scanMemoryRef(tx.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE owner=? AND id=?", owner, factID))
	if err != nil {
		return err
	}
	if ref.Status == "deleted" || ref.Status == "suppressed" || ref.LifecycleState == "forgotten" {
		return ErrConflict
	}
	finalReason := ref.StaleReason
	if finalReason == "" {
		finalReason = reason
	}
	if _, err = tx.Exec("UPDATE deermate_memory_refs SET status='archived',lifecycle_state='archived',invalid_at=CASE WHEN invalid_at=0 THEN ? ELSE invalid_at END,stale_reason=?,updated_at=? WHERE owner=? AND id=?", now, finalReason, now, owner, factID); err != nil {
		return err
	}
	if _, err = tx.Exec("UPDATE deermate_personal_profiles SET deletion_revision=deletion_revision+1 WHERE owner=?", owner); err != nil {
		return err
	}
	return tx.Commit()
}

func (s *Server) memoryFactArchive(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	var body struct {
		OperationID string `json:"operation_id"`
	}
	if !decode(w, r, &body) {
		return
	}
	if !resourceID.MatchString(body.OperationID) {
		memoryError(w, ErrCredentials)
		return
	}
	owner, id := sessionOf(r).User.ID, r.PathValue("id")
	if err := s.archiveFactLifecycle(r.Context(), owner, id, "manual_archive"); err != nil {
		memoryError(w, err)
		return
	}
	ref, err := scanMemoryRef(s.Store.DB.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE owner=? AND id=?", owner, id))
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, ref)
}

func (s *Server) memoryArchiveAllStale(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	var body struct {
		OperationID string `json:"operation_id"`
	}
	if !decode(w, r, &body) {
		return
	}
	if !resourceID.MatchString(body.OperationID) {
		memoryError(w, ErrCredentials)
		return
	}
	owner := sessionOf(r).User.ID
	now := time.Now().Unix()
	tx, err := s.Store.DB.BeginTx(r.Context(), nil)
	if err != nil {
		storeError(w, err)
		return
	}
	defer tx.Rollback()
	res, err := tx.Exec(`
UPDATE deermate_memory_refs SET
 status='archived',
 lifecycle_state='archived',
 invalid_at=CASE WHEN invalid_at=0 THEN ? ELSE invalid_at END,
 stale_reason=CASE WHEN stale_reason='' THEN 'manual_archive' ELSE stale_reason END,
 updated_at=?
WHERE owner=? AND status='active' AND lifecycle_state='stale_candidate'
AND NOT EXISTS (SELECT 1 FROM deermate_memory_barriers b WHERE b.owner=deermate_memory_refs.owner AND b.fact_id=deermate_memory_refs.id)`, now, now, owner)
	if err != nil {
		storeError(w, err)
		return
	}
	n, _ := res.RowsAffected()
	if n > 0 {
		if _, err = tx.Exec("UPDATE deermate_personal_profiles SET deletion_revision=deletion_revision+1 WHERE owner=?", owner); err != nil {
			storeError(w, err)
			return
		}
	}
	if err = tx.Commit(); err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"archived_count": n})
}

func (s *Server) memoryFactKeep(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	var body struct {
		OperationID string `json:"operation_id"`
	}
	if !decode(w, r, &body) {
		return
	}
	if !resourceID.MatchString(body.OperationID) {
		memoryError(w, ErrCredentials)
		return
	}
	owner, id := sessionOf(r).User.ID, r.PathValue("id")
	now := time.Now().Unix()
	tx, err := s.Store.DB.BeginTx(r.Context(), nil)
	if err != nil {
		storeError(w, err)
		return
	}
	defer tx.Rollback()
	var barrier int
	if err = tx.QueryRow("SELECT count(*) FROM deermate_memory_barriers WHERE owner=? AND fact_id=?", owner, id).Scan(&barrier); err != nil {
		storeError(w, err)
		return
	}
	if barrier > 0 {
		memoryError(w, ErrConflict)
		return
	}
	ref, err := scanMemoryRef(tx.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE owner=? AND id=?", owner, id))
	if err != nil {
		storeError(w, err)
		return
	}
	if ref.Status == "deleted" || ref.Status == "suppressed" || ref.LifecycleState == "forgotten" {
		memoryError(w, ErrConflict)
		return
	}
	if _, err = tx.Exec("UPDATE deermate_memory_refs SET status='active',lifecycle_state='active',invalid_at=0,superseded_by='',stale_reason='',expires_at=CASE WHEN expires_at>0 AND expires_at<=? THEN ? ELSE expires_at END,updated_at=? WHERE owner=? AND id=?", now, now+30*86400, now, owner, id); err != nil {
		storeError(w, err)
		return
	}
	if err = tx.Commit(); err != nil {
		storeError(w, err)
		return
	}
	ref, _ = scanMemoryRef(s.Store.DB.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE owner=? AND id=?", owner, id))
	respond(w, 200, ref)
}

func (s *Server) memoryFactRestore(w http.ResponseWriter, r *http.Request) {
	s.memoryFactKeep(w, r)
}

func scanConsolidationRun(row scanner) (ConsolidationRun, []string, string, error) {
	var run ConsolidationRun
	var candRaw, receiptRaw, rawResult string
	err := row.Scan(&run.ID, &run.Owner, &run.TriggerKind, &run.Status, &run.ProviderState, &run.PolicyRevision, &run.DeletionRevision, &run.ModelFrozen, &run.InputCount, &candRaw, &rawResult, &receiptRaw, &run.FailureCode, &run.CreatedAt, &run.CompletedAt)
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	var candidateIDs []string
	_ = json.Unmarshal([]byte(candRaw), &candidateIDs)
	_ = json.Unmarshal([]byte(receiptRaw), &run.Receipt)
	run.Actions = []ConsolidationActionRecord{}
	return run, candidateIDs, rawResult, err
}

const consolidationColumns = "id,owner,trigger_kind,status,provider_state,policy_revision,deletion_revision,model_frozen,input_count,candidate_ids,raw_result,receipt_json,failure_code,created_at,completed_at"

func (s *Store) loadConsolidationActions(owner, runID string) ([]ConsolidationActionRecord, error) {
	rows, err := s.DB.Query("SELECT id,run_id,action_kind,source_fact_ids,target_fact_id,reason,undone_at FROM deermate_memory_consolidation_actions WHERE owner=? AND run_id=? ORDER BY id", owner, runID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ConsolidationActionRecord{}
	for rows.Next() {
		var a ConsolidationActionRecord
		var srcRaw string
		if rows.Scan(&a.ID, &a.RunID, &a.ActionKind, &srcRaw, &a.TargetFactID, &a.Reason, &a.UndoneAt) == nil {
			a.SourceFactIDs = []string{}
			_ = json.Unmarshal([]byte(srcRaw), &a.SourceFactIDs)
			out = append(out, a)
		}
	}
	return out, rows.Err()
}

func (s *Server) hydrateConsolidationRuns(ctx context.Context, r *http.Request, owner string, runs []ConsolidationRun) {
	seen := map[string]bool{}
	ids := []string{}
	add := func(id string) {
		if id == "" || seen[id] || len(ids) >= 100 {
			return
		}
		var blocked int
		if s.Store.DB.QueryRowContext(ctx, "SELECT count(*) FROM deermate_memory_barriers WHERE owner=? AND fact_id=?", owner, id).Scan(&blocked) != nil || blocked > 0 {
			return
		}
		seen[id] = true
		ids = append(ids, id)
	}
	for _, run := range runs {
		for _, a := range run.Actions {
			add(a.TargetFactID)
			for _, sid := range a.SourceFactIDs {
				add(sid)
			}
		}
	}
	if len(ids) == 0 {
		return
	}
	bodies, err := s.readFactBodies(ctx, r, ids)
	if err != nil {
		return
	}
	for ri := range runs {
		for ai := range runs[ri].Actions {
			a := &runs[ri].Actions[ai]
			if a.TargetFactID != "" {
				if body := strings.TrimSpace(bodies[a.TargetFactID]); body != "" {
					a.TargetContent = truncateUTF8(body, 200)
				}
			}
			previews := make([]string, 0, len(a.SourceFactIDs))
			for _, sid := range a.SourceFactIDs {
				if body := strings.TrimSpace(bodies[sid]); body != "" {
					previews = append(previews, truncateUTF8(body, 160))
				}
			}
			if len(previews) > 0 {
				a.SourcePreviews = previews
			}
		}
	}
}

func (s *Server) memoryConsolidationsList(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	limit := 10
	if raw := r.URL.Query().Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 20 {
			memoryError(w, ErrCredentials)
			return
		}
		limit = n
	}
	rows, err := s.Store.DB.Query("SELECT "+consolidationColumns+" FROM deermate_memory_consolidations WHERE owner=? ORDER BY created_at DESC,id DESC LIMIT ?", owner, limit)
	if err != nil {
		storeError(w, err)
		return
	}
	runs := []ConsolidationRun{}
	for rows.Next() {
		run, _, _, e := scanConsolidationRun(rows)
		if e == nil {
			runs = append(runs, run)
		}
	}
	rows.Close()
	for i := range runs {
		actions, e := s.Store.loadConsolidationActions(owner, runs[i].ID)
		if e == nil {
			runs[i].Actions = actions
		}
	}
	s.hydrateConsolidationRuns(r.Context(), r, owner, runs)
	day := time.Now().UTC().Format("2006-01-02")
	var used int
	_ = s.Store.DB.QueryRow("SELECT coalesce(used,0) FROM deermate_memory_consolidation_budget WHERE owner=? AND window_key=?", owner, "manual:"+day).Scan(&used)
	const manualLimit = 2
	remaining := manualLimit - used
	if remaining < 0 {
		remaining = 0
	}
	_, modelErr := s.defaultWorkModel(r)
	respond(w, 200, map[string]any{
		"items":            runs,
		"manual_limit":     manualLimit,
		"manual_used":      used,
		"manual_remaining": remaining,
		"model_configured": modelErr == nil,
	})
}

func (s *Server) gatherConsolidationCandidates(ctx context.Context, r *http.Request, owner string) ([]consolidationCandidateFact, int, error) {
	rows, err := s.Store.DB.Query("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE owner=? AND status='active' AND NOT EXISTS (SELECT 1 FROM deermate_memory_barriers b WHERE b.owner=deermate_memory_refs.owner AND b.fact_id=deermate_memory_refs.id) ORDER BY CASE WHEN lifecycle_state='stale_candidate' THEN 0 ELSE 1 END, updated_at DESC, id DESC LIMIT 60", owner)
	if err != nil {
		return nil, 0, err
	}
	refs := []MemoryReference{}
	for rows.Next() {
		ref, e := scanMemoryRef(rows)
		if e == nil {
			refs = append(refs, ref)
		}
	}
	rows.Close()
	if len(refs) == 0 {
		return nil, 0, nil
	}
	fetchRefs := refs
	if len(fetchRefs) > 25 {
		fetchRefs = fetchRefs[:25]
	}
	ids := make([]string, len(fetchRefs))
	for i, ref := range fetchRefs {
		ids[i] = ref.ID
	}
	bodies, err := s.readFactBodies(ctx, r, ids)
	if err != nil {
		return nil, len(refs), err
	}
	selected := []consolidationCandidateFact{}
	usedBytes := 0
	for _, ref := range fetchRefs {
		content := strings.TrimSpace(bodies[ref.ID])
		if content == "" {
			continue
		}
		itemBytes := len(content) + 120
		if len(selected) > 0 && usedBytes+itemBytes > 6000 {
			break
		}
		usedBytes += itemBytes
		selected = append(selected, consolidationCandidateFact{Ref: ref, Content: content})
	}
	remaining := len(refs) - len(selected)
	if remaining < 0 {
		remaining = 0
	}
	return selected, remaining, nil
}

func (s *Server) memoryConsolidationStart(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	var body struct {
		OperationID string `json:"operation_id"`
	}
	if !decode(w, r, &body) {
		return
	}
	if !resourceID.MatchString(body.OperationID) {
		memoryError(w, ErrCredentials)
		return
	}
	owner := sessionOf(r).User.ID
	runID := "cons_" + digest(owner+"\x00manual\x00"+body.OperationID)[:32]
	if existing, _, _, err := scanConsolidationRun(s.Store.DB.QueryRow("SELECT "+consolidationColumns+" FROM deermate_memory_consolidations WHERE owner=? AND id=?", owner, runID)); err == nil {
		if existing.Status == "queued" || existing.Status == "running" {
			s.deliverConsolidation(r.Context(), r, existing.ID)
			existing, _, _, _ = scanConsolidationRun(s.Store.DB.QueryRow("SELECT "+consolidationColumns+" FROM deermate_memory_consolidations WHERE owner=? AND id=?", owner, runID))
		}
		existing.Actions, _ = s.Store.loadConsolidationActions(owner, runID)
		runs := []ConsolidationRun{existing}
		s.hydrateConsolidationRuns(r.Context(), r, owner, runs)
		respond(w, http.StatusAccepted, runs[0])
		return
	}
	_ = s.Store.SweepStaleMemories(r.Context(), owner, time.Now().Unix())
	model, err := s.defaultWorkModel(r)
	if err != nil {
		fail(w, 422, "bounded_model_required", "Configure a supported conversation model in model settings")
		return
	}
	candidates, remainingCount, err := s.gatherConsolidationCandidates(r.Context(), r, owner)
	if err != nil {
		fail(w, 503, "memory_unavailable", "Memory storage is unavailable; saved references are preserved")
		return
	}
	hasStale := false
	candIDs := make([]string, len(candidates))
	for i, c := range candidates {
		candIDs[i] = c.Ref.ID
		if c.Ref.LifecycleState == "stale_candidate" {
			hasStale = true
		}
	}
	if len(candidates) < 2 && !hasStale {
		now := time.Now().Unix()
		p, err := s.Store.PersonalProfile(owner)
		if err != nil {
			storeError(w, err)
			return
		}
		receipt := ConsolidationReceipt{Checked: len(candidates), Remaining: remainingCount, ShortCircuited: true}
		receiptRaw, _ := json.Marshal(receipt)
		_, err = s.Store.DB.Exec(`INSERT OR IGNORE INTO deermate_memory_consolidations(id,owner,trigger_kind,status,provider_state,policy_revision,deletion_revision,model_frozen,input_count,candidate_ids,receipt_json,request_hash,created_at,completed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			runID, owner, "manual", "completed", "completed", p.PolicyRevision, p.DeletionRevision, model, len(candidates), "[]", string(receiptRaw), body.OperationID, now, now)
		if err != nil {
			storeError(w, err)
			return
		}
		run, _, _, _ := scanConsolidationRun(s.Store.DB.QueryRow("SELECT "+consolidationColumns+" FROM deermate_memory_consolidations WHERE owner=? AND id=?", owner, runID))
		respond(w, http.StatusAccepted, run)
		return
	}
	dayKey := "manual:" + time.Now().UTC().Format("2006-01-02")
	tx, err := s.Store.DB.BeginTx(r.Context(), nil)
	if err != nil {
		storeError(w, err)
		return
	}
	defer tx.Rollback()
	var used int
	_ = tx.QueryRow("SELECT coalesce(used,0) FROM deermate_memory_consolidation_budget WHERE owner=? AND window_key=?", owner, dayKey).Scan(&used)
	if used >= 2 {
		fail(w, 409, "consolidation_budget_exhausted", "Daily manual memory consolidation limit (2) reached")
		return
	}
	p, err := readProfile(tx, owner)
	if err != nil {
		storeError(w, err)
		return
	}
	if _, err = tx.Exec("INSERT INTO deermate_memory_consolidation_budget(owner,window_key,used) VALUES(?,?,1) ON CONFLICT(owner,window_key) DO UPDATE SET used=used+1", owner, dayKey); err != nil {
		storeError(w, err)
		return
	}
	candJSON, _ := json.Marshal(candIDs)
	receipt := ConsolidationReceipt{Checked: len(candidates), Remaining: remainingCount}
	receiptRaw, _ := json.Marshal(receipt)
	now := time.Now().Unix()
	if _, err = tx.Exec(`INSERT INTO deermate_memory_consolidations(id,owner,trigger_kind,status,provider_state,policy_revision,deletion_revision,model_frozen,input_count,candidate_ids,receipt_json,request_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		runID, owner, "manual", "queued", "reserved", p.PolicyRevision, p.DeletionRevision, model, len(candidates), string(candJSON), string(receiptRaw), body.OperationID, now); err != nil {
		storeError(w, err)
		return
	}
	if err = tx.Commit(); err != nil {
		storeError(w, err)
		return
	}
	s.deliverConsolidation(r.Context(), r, runID)
	run, _, _, err := scanConsolidationRun(s.Store.DB.QueryRow("SELECT "+consolidationColumns+" FROM deermate_memory_consolidations WHERE owner=? AND id=?", owner, runID))
	if err != nil {
		storeError(w, err)
		return
	}
	run.Actions, _ = s.Store.loadConsolidationActions(owner, runID)
	runs := []ConsolidationRun{run}
	s.hydrateConsolidationRuns(r.Context(), r, owner, runs)
	respond(w, http.StatusAccepted, runs[0])
}

func (s *Server) deliverConsolidation(ctx context.Context, r *http.Request, runID string) {
	if s.cfg.RestoreQuarantine {
		return
	}
	select {
	case s.consolidationDelivery <- struct{}{}:
		defer func() { <-s.consolidationDelivery }()
	default:
		return
	}
	tx, err := s.Store.DB.BeginTx(ctx, nil)
	if err != nil {
		return
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "UPDATE deermate_memory_consolidations SET status=status WHERE 0"); err != nil {
		return
	}
	run, candidateIDs, rawResult, err := scanConsolidationRun(tx.QueryRow("SELECT "+consolidationColumns+" FROM deermate_memory_consolidations WHERE id=?", runID))
	if err != nil {
		return
	}
	if run.Status == "completed" || run.Status == "partial" || run.Status == "cancelled" || run.Status == "failed" {
		return
	}
	if run.ProviderState == "completed" {
		_ = tx.Rollback()
		s.settleConsolidation(ctx, r, run.Owner, run.ID, candidateIDs, rawResult)
		return
	}
	if run.Status == "uncertain" || run.ProviderState == "calling" {
		return
	}
	now := time.Now().Unix()
	res, err := tx.Exec("UPDATE deermate_memory_consolidations SET status='running',lease_until=? WHERE id=? AND status='queued' AND provider_state='reserved'", now+90, run.ID)
	if err != nil {
		return
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return
	}
	if err = tx.Commit(); err != nil {
		return
	}
	payload, _ := json.Marshal(map[string]string{"run_id": run.ID})
	callCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	ack, callErr := s.engine.query(callCtx, r, "POST", "/api/plugins/deermate.memory/actions/consolidate", payload)
	var ackState struct {
		Known bool   `json:"known"`
		State string `json:"state"`
	}
	_ = json.Unmarshal(ack, &ackState)
	latest, candIDs, latestRaw, err := scanConsolidationRun(s.Store.DB.QueryRow("SELECT "+consolidationColumns+" FROM deermate_memory_consolidations WHERE id=?", run.ID))
	if err != nil {
		return
	}
	if latest.ProviderState == "completed" {
		s.settleConsolidation(ctx, r, latest.Owner, latest.ID, candIDs, latestRaw)
		return
	}
	if latest.ProviderState == "failed" || latest.Status == "failed" {
		_, _ = s.Store.DB.ExecContext(context.Background(), "UPDATE deermate_memory_consolidations SET status='failed',raw_result='' WHERE id=?", run.ID)
		return
	}
	if callErr != nil || (!ackState.Known && ackState.State != "scheduled" && ackState.State != "calling") {
		_, _ = s.Store.DB.ExecContext(context.Background(), "UPDATE deermate_memory_consolidations SET status='uncertain',raw_result='' WHERE id=? AND status IN ('queued','running')", run.ID)
	}
}

func (s *Server) settleConsolidation(ctx context.Context, r *http.Request, owner, runID string, candidateIDs []string, rawResult string) {
	p, err := s.Store.PersonalProfile(owner)
	if err != nil {
		return
	}
	run, _, _, err := scanConsolidationRun(s.Store.DB.QueryRow("SELECT "+consolidationColumns+" FROM deermate_memory_consolidations WHERE id=? AND owner=?", runID, owner))
	if err != nil {
		return
	}
	if p.PolicyRevision != run.PolicyRevision {
		_, _ = s.Store.DB.ExecContext(ctx, "UPDATE deermate_memory_consolidations SET status='cancelled',raw_result='' WHERE id=?", runID)
		return
	}
	var decoded struct {
		Actions []consolidationModelAction `json:"actions"`
	}
	if len(rawResult) > 24000 || json.Unmarshal([]byte(rawResult), &decoded) != nil {
		_, _ = s.Store.DB.ExecContext(ctx, "UPDATE deermate_memory_consolidations SET status='failed',failure_code='invalid_output',raw_result='' WHERE id=?", runID)
		return
	}
	allowed := map[string]bool{}
	for _, id := range candidateIDs {
		allowed[id] = true
	}
	bodies, bodyErr := s.readFactBodies(ctx, r, candidateIDs)
	if bodyErr != nil {
		_, _ = s.Store.DB.ExecContext(ctx, "UPDATE deermate_memory_consolidations SET status='uncertain' WHERE id=?", runID)
		return
	}
	receipt := run.Receipt
	receipt.Merged, receipt.Superseded, receipt.Archived, receipt.LessonsAdded = 0, 0, 0, 0
	partial := false
	now := time.Now().Unix()

	for idx, act := range decoded.Actions {
		if idx >= 10 {
			partial = true
			break
		}
		if act.ActionKind != "merge" && act.ActionKind != "supersede" && act.ActionKind != "archive_expired" && act.ActionKind != "extract_lesson" {
			partial = true
			continue
		}
		if len(act.SourceFactIDs) == 0 || len(act.Reason) == 0 {
			partial = true
			continue
		}
		validSources := true
		sourceTexts := []string{}
		priorStates := []consolidationPriorState{}
		for _, sid := range act.SourceFactIDs {
			if !allowed[sid] {
				validSources = false
				break
			}
			var barrier int
			if s.Store.DB.QueryRow("SELECT count(*) FROM deermate_memory_barriers WHERE owner=? AND fact_id=?", owner, sid).Scan(&barrier) != nil || barrier > 0 {
				validSources = false
				break
			}
			ref, e := scanMemoryRef(s.Store.DB.QueryRow("SELECT "+memoryRefColumns+" FROM deermate_memory_refs WHERE owner=? AND id=?", owner, sid))
			if e != nil || ref.Status != "active" {
				validSources = false
				break
			}
			body := bodies[sid]
			if body == "" {
				validSources = false
				break
			}
			sourceTexts = append(sourceTexts, body)
			priorStates = append(priorStates, consolidationPriorState{
				FactID:         ref.ID,
				Status:         ref.Status,
				LifecycleState: ref.LifecycleState,
				InvalidAt:      ref.InvalidAt,
				SupersededBy:   ref.SupersededBy,
				StaleReason:    ref.StaleReason,
			})
		}
		if !validSources {
			partial = true
			continue
		}
		joinedSourceText := strings.Join(sourceTexts, "\n")
		needsEvidence := act.ActionKind == "merge" || act.ActionKind == "extract_lesson"
		if needsEvidence {
			if len([]rune(strings.TrimSpace(act.Evidence))) < 2 || !strings.Contains(joinedSourceText, act.Evidence) || !validMemoryText(act.Content) {
				partial = true
				continue
			}
		}
		targetFactID := ""
		if act.ActionKind == "merge" || act.ActionKind == "extract_lesson" {
			cat := act.Category
			if act.ActionKind == "extract_lesson" {
				cat = "lesson"
			} else if cat == "" {
				cat = "preference"
			}
			if cat != "preference" && cat != "goal" && cat != "context" && cat != "lesson" {
				partial = true
				continue
			}
			scope := act.Scope
			if scope == "" || scope == "topic" {
				scope = "personal"
			}
			if scope == "project" && !memoryProjectLabel.MatchString(strings.TrimSpace(act.Project)) {
				partial = true
				continue
			}
			opID := fmt.Sprintf("cons-%s-%d", runID[:16], idx)
			op, e := s.Store.AdmitMemory(ctx, owner, "create", "", memoryMutation{
				OperationID: opID,
				Content:     strings.TrimSpace(act.Content),
				Category:    cat,
				Scope:       scope,
				Project:     strings.TrimSpace(act.Project),
			})
			if e != nil {
				partial = true
				continue
			}
			targetFactID = op.FactID
			s.deliverMemory(ctx, r, op)
			_, _ = s.Store.DB.ExecContext(ctx, "UPDATE deermate_memory_refs SET consolidation_run_id=? WHERE owner=? AND id=?", runID, owner, targetFactID)
		}
		// Archive sources for merge / supersede / archive_expired (extract_lesson keeps sources unless merged separately)
		if act.ActionKind == "merge" || act.ActionKind == "supersede" || act.ActionKind == "archive_expired" {
			staleReason := "merged"
			switch act.ActionKind {
			case "supersede":
				staleReason = "superseded"
				if len(act.SourceFactIDs) > 1 && targetFactID == "" {
					targetFactID = act.SourceFactIDs[len(act.SourceFactIDs)-1]
				}
			case "archive_expired":
				staleReason = "ttl_expired"
			}
			for _, sid := range act.SourceFactIDs {
				if sid == targetFactID && act.ActionKind == "supersede" {
					continue
				}
				_, _ = s.Store.DB.ExecContext(ctx, "UPDATE deermate_memory_refs SET status='archived',lifecycle_state='archived',invalid_at=?,superseded_by=?,stale_reason=?,consolidation_run_id=?,updated_at=? WHERE owner=? AND id=? AND status='active'",
					now, targetFactID, staleReason, runID, now, owner, sid)
			}
		}
		switch act.ActionKind {
		case "merge":
			receipt.Merged++
		case "supersede":
			receipt.Superseded++
		case "archive_expired":
			receipt.Archived++
		case "extract_lesson":
			receipt.LessonsAdded++
		}
		actionID := fmt.Sprintf("ca_%s_%02d", runID[5:21], idx)
		srcJSON, _ := json.Marshal(act.SourceFactIDs)
		priorJSON, _ := json.Marshal(priorStates)
		_, _ = s.Store.DB.ExecContext(ctx, `INSERT OR IGNORE INTO deermate_memory_consolidation_actions(id,run_id,owner,action_kind,source_fact_ids,target_fact_id,prior_states_json,reason,undone_at) VALUES(?,?,?,?,?,?,?,?,0)`,
			actionID, runID, owner, act.ActionKind, string(srcJSON), targetFactID, string(priorJSON), truncateUTF8(sanitizeEpisodeText(act.Reason, 240), 240))
	}

	finalStatus := "completed"
	if partial {
		finalStatus = "partial"
	}
	receiptRaw, _ := json.Marshal(receipt)
	_, _ = s.Store.DB.ExecContext(ctx, "UPDATE deermate_memory_consolidations SET status=?,raw_result='',receipt_json=?,completed_at=? WHERE owner=? AND id=?",
		finalStatus, string(receiptRaw), now, owner, runID)
}

func (s *Server) memoryConsolidationUndo(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	var body struct {
		OperationID string `json:"operation_id"`
		ActionID    string `json:"action_id,omitempty"`
	}
	if !decode(w, r, &body) {
		return
	}
	if !resourceID.MatchString(body.OperationID) {
		memoryError(w, ErrCredentials)
		return
	}
	owner, runID := sessionOf(r).User.ID, r.PathValue("id")
	run, _, _, err := scanConsolidationRun(s.Store.DB.QueryRow("SELECT "+consolidationColumns+" FROM deermate_memory_consolidations WHERE owner=? AND id=?", owner, runID))
	if err != nil {
		storeError(w, err)
		return
	}
	rows, err := s.Store.DB.Query("SELECT id,action_kind,source_fact_ids,target_fact_id,prior_states_json,undone_at FROM deermate_memory_consolidation_actions WHERE owner=? AND run_id=? AND (?='' OR id=?) ORDER BY id", owner, runID, body.ActionID, body.ActionID)
	if err != nil {
		storeError(w, err)
		return
	}
	type actionRow struct {
		id, kind, srcRaw, target, priorRaw string
		undoneAt                           int64
	}
	todo := []actionRow{}
	for rows.Next() {
		var a actionRow
		if rows.Scan(&a.id, &a.kind, &a.srcRaw, &a.target, &a.priorRaw, &a.undoneAt) == nil {
			todo = append(todo, a)
		}
	}
	rows.Close()
	if body.ActionID != "" && len(todo) == 0 {
		storeError(w, ErrNotFound)
		return
	}
	now := time.Now().Unix()
	tx, err := s.Store.DB.BeginTx(r.Context(), nil)
	if err != nil {
		storeError(w, err)
		return
	}
	defer tx.Rollback()
	for _, a := range todo {
		if a.undoneAt != 0 {
			continue
		}
		if a.target != "" && (a.kind == "merge" || a.kind == "extract_lesson") {
			// Archive synthesized target only if it still belongs to this run and wasn't updated by owner.
			_, _ = tx.Exec("UPDATE deermate_memory_refs SET status='archived',lifecycle_state='archived',invalid_at=?,stale_reason='consolidation_undone',updated_at=? WHERE owner=? AND id=? AND consolidation_run_id=? AND status='active' AND revision<=1",
				now, now, owner, a.target, runID)
		}
		var priors []consolidationPriorState
		_ = json.Unmarshal([]byte(a.priorRaw), &priors)
		for _, prior := range priors {
			var barrier int
			if tx.QueryRow("SELECT count(*) FROM deermate_memory_barriers WHERE owner=? AND fact_id=?", owner, prior.FactID).Scan(&barrier) != nil || barrier > 0 {
				continue
			}
			life := prior.LifecycleState
			if life == "" {
				life = "active"
			}
			_, _ = tx.Exec("UPDATE deermate_memory_refs SET status='active',lifecycle_state=?,invalid_at=0,superseded_by='',stale_reason=?,updated_at=? WHERE owner=? AND id=? AND consolidation_run_id=? AND status='archived'",
				life, prior.StaleReason, now, owner, prior.FactID, runID)
		}
		_, _ = tx.Exec("UPDATE deermate_memory_consolidation_actions SET undone_at=? WHERE owner=? AND id=?", now, owner, a.id)
	}
	if err = tx.Commit(); err != nil {
		storeError(w, err)
		return
	}
	run.Actions, _ = s.Store.loadConsolidationActions(owner, runID)
	runs := []ConsolidationRun{run}
	s.hydrateConsolidationRuns(r.Context(), r, owner, runs)
	respond(w, 200, runs[0])
}

func scheduledConsolidationWindowKey(schedule string, now time.Time) string {
	now = now.UTC()
	switch schedule {
	case "daily":
		return "scheduled:daily:" + now.Format("2006-01-02")
	case "weekly":
		y, w := now.ISOWeek()
		return fmt.Sprintf("scheduled:weekly:%04d-W%02d", y, w)
	default:
		return ""
	}
}

func (s *Server) tickScheduledConsolidations(ctx context.Context) {
	now := time.Now()
	rows, err := s.Store.DB.QueryContext(ctx, `
SELECT p.owner,p.consolidation_schedule FROM deermate_personal_profiles p
JOIN users u ON u.id=p.owner
WHERE p.memory_enabled=1 AND p.consolidation_schedule IN ('daily','weekly') AND u.disabled=0 AND u.needs_setup=0
LIMIT 20`)
	if err != nil {
		return
	}
	type target struct{ owner, schedule string }
	targets := []target{}
	for rows.Next() {
		var t target
		if rows.Scan(&t.owner, &t.schedule) == nil {
			targets = append(targets, t)
		}
	}
	rows.Close()
	for _, item := range targets {
		_ = s.Store.SweepStaleMemories(ctx, item.owner, now.Unix())
		windowKey := scheduledConsolidationWindowKey(item.schedule, now)
		if windowKey == "" {
			continue
		}
		var used int
		_ = s.Store.DB.QueryRowContext(ctx, "SELECT count(*) FROM deermate_memory_consolidation_budget WHERE owner=? AND window_key=?", item.owner, windowKey).Scan(&used)
		if used > 0 {
			continue
		}
		var lastRunAt int64
		_ = s.Store.DB.QueryRowContext(ctx, `SELECT coalesce(max(ts),0) FROM (
SELECT coalesce(max(max(created_at, completed_at)),0) AS ts FROM deermate_memory_consolidations WHERE owner=? AND status IN ('queued','running','uncertain','completed','partial')
UNION ALL
SELECT coalesce(max(undone_at),0) AS ts FROM deermate_memory_consolidation_actions WHERE owner=?
)`, item.owner, item.owner).Scan(&lastRunAt)
		var dirty int
		_ = s.Store.DB.QueryRowContext(ctx, "SELECT count(*) FROM deermate_memory_refs WHERE owner=? AND status='active' AND (lifecycle_state='stale_candidate' OR updated_at>?) AND NOT EXISTS (SELECT 1 FROM deermate_memory_barriers b WHERE b.owner=deermate_memory_refs.owner AND b.fact_id=deermate_memory_refs.id)", item.owner, lastRunAt).Scan(&dirty)
		if dirty == 0 {
			continue
		}
		u, err := s.Store.User(item.owner)
		if err != nil || u.Disabled || u.NeedsSetup {
			continue
		}
		r, _ := http.NewRequestWithContext(context.WithValue(ctx, sessionKey{}, Session{User: u}), "POST", s.cfg.Origin+"/api/me/memory/consolidations", nil)
		model, err := s.defaultWorkModel(r)
		if err != nil {
			continue
		}
		candidates, remainingCount, err := s.gatherConsolidationCandidates(ctx, r, item.owner)
		if err != nil || len(candidates) == 0 {
			continue
		}
		candIDs := make([]string, len(candidates))
		for i, c := range candidates {
			candIDs[i] = c.Ref.ID
		}
		sort.Strings(candIDs)
		candJSON, _ := json.Marshal(candIDs)
		receiptRaw, _ := json.Marshal(ConsolidationReceipt{Checked: len(candidates), Remaining: remainingCount})
		runID := "cons_" + digest(item.owner+"\x00"+windowKey)[:32]
		p, err := s.Store.PersonalProfile(item.owner)
		if err != nil {
			continue
		}
		tx, err := s.Store.DB.BeginTx(ctx, nil)
		if err != nil {
			continue
		}
		_, err = tx.Exec("INSERT OR IGNORE INTO deermate_memory_consolidation_budget(owner,window_key,used) VALUES(?,?,1)", item.owner, windowKey)
		if err == nil {
			_, err = tx.Exec(`INSERT OR IGNORE INTO deermate_memory_consolidations(id,owner,trigger_kind,status,provider_state,policy_revision,deletion_revision,model_frozen,input_count,candidate_ids,receipt_json,request_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
				runID, item.owner, "scheduled", "queued", "reserved", p.PolicyRevision, p.DeletionRevision, model, len(candidates), string(candJSON), string(receiptRaw), windowKey, now.Unix())
		}
		if err == nil && tx.Commit() == nil {
			s.deliverConsolidation(ctx, r, runID)
		} else {
			_ = tx.Rollback()
		}
	}
}

func (s *Server) RunMemoryConsolidationQueue(ctx context.Context) {
	if s.cfg.RestoreQuarantine {
		return
	}
	queueTicker := time.NewTicker(3 * time.Second)
	scheduleTicker := time.NewTicker(60 * time.Second)
	defer queueTicker.Stop()
	defer scheduleTicker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-scheduleTicker.C:
			s.tickScheduledConsolidations(ctx)
		case <-queueTicker.C:
			rows, err := s.Store.DB.QueryContext(ctx, `SELECT c.owner,c.id FROM deermate_memory_consolidations c
JOIN users u ON u.id=c.owner AND u.disabled=0 AND u.needs_setup=0
WHERE c.status='queued' OR (c.status IN ('running','uncertain') AND c.provider_state='completed')
ORDER BY c.created_at,c.id LIMIT 1`)
			if err != nil {
				continue
			}
			var owner, id string
			if rows.Next() {
				err = rows.Scan(&owner, &id)
			}
			rows.Close()
			if err != nil || id == "" {
				continue
			}
			u, err := s.Store.User(owner)
			if err != nil || u.Disabled || u.NeedsSetup {
				continue
			}
			r, _ := http.NewRequestWithContext(context.WithValue(ctx, sessionKey{}, Session{User: u}), "POST", s.cfg.Origin+"/api/me/memory/consolidations", nil)
			s.deliverConsolidation(ctx, r, id)
		}
	}
}
