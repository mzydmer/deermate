package controlplane

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"
)

const (
	triggerMaxActivePerOwner   = 30
	triggerMinCronInterval     = 15 * time.Minute
	triggerDailyModelLimit     = 20
	triggerDailyReminderLimit  = 100
	triggerMisfireGraceWindow  = 120 * time.Second
	triggerMaxConsecutiveError = 3
	triggerModelCallTimeout    = 90 * time.Second
)

type Trigger struct {
	ID                string  `json:"id"`
	Owner             string  `json:"-"`
	Title             string  `json:"title"`
	Prompt            string  `json:"prompt"`
	Kind              string  `json:"kind"`          // reminder_only | new_chat_check | resume_thread
	ScheduleType      string  `json:"schedule_type"` // one_off | cron
	FireAt            int64   `json:"fire_at"`
	CronExpr          string  `json:"cron_expr"`
	Timezone          string  `json:"timezone"`
	MinIntervalSec    int64   `json:"min_interval_sec"`
	StartAt           int64   `json:"start_at"`
	EndAt             int64   `json:"end_at"`
	MisfirePolicy     string  `json:"misfire_policy"` // skip | catch_up_once
	SkipIfRunning     bool    `json:"skip_if_running"`
	AutonomyLevel     string  `json:"autonomy_level"` // L0 | L1 | L2
	Origin            string  `json:"origin"`         // user_ui | router_tool
	TargetThreadID    string  `json:"target_thread_id,omitempty"`
	TargetIncarnation string  `json:"-"`
	TargetWorkID      string  `json:"target_work_id,omitempty"`
	State             string  `json:"state"` // active | paused | completed | expired | error | deleted
	PolicyRevision    int64   `json:"policy_revision"`
	NextFireAt        int64   `json:"next_fire_at"`
	LastFiredAt       int64   `json:"last_fired_at"`
	ConsecutiveErrors int     `json:"consecutive_errors"`
	LastErrorCode     string  `json:"last_error_code,omitempty"`
	LastErrorMessage  string  `json:"last_error_message,omitempty"`
	Revision          int64   `json:"revision"`
	CreatedAt         int64   `json:"created_at"`
	UpdatedAt         int64   `json:"updated_at"`
	UpcomingPreview   []int64 `json:"upcoming_preview,omitempty"`
}

type TriggerRun struct {
	ID            string `json:"id"`
	TriggerID     string `json:"trigger_id"`
	Owner         string `json:"-"`
	ScheduledSlot string `json:"scheduled_slot"`
	State         string `json:"state"`
	OperationID   string `json:"operation_id,omitempty"`
	InboxItemID   string `json:"inbox_item_id,omitempty"`
	ThreadID      string `json:"thread_id,omitempty"`
	RuntimeRunID  string `json:"runtime_run_id,omitempty"`
	Summary       string `json:"summary,omitempty"`
	ErrorCode     string `json:"error_code,omitempty"`
	ErrorMessage  string `json:"error_message,omitempty"`
	StartedAt     int64  `json:"started_at"`
	FinishedAt    int64  `json:"finished_at"`
}

func (s *Store) initializeTriggers() error {
	_, err := s.DB.Exec(`
CREATE TABLE IF NOT EXISTS deermate_triggers (
  id                  TEXT PRIMARY KEY,
  owner               TEXT NOT NULL REFERENCES users(id),
  title               TEXT NOT NULL,
  prompt              TEXT NOT NULL DEFAULT '',
  kind                TEXT NOT NULL,
  schedule_type       TEXT NOT NULL,
  fire_at             INTEGER NOT NULL DEFAULT 0,
  cron_expr           TEXT NOT NULL DEFAULT '',
  timezone            TEXT NOT NULL,
  min_interval_sec    INTEGER NOT NULL DEFAULT 900,
  start_at            INTEGER NOT NULL DEFAULT 0,
  end_at              INTEGER NOT NULL DEFAULT 0,
  misfire_policy      TEXT NOT NULL DEFAULT 'skip',
  skip_if_running     INTEGER NOT NULL DEFAULT 1,
  autonomy_level      TEXT NOT NULL DEFAULT 'L1',
  origin              TEXT NOT NULL DEFAULT 'user_ui',
  target_thread_id    TEXT NOT NULL DEFAULT '',
  target_incarnation  TEXT NOT NULL DEFAULT '',
  target_work_id      TEXT NOT NULL DEFAULT '',
  state               TEXT NOT NULL DEFAULT 'active',
  policy_revision     INTEGER NOT NULL DEFAULT 0,
  next_fire_at        INTEGER NOT NULL DEFAULT 0,
  last_fired_at       INTEGER NOT NULL DEFAULT 0,
  consecutive_errors  INTEGER NOT NULL DEFAULT 0,
  last_error_code     TEXT NOT NULL DEFAULT '',
  last_error_message  TEXT NOT NULL DEFAULT '',
  revision            INTEGER NOT NULL DEFAULT 1,
  request_hash        TEXT NOT NULL DEFAULT '',
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deermate_triggers_due
  ON deermate_triggers(state, next_fire_at) WHERE state = 'active' AND next_fire_at > 0;
CREATE INDEX IF NOT EXISTS idx_deermate_triggers_owner
  ON deermate_triggers(owner, state, next_fire_at);
CREATE TABLE IF NOT EXISTS deermate_trigger_runs (
  id               TEXT PRIMARY KEY,
  trigger_id       TEXT NOT NULL REFERENCES deermate_triggers(id),
  owner            TEXT NOT NULL REFERENCES users(id),
  scheduled_slot   TEXT NOT NULL,
  state            TEXT NOT NULL,
  operation_id     TEXT NOT NULL DEFAULT '',
  inbox_item_id    TEXT NOT NULL DEFAULT '',
  thread_id        TEXT NOT NULL DEFAULT '',
  runtime_run_id   TEXT NOT NULL DEFAULT '',
  summary          TEXT NOT NULL DEFAULT '',
  error_code       TEXT NOT NULL DEFAULT '',
  error_message    TEXT NOT NULL DEFAULT '',
  started_at       INTEGER NOT NULL,
  finished_at      INTEGER NOT NULL DEFAULT 0,
  UNIQUE(trigger_id, scheduled_slot)
);
CREATE INDEX IF NOT EXISTS idx_deermate_trigger_runs_lookup
  ON deermate_trigger_runs(owner, trigger_id, started_at DESC);
CREATE TABLE IF NOT EXISTS deermate_trigger_daily_budget (
  owner          TEXT NOT NULL REFERENCES users(id),
  utc_date       TEXT NOT NULL,
  model_runs     INTEGER NOT NULL DEFAULT 0,
  reminder_runs  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(owner, utc_date)
);`)
	return err
}

const triggerColumns = `id,owner,title,prompt,kind,schedule_type,fire_at,cron_expr,timezone,min_interval_sec,start_at,end_at,misfire_policy,skip_if_running,autonomy_level,origin,target_thread_id,target_incarnation,target_work_id,state,policy_revision,next_fire_at,last_fired_at,consecutive_errors,last_error_code,last_error_message,revision,created_at,updated_at`

func scanTrigger(row scanner) (Trigger, error) {
	var t Trigger
	var skip int
	err := row.Scan(
		&t.ID, &t.Owner, &t.Title, &t.Prompt, &t.Kind, &t.ScheduleType,
		&t.FireAt, &t.CronExpr, &t.Timezone, &t.MinIntervalSec,
		&t.StartAt, &t.EndAt, &t.MisfirePolicy, &skip, &t.AutonomyLevel, &t.Origin,
		&t.TargetThreadID, &t.TargetIncarnation, &t.TargetWorkID,
		&t.State, &t.PolicyRevision, &t.NextFireAt, &t.LastFiredAt,
		&t.ConsecutiveErrors, &t.LastErrorCode, &t.LastErrorMessage,
		&t.Revision, &t.CreatedAt, &t.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return t, ErrNotFound
	}
	t.SkipIfRunning = skip != 0
	return t, err
}

func scanTriggerRun(row scanner) (TriggerRun, error) {
	var r TriggerRun
	err := row.Scan(
		&r.ID, &r.TriggerID, &r.Owner, &r.ScheduledSlot, &r.State,
		&r.OperationID, &r.InboxItemID, &r.ThreadID, &r.RuntimeRunID,
		&r.Summary, &r.ErrorCode, &r.ErrorMessage, &r.StartedAt, &r.FinishedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return r, ErrNotFound
	}
	return r, err
}

func computeNextTriggerFire(t Trigger, after time.Time) (int64, []int64, error) {
	loc, err := time.LoadLocation(t.Timezone)
	if err != nil {
		return 0, nil, fmt.Errorf("%w: invalid timezone", ErrCredentials)
	}
	if t.ScheduleType == "one_off" {
		if t.FireAt <= 0 {
			return 0, nil, fmt.Errorf("%w: fire_at required for one_off", ErrCredentials)
		}
		if t.FireAt <= after.Unix() {
			return 0, nil, nil
		}
		return t.FireAt, []int64{t.FireAt}, nil
	}
	sched, err := ParseCron(t.CronExpr)
	if err != nil {
		return 0, nil, fmt.Errorf("%w: %v", ErrCredentials, err)
	}
	if err = sched.ValidateMinInterval(after, loc, triggerMinCronInterval); err != nil {
		return 0, nil, fmt.Errorf("%w: %v", ErrCredentials, err)
	}
	base := after
	if t.StartAt > 0 && t.StartAt > base.Unix() {
		base = time.Unix(t.StartAt-1, 0)
	}
	upcoming := sched.Upcoming(base, loc, 3)
	preview := []int64{}
	for _, ts := range upcoming {
		u := ts.Unix()
		if t.EndAt > 0 && u > t.EndAt {
			break
		}
		preview = append(preview, u)
	}
	if len(preview) == 0 {
		return 0, nil, nil
	}
	return preview[0], preview, nil
}

func (s *Store) UpcomingTriggersForOwner(owner string, limit int) ([]Trigger, error) {
	if limit <= 0 || limit > 10 {
		limit = 3
	}
	rows, err := s.DB.Query(`SELECT `+triggerColumns+` FROM deermate_triggers
		WHERE owner=? AND state='active' AND next_fire_at>0
		ORDER BY next_fire_at ASC, id ASC LIMIT ?`, owner, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Trigger{}
	for rows.Next() {
		t, e := scanTrigger(rows)
		if e == nil {
			out = append(out, t)
		}
	}
	return out, rows.Err()
}

func (s *Server) triggerRoutes() {
	s.mux.HandleFunc("GET /api/me/triggers", s.protected(false, s.triggersList))
	s.mux.HandleFunc("POST /api/me/triggers", s.protected(false, s.triggersCreate))
	s.mux.HandleFunc("GET /api/me/triggers/{id}", s.protected(false, s.triggersGet))
	s.mux.HandleFunc("PATCH /api/me/triggers/{id}", s.protected(false, s.triggersPatch))
	s.mux.HandleFunc("DELETE /api/me/triggers/{id}", s.protected(false, s.triggersDelete))
	s.mux.HandleFunc("POST /api/me/triggers/{id}/run-now", s.protected(false, s.triggersRunNow))
}

func (s *Server) triggerBudgetToday(q memoryReader, owner string, now time.Time) (int, int) {
	day := now.UTC().Format("2006-01-02")
	var modelUsed, reminderUsed int
	_ = q.QueryRow(`SELECT model_runs, reminder_runs FROM deermate_trigger_daily_budget WHERE owner=? AND utc_date=?`, owner, day).Scan(&modelUsed, &reminderUsed)
	return modelUsed, reminderUsed
}

func reserveTriggerBudget(tx *sql.Tx, owner string, isModel bool, now time.Time) error {
	day := now.UTC().Format("2006-01-02")
	if _, err := tx.Exec(`INSERT OR IGNORE INTO deermate_trigger_daily_budget(owner,utc_date,model_runs,reminder_runs) VALUES(?,?,0,0)`, owner, day); err != nil {
		return err
	}
	var res sql.Result
	var err error
	if isModel {
		res, err = tx.Exec(`UPDATE deermate_trigger_daily_budget SET model_runs=model_runs+1 WHERE owner=? AND utc_date=? AND model_runs<?`, owner, day, triggerDailyModelLimit)
	} else {
		res, err = tx.Exec(`UPDATE deermate_trigger_daily_budget SET reminder_runs=reminder_runs+1 WHERE owner=? AND utc_date=? AND reminder_runs<?`, owner, day, triggerDailyReminderLimit)
	}
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n != 1 {
		return fmt.Errorf("%w: daily_trigger_budget_exhausted", ErrConflict)
	}
	return nil
}

func (s *Server) triggersList(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	stateFilter := strings.TrimSpace(r.URL.Query().Get("state"))
	kindFilter := strings.TrimSpace(r.URL.Query().Get("kind"))
	now := time.Now()

	where := "owner=? AND state!='deleted'"
	args := []any{owner}
	switch stateFilter {
	case "", "all":
	case "active", "paused", "completed", "expired", "error":
		where += " AND state=?"
		args = append(args, stateFilter)
	case "finished":
		where += " AND state IN ('completed','expired','error')"
	default:
		fail(w, 422, "invalid_input", "Unsupported trigger state filter")
		return
	}
	if kindFilter != "" {
		if kindFilter != "reminder_only" && kindFilter != "new_chat_check" && kindFilter != "resume_thread" {
			fail(w, 422, "invalid_input", "Unsupported trigger kind filter")
			return
		}
		where += " AND kind=?"
		args = append(args, kindFilter)
	}

	rows, err := s.Store.DB.Query(`SELECT `+triggerColumns+` FROM deermate_triggers WHERE `+where+`
		ORDER BY CASE state WHEN 'active' THEN 0 WHEN 'error' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END,
		         CASE WHEN next_fire_at > 0 THEN next_fire_at ELSE 9223372036854775807 END ASC,
		         updated_at DESC LIMIT 100`, args...)
	if err != nil {
		storeError(w, err)
		return
	}
	items := []Trigger{}
	for rows.Next() {
		t, e := scanTrigger(rows)
		if e != nil {
			rows.Close()
			storeError(w, e)
			return
		}
		if t.State == "active" && t.ScheduleType == "cron" {
			if _, preview, err := computeNextTriggerFire(t, now); err == nil {
				t.UpcomingPreview = preview
			}
		}
		items = append(items, t)
	}
	rows.Close()

	var activeCount int
	_ = s.Store.DB.QueryRow(`SELECT count(*) FROM deermate_triggers WHERE owner=? AND state='active'`, owner).Scan(&activeCount)
	modelUsed, reminderUsed := s.triggerBudgetToday(s.Store.DB, owner, now)
	_, tz := ownerLocation(s.Store.DB, owner)

	respond(w, 200, map[string]any{
		"items":                items,
		"active_count":         activeCount,
		"max_active":           triggerMaxActivePerOwner,
		"daily_model_used":     modelUsed,
		"daily_model_limit":    triggerDailyModelLimit,
		"daily_reminder_used":  reminderUsed,
		"daily_reminder_limit": triggerDailyReminderLimit,
		"timezone":             tz,
		"quarantined":          s.cfg.RestoreQuarantine,
	})
}

func (s *Server) triggersCreate(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	var body struct {
		Title          string `json:"title"`
		Prompt         string `json:"prompt"`
		Kind           string `json:"kind"`
		ScheduleType   string `json:"schedule_type"`
		FireAt         int64  `json:"fire_at"`
		CronExpr       string `json:"cron_expr"`
		Timezone       string `json:"timezone"`
		StartAt        int64  `json:"start_at"`
		EndAt          int64  `json:"end_at"`
		MisfirePolicy  string `json:"misfire_policy"`
		SkipIfRunning  *bool  `json:"skip_if_running"`
		AutonomyLevel  string `json:"autonomy_level"`
		TargetThreadID string `json:"target_thread_id"`
		TargetWorkID   string `json:"target_work_id"`
	}
	if !decode(w, r, &body) {
		return
	}

	title := strings.TrimSpace(body.Title)
	prompt := strings.TrimSpace(body.Prompt)
	if len([]rune(title)) < 1 || len([]rune(title)) > 120 {
		fail(w, 422, "invalid_input", "Title must be between 1 and 120 characters")
		return
	}
	if len([]rune(prompt)) > 2000 {
		fail(w, 422, "invalid_input", "Prompt must be 2000 characters or less")
		return
	}
	if body.Kind == "" {
		body.Kind = "new_chat_check"
	}
	if body.Kind != "reminder_only" && body.Kind != "new_chat_check" && body.Kind != "resume_thread" {
		fail(w, 422, "invalid_input", "kind must be reminder_only, new_chat_check, or resume_thread")
		return
	}
	if body.Kind != "reminder_only" && prompt == "" {
		prompt = title
	}
	if body.ScheduleType != "one_off" && body.ScheduleType != "cron" {
		fail(w, 422, "invalid_input", "schedule_type must be one_off or cron")
		return
	}
	if body.MisfirePolicy == "" {
		body.MisfirePolicy = "skip"
	}
	if body.MisfirePolicy != "skip" && body.MisfirePolicy != "catch_up_once" {
		fail(w, 422, "invalid_input", "misfire_policy must be skip or catch_up_once")
		return
	}
	if body.AutonomyLevel == "" {
		body.AutonomyLevel = "L1"
	}
	if body.AutonomyLevel != "L0" && body.AutonomyLevel != "L1" && body.AutonomyLevel != "L2" {
		fail(w, 422, "invalid_input", "autonomy_level must be L0, L1, or L2 in P2")
		return
	}
	skipIfRunning := true
	if body.SkipIfRunning != nil {
		skipIfRunning = *body.SkipIfRunning
	}

	tz := strings.TrimSpace(body.Timezone)
	if tz == "" {
		_, tz = ownerLocation(s.Store.DB, owner)
	}
	if _, err := time.LoadLocation(tz); err != nil {
		fail(w, 422, "invalid_input", "Invalid IANA timezone")
		return
	}
	now := time.Now()
	if body.ScheduleType == "one_off" {
		if body.FireAt < now.Unix()+30 || body.FireAt > now.AddDate(1, 0, 0).Unix() {
			fail(w, 422, "invalid_input", "fire_at must be at least 30 seconds from now and within 365 days")
			return
		}
	} else {
		if body.EndAt > 0 && body.StartAt > 0 && body.EndAt <= body.StartAt {
			fail(w, 422, "invalid_input", "end_at must be after start_at")
			return
		}
	}

	candidate := Trigger{
		Owner:          owner,
		Title:          title,
		Prompt:         prompt,
		Kind:           body.Kind,
		ScheduleType:   body.ScheduleType,
		FireAt:         body.FireAt,
		CronExpr:       strings.TrimSpace(body.CronExpr),
		Timezone:       tz,
		MinIntervalSec: int64(triggerMinCronInterval.Seconds()),
		StartAt:        body.StartAt,
		EndAt:          body.EndAt,
		MisfirePolicy:  body.MisfirePolicy,
		SkipIfRunning:  skipIfRunning,
		AutonomyLevel:  body.AutonomyLevel,
		Origin:         "user_ui",
		TargetThreadID: strings.TrimSpace(body.TargetThreadID),
		TargetWorkID:   strings.TrimSpace(body.TargetWorkID),
		State:          "active",
	}
	if candidate.ScheduleType == "cron" {
		sched, err := ParseCron(candidate.CronExpr)
		if err != nil {
			fail(w, 422, "invalid_cron", err.Error())
			return
		}
		candidate.CronExpr = sched.Raw
	}
	nextFire, preview, err := computeNextTriggerFire(candidate, now)
	if err != nil || nextFire == 0 {
		msg := "Schedule has no upcoming run"
		if err != nil {
			msg = err.Error()
		}
		fail(w, 422, "invalid_schedule", msg)
		return
	}
	candidate.NextFireAt = nextFire
	candidate.UpcomingPreview = preview

	var created Trigger
	err = s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		var active int
		if e := tx.QueryRow(`SELECT count(*) FROM deermate_triggers WHERE owner=? AND state='active'`, owner).Scan(&active); e != nil {
			return e
		}
		if active >= triggerMaxActivePerOwner {
			return fmt.Errorf("%w: active_trigger_limit_reached", ErrConflict)
		}
		if candidate.Kind == "resume_thread" {
			if candidate.TargetThreadID == "" {
				return fmt.Errorf("%w: target_thread_id required", ErrCredentials)
			}
			mode, e := topicMemoryMode(tx, owner, candidate.TargetThreadID)
			if e != nil {
				return e
			}
			if mode == "temporary" {
				return fmt.Errorf("%w: temporary_thread_forbidden", ErrConflict)
			}
			src, e := ownedTopicSource(tx, owner, candidate.TargetThreadID)
			if e != nil || src.Archived {
				return ErrNotFound
			}
			candidate.TargetIncarnation = src.Incarnation
		}
		profile, _ := readProfile(tx, owner)
		candidate.PolicyRevision = profile.PolicyRevision
		candidate.ID = "trg_" + strings.ReplaceAll(uuid(), "-", "")[:24]
		candidate.Revision = 1
		nowUnix := now.Unix()
		candidate.CreatedAt = nowUnix
		candidate.UpdatedAt = nowUnix

		_, e := tx.Exec(`INSERT INTO deermate_triggers
			(id,owner,title,prompt,kind,schedule_type,fire_at,cron_expr,timezone,min_interval_sec,start_at,end_at,misfire_policy,skip_if_running,autonomy_level,origin,target_thread_id,target_incarnation,target_work_id,state,policy_revision,next_fire_at,last_fired_at,consecutive_errors,last_error_code,last_error_message,revision,request_hash,created_at,updated_at)
			VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
			candidate.ID, candidate.Owner, candidate.Title, candidate.Prompt, candidate.Kind, candidate.ScheduleType,
			candidate.FireAt, candidate.CronExpr, candidate.Timezone, candidate.MinIntervalSec,
			candidate.StartAt, candidate.EndAt, candidate.MisfirePolicy, boolInt(candidate.SkipIfRunning),
			candidate.AutonomyLevel, candidate.Origin, candidate.TargetThreadID, candidate.TargetIncarnation, candidate.TargetWorkID,
			candidate.State, candidate.PolicyRevision, candidate.NextFireAt, 0, 0, "", "", 1, "", nowUnix, nowUnix,
		)
		if e != nil {
			return e
		}
		created = candidate
		return nil
	})
	if err != nil {
		if errors.Is(err, ErrCredentials) {
			fail(w, 422, "invalid_input", err.Error())
			return
		}
		if errors.Is(err, ErrConflict) {
			fail(w, 409, "conflict", err.Error())
			return
		}
		storeError(w, err)
		return
	}
	respond(w, 201, map[string]any{"trigger": created})
}

func (s *Server) triggersGet(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	id := strings.TrimSpace(r.PathValue("id"))
	t, err := scanTrigger(s.Store.DB.QueryRow(`SELECT `+triggerColumns+` FROM deermate_triggers WHERE owner=? AND id=? AND state!='deleted'`, owner, id))
	if err != nil {
		storeError(w, err)
		return
	}
	if t.State == "active" && t.ScheduleType == "cron" {
		if _, preview, e := computeNextTriggerFire(t, time.Now()); e == nil {
			t.UpcomingPreview = preview
		}
	}
	rows, err := s.Store.DB.Query(`SELECT id,trigger_id,owner,scheduled_slot,state,operation_id,inbox_item_id,thread_id,runtime_run_id,summary,error_code,error_message,started_at,finished_at
		FROM deermate_trigger_runs WHERE owner=? AND trigger_id=? ORDER BY started_at DESC, id DESC LIMIT 20`, owner, id)
	if err != nil {
		storeError(w, err)
		return
	}
	runs := []TriggerRun{}
	for rows.Next() {
		run, e := scanTriggerRun(rows)
		if e == nil {
			runs = append(runs, run)
		}
	}
	rows.Close()
	respond(w, 200, map[string]any{"trigger": t, "runs": runs})
}

func (s *Server) triggersPatch(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	id := strings.TrimSpace(r.PathValue("id"))
	var body struct {
		Title            *string `json:"title"`
		Prompt           *string `json:"prompt"`
		Kind             *string `json:"kind"`
		FireAt           *int64  `json:"fire_at"`
		CronExpr         *string `json:"cron_expr"`
		Timezone         *string `json:"timezone"`
		StartAt          *int64  `json:"start_at"`
		EndAt            *int64  `json:"end_at"`
		MisfirePolicy    *string `json:"misfire_policy"`
		SkipIfRunning    *bool   `json:"skip_if_running"`
		AutonomyLevel    *string `json:"autonomy_level"`
		State            *string `json:"state"`
		ExpectedRevision *int64  `json:"expected_revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	now := time.Now()

	// In RestoreQuarantine, only allow pausing an existing trigger.
	if s.cfg.RestoreQuarantine {
		if body.State == nil || *body.State != "paused" || body.Title != nil || body.Prompt != nil || body.FireAt != nil || body.CronExpr != nil {
			fail(w, http.StatusServiceUnavailable, "restore_quarantine", "Only pausing or deleting triggers is allowed during restore quarantine")
			return
		}
	}

	var updated Trigger
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		cur, err := scanTrigger(tx.QueryRow(`SELECT `+triggerColumns+` FROM deermate_triggers WHERE owner=? AND id=? AND state!='deleted'`, owner, id))
		if err != nil {
			return err
		}
		if body.ExpectedRevision != nil && *body.ExpectedRevision != cur.Revision {
			return ErrConflict
		}
		if body.Title != nil {
			v := strings.TrimSpace(*body.Title)
			if len([]rune(v)) < 1 || len([]rune(v)) > 120 {
				return fmt.Errorf("%w: invalid title", ErrCredentials)
			}
			cur.Title = v
		}
		if body.Prompt != nil {
			v := strings.TrimSpace(*body.Prompt)
			if len([]rune(v)) > 2000 {
				return fmt.Errorf("%w: prompt too long", ErrCredentials)
			}
			cur.Prompt = v
		}
		if body.Kind != nil {
			if *body.Kind != "reminder_only" && *body.Kind != "new_chat_check" && *body.Kind != "resume_thread" {
				return fmt.Errorf("%w: invalid kind", ErrCredentials)
			}
			if *body.Kind == "resume_thread" && cur.TargetThreadID == "" {
				return fmt.Errorf("%w: resume_thread requires existing target thread", ErrCredentials)
			}
			cur.Kind = *body.Kind
		}
		if body.Timezone != nil {
			tz := strings.TrimSpace(*body.Timezone)
			if _, e := time.LoadLocation(tz); e != nil {
				return fmt.Errorf("%w: invalid timezone", ErrCredentials)
			}
			cur.Timezone = tz
		}
		if body.FireAt != nil {
			if cur.ScheduleType != "one_off" {
				return fmt.Errorf("%w: cannot set fire_at on cron trigger", ErrCredentials)
			}
			if *body.FireAt < now.Unix()+30 || *body.FireAt > now.AddDate(1, 0, 0).Unix() {
				return fmt.Errorf("%w: fire_at out of range", ErrCredentials)
			}
			cur.FireAt = *body.FireAt
		}
		if body.CronExpr != nil {
			if cur.ScheduleType != "cron" {
				return fmt.Errorf("%w: cannot set cron_expr on one_off trigger", ErrCredentials)
			}
			sched, e := ParseCron(*body.CronExpr)
			if e != nil {
				return fmt.Errorf("%w: %v", ErrCredentials, e)
			}
			cur.CronExpr = sched.Raw
		}
		if body.StartAt != nil {
			cur.StartAt = *body.StartAt
		}
		if body.EndAt != nil {
			cur.EndAt = *body.EndAt
		}
		if body.MisfirePolicy != nil {
			if *body.MisfirePolicy != "skip" && *body.MisfirePolicy != "catch_up_once" {
				return fmt.Errorf("%w: invalid misfire_policy", ErrCredentials)
			}
			cur.MisfirePolicy = *body.MisfirePolicy
		}
		if body.SkipIfRunning != nil {
			cur.SkipIfRunning = *body.SkipIfRunning
		}
		if body.AutonomyLevel != nil {
			if *body.AutonomyLevel != "L0" && *body.AutonomyLevel != "L1" && *body.AutonomyLevel != "L2" {
				return fmt.Errorf("%w: invalid autonomy_level", ErrCredentials)
			}
			cur.AutonomyLevel = *body.AutonomyLevel
		}
		if body.State != nil {
			if *body.State != "active" && *body.State != "paused" {
				return fmt.Errorf("%w: state may only be set to active or paused", ErrCredentials)
			}
			if *body.State == "active" && cur.State != "active" {
				var active int
				_ = tx.QueryRow(`SELECT count(*) FROM deermate_triggers WHERE owner=? AND state='active'`, owner).Scan(&active)
				if active >= triggerMaxActivePerOwner {
					return fmt.Errorf("%w: active_trigger_limit_reached", ErrConflict)
				}
				cur.ConsecutiveErrors = 0
				cur.LastErrorCode = ""
				cur.LastErrorMessage = ""
			}
			cur.State = *body.State
		}

		if cur.State == "active" {
			nextFire, preview, e := computeNextTriggerFire(cur, now)
			if e != nil {
				return e
			}
			if nextFire == 0 {
				return fmt.Errorf("%w: schedule has no upcoming run", ErrCredentials)
			}
			cur.NextFireAt = nextFire
			cur.UpcomingPreview = preview
		} else if cur.State == "paused" {
			cur.NextFireAt = 0
		}

		cur.Revision++
		cur.UpdatedAt = now.Unix()
		res, err := tx.Exec(`UPDATE deermate_triggers SET
			title=?,prompt=?,kind=?,fire_at=?,cron_expr=?,timezone=?,start_at=?,end_at=?,
			misfire_policy=?,skip_if_running=?,autonomy_level=?,state=?,next_fire_at=?,
			consecutive_errors=?,last_error_code=?,last_error_message=?,revision=?,updated_at=?
			WHERE owner=? AND id=? AND revision=?`,
			cur.Title, cur.Prompt, cur.Kind, cur.FireAt, cur.CronExpr, cur.Timezone, cur.StartAt, cur.EndAt,
			cur.MisfirePolicy, boolInt(cur.SkipIfRunning), cur.AutonomyLevel, cur.State, cur.NextFireAt,
			cur.ConsecutiveErrors, cur.LastErrorCode, cur.LastErrorMessage, cur.Revision, cur.UpdatedAt,
			owner, id, cur.Revision-1,
		)
		if err != nil {
			return err
		}
		n, _ := res.RowsAffected()
		if n != 1 {
			return ErrConflict
		}
		updated = cur
		return nil
	})
	if err != nil {
		if errors.Is(err, ErrCredentials) {
			fail(w, 422, "invalid_input", err.Error())
			return
		}
		if errors.Is(err, ErrConflict) {
			fail(w, 409, "conflict", err.Error())
			return
		}
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"trigger": updated})
}

func (s *Server) triggersDelete(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	id := strings.TrimSpace(r.PathValue("id"))
	nowUnix := time.Now().Unix()
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		res, err := tx.Exec(`UPDATE deermate_triggers SET state='deleted', next_fire_at=0, revision=revision+1, updated_at=? WHERE owner=? AND id=? AND state!='deleted'`, nowUnix, owner, id)
		if err != nil {
			return err
		}
		n, _ := res.RowsAffected()
		if n != 1 {
			return ErrNotFound
		}
		return nil
	})
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]bool{"deleted": true})
}

func (s *Server) triggersRunNow(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	if s.cfg.RestoreQuarantine {
		fail(w, http.StatusServiceUnavailable, "restore_quarantine", "Trigger runs are paused during restore quarantine")
		return
	}
	owner := sessionOf(r).User.ID
	id := strings.TrimSpace(r.PathValue("id"))
	now := time.Now()
	slot := "manual:" + strings.ReplaceAll(uuid(), "-", "")[:16]

	var trig Trigger
	var run TriggerRun
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		var e error
		trig, e = scanTrigger(tx.QueryRow(`SELECT `+triggerColumns+` FROM deermate_triggers WHERE owner=? AND id=? AND state!='deleted'`, owner, id))
		if e != nil {
			return e
		}
		if trig.SkipIfRunning {
			var activeRuns int
			_ = tx.QueryRow(`SELECT count(*) FROM deermate_trigger_runs WHERE trigger_id=? AND state IN ('admitted','running')`, trig.ID).Scan(&activeRuns)
			if activeRuns > 0 {
				return fmt.Errorf("%w: trigger_already_running", ErrConflict)
			}
		}
		if e = reserveTriggerBudget(tx, owner, trig.Kind != "reminder_only", now); e != nil {
			return e
		}
		run = TriggerRun{
			ID:            "trun_" + strings.ReplaceAll(uuid(), "-", "")[:24],
			TriggerID:     trig.ID,
			Owner:         owner,
			ScheduledSlot: slot,
			State:         "admitted",
			OperationID:   "trgop_" + strings.ReplaceAll(uuid(), "-", "")[:20],
			StartedAt:     now.Unix(),
		}
		_, e = tx.Exec(`INSERT INTO deermate_trigger_runs(id,trigger_id,owner,scheduled_slot,state,operation_id,started_at) VALUES(?,?,?,?,?,?,?)`,
			run.ID, run.TriggerID, run.Owner, run.ScheduledSlot, run.State, run.OperationID, run.StartedAt)
		return e
	})
	if err != nil {
		if errors.Is(err, ErrConflict) {
			fail(w, 409, "conflict", err.Error())
			return
		}
		storeError(w, err)
		return
	}

	// Execute outside DB lock and return the resulting run.
	finished := s.executeTriggerRun(r.Context(), trig, run, now)
	respond(w, 200, map[string]any{"run": finished})
}

// RunTriggerQueue runs in the background from main.go.
// Every 15s it scans indexed due triggers and releases deferred quiet/snoozed inbox items.
func (s *Server) RunTriggerQueue(ctx context.Context) {
	if s.cfg.RestoreQuarantine {
		return
	}
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.pumpTriggers(ctx, time.Now())
		}
	}
}

func (s *Server) pumpTriggers(ctx context.Context, now time.Time) {
	if s.cfg.RestoreQuarantine {
		return
	}
	select {
	case s.triggerDelivery <- struct{}{}:
		defer func() { <-s.triggerDelivery }()
	default:
		return
	}

	// 1. Release due deferred_quiet / snoozed inbox items, expire pending approvals, and notify expiring device grants (zero LLM).
	_, _ = s.Store.ReleaseDueInboxItems(ctx, now)
	_, _ = s.Store.ExpirePendingPolicyDecisions(ctx, now)
	_ = s.notifyExpiringAgentGrants(ctx, now)

	// 2. Indexed read-only query for due triggers. Zero write lock if empty.
	nowUnix := now.Unix()
	rows, err := s.Store.DB.Query(`SELECT `+triggerColumns+` FROM deermate_triggers
		WHERE state='active' AND next_fire_at>0 AND next_fire_at<=?
		ORDER BY next_fire_at ASC, id ASC LIMIT 20`, nowUnix)
	if err != nil {
		return
	}
	due := []Trigger{}
	for rows.Next() {
		t, e := scanTrigger(rows)
		if e == nil {
			due = append(due, t)
		}
	}
	rows.Close()
	if len(due) == 0 {
		return
	}

	for _, trig := range due {
		if ctx.Err() != nil {
			return
		}
		admittedTrig, admittedRun, shouldExec := s.admitScheduledTrigger(ctx, trig.ID, now)
		if shouldExec {
			s.executeTriggerRun(ctx, admittedTrig, admittedRun, now)
		}
	}
}

func (s *Server) admitScheduledTrigger(ctx context.Context, triggerID string, now time.Time) (Trigger, TriggerRun, bool) {
	var trig Trigger
	var run TriggerRun
	shouldExec := false
	nowUnix := now.Unix()

	_ = s.Store.workTransaction(ctx, func(tx *sql.Tx) error {
		var err error
		trig, err = scanTrigger(tx.QueryRow(`SELECT `+triggerColumns+` FROM deermate_triggers WHERE id=?`, triggerID))
		if err != nil || trig.State != "active" || trig.NextFireAt <= 0 || trig.NextFireAt > nowUnix {
			return ErrConflict
		}

		// Verify owner account is active.
		var disabled bool
		if e := tx.QueryRow(`SELECT disabled FROM users WHERE id=?`, trig.Owner).Scan(&disabled); e != nil || disabled {
			_, _ = tx.Exec(`UPDATE deermate_triggers SET state='paused', next_fire_at=0, updated_at=? WHERE id=?`, nowUnix, trig.ID)
			return ErrDisabled
		}

		loc, _ := time.LoadLocation(trig.Timezone)
		if loc == nil {
			loc = time.UTC
		}
		slotTime := time.Unix(trig.NextFireAt, 0).In(loc)
		slotKey := slotTime.Format(time.RFC3339)

		// Compute next future fire time cleanly for advancing the trigger.
		nextState := trig.State
		var nextFire int64
		if trig.ScheduleType == "one_off" {
			nextState = "completed"
			nextFire = 0
		} else {
			nf, _, e := computeNextTriggerFire(trig, now)
			if e != nil || nf == 0 {
				nextState = "expired"
				nextFire = 0
			} else {
				nextFire = nf
			}
		}

		// Misfire handling when host downtime exceeded grace window.
		if nowUnix-trig.NextFireAt > int64(triggerMisfireGraceWindow.Seconds()) {
			if trig.MisfirePolicy == "skip" {
				runID := "trun_" + strings.ReplaceAll(uuid(), "-", "")[:24]
				_, _ = tx.Exec(`INSERT OR IGNORE INTO deermate_trigger_runs(id,trigger_id,owner,scheduled_slot,state,summary,started_at,finished_at) VALUES(?,?,?,?,?,?,?,?)`,
					runID, trig.ID, trig.Owner, slotKey, "skipped_misfire", "Skipped missed schedule window", nowUnix, nowUnix)
				_, err = tx.Exec(`UPDATE deermate_triggers SET state=?, next_fire_at=?, revision=revision+1, updated_at=? WHERE id=?`,
					nextState, nextFire, nowUnix, trig.ID)
				return err
			}
			// catch_up_once: run once for the missed slot while advancing next_fire_at past now.
		}

		// Check skip_if_running.
		if trig.SkipIfRunning {
			var running int
			_ = tx.QueryRow(`SELECT count(*) FROM deermate_trigger_runs WHERE trigger_id=? AND state IN ('admitted','running')`, trig.ID).Scan(&running)
			if running > 0 {
				runID := "trun_" + strings.ReplaceAll(uuid(), "-", "")[:24]
				_, _ = tx.Exec(`INSERT OR IGNORE INTO deermate_trigger_runs(id,trigger_id,owner,scheduled_slot,state,summary,started_at,finished_at) VALUES(?,?,?,?,?,?,?,?)`,
					runID, trig.ID, trig.Owner, slotKey, "skipped_running", "Skipped because previous run is still active", nowUnix, nowUnix)
				_, err = tx.Exec(`UPDATE deermate_triggers SET state=?, next_fire_at=?, revision=revision+1, updated_at=? WHERE id=?`,
					nextState, nextFire, nowUnix, trig.ID)
				return err
			}
		}

		// Verify resume_thread target is still valid and not temporary.
		if trig.Kind == "resume_thread" {
			mode, e := topicMemoryMode(tx, trig.Owner, trig.TargetThreadID)
			src, e2 := ownedTopicSource(tx, trig.Owner, trig.TargetThreadID)
			if e != nil || mode == "temporary" || e2 != nil || src.Archived {
				_, _ = tx.Exec(`UPDATE deermate_triggers SET state='paused', next_fire_at=0, last_error_code='target_unavailable', last_error_message='Target conversation is archived or unavailable', revision=revision+1, updated_at=? WHERE id=?`, nowUnix, trig.ID)
				return ErrConflict
			}
		}

		// Check daily budget.
		if e := reserveTriggerBudget(tx, trig.Owner, trig.Kind != "reminder_only", now); e != nil {
			runID := "trun_" + strings.ReplaceAll(uuid(), "-", "")[:24]
			_, _ = tx.Exec(`INSERT OR IGNORE INTO deermate_trigger_runs(id,trigger_id,owner,scheduled_slot,state,summary,started_at,finished_at) VALUES(?,?,?,?,?,?,?,?)`,
				runID, trig.ID, trig.Owner, slotKey, "skipped_budget", "Daily trigger budget reached", nowUnix, nowUnix)
			_, err = tx.Exec(`UPDATE deermate_triggers SET state=?, next_fire_at=?, revision=revision+1, updated_at=? WHERE id=?`,
				nextState, nextFire, nowUnix, trig.ID)
			return err
		}

		// Insert unique anti-replay barrier (UNIQUE(trigger_id, scheduled_slot)).
		run = TriggerRun{
			ID:            "trun_" + strings.ReplaceAll(uuid(), "-", "")[:24],
			TriggerID:     trig.ID,
			Owner:         trig.Owner,
			ScheduledSlot: slotKey,
			State:         "admitted",
			OperationID:   "trgop_" + strings.ReplaceAll(uuid(), "-", "")[:20],
			StartedAt:     nowUnix,
		}
		res, err := tx.Exec(`INSERT OR IGNORE INTO deermate_trigger_runs(id,trigger_id,owner,scheduled_slot,state,operation_id,started_at) VALUES(?,?,?,?,?,?,?)`,
			run.ID, run.TriggerID, run.Owner, run.ScheduledSlot, run.State, run.OperationID, run.StartedAt)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrConflict
		}

		_, err = tx.Exec(`UPDATE deermate_triggers SET state=?, next_fire_at=?, last_fired_at=?, revision=revision+1, updated_at=? WHERE id=?`,
			nextState, nextFire, nowUnix, nowUnix, trig.ID)
		if err != nil {
			return err
		}
		shouldExec = true
		return nil
	})
	return trig, run, shouldExec
}

func (s *Server) executeTriggerRun(ctx context.Context, trig Trigger, run TriggerRun, now time.Time) TriggerRun {
	if trig.Kind == "reminder_only" {
		summary := trig.Prompt
		if summary == "" {
			summary = trig.Title
		}
		item, _, err := s.Store.DeliverInboxItem(ctx, InboxDeliverInput{
			Owner:       trig.Owner,
			SourceKind:  "trigger_reminder",
			SourceRefID: run.ID,
			DedupeKey:   "trigger_run:" + run.ID,
			Priority:    "normal",
			Title:       trig.Title,
			Summary:     summary,
			Evidence: map[string]any{
				"trigger_id":               trig.ID,
				"scheduled_slot":           run.ScheduledSlot,
				"kind":                     trig.Kind,
				"autonomy_level":           trig.AutonomyLevel,
				"draft_ready_for_approval": trig.AutonomyLevel == "L2",
				"model_invoked":            false,
			},
			SuggestedAction: map[string]any{
				"trigger_id": trig.ID,
				"draft":      summary,
				"thread_id":  trig.TargetThreadID,
			},
			QuietOnly:  trig.AutonomyLevel == "L0",
			OccurredAt: now,
		}, now)
		finishedAt := time.Now().Unix()
		if err != nil {
			return s.finishTriggerError(ctx, trig, run, "inbox_delivery_failed", err.Error(), false, now)
		}
		_ = s.Store.workTransaction(ctx, func(tx *sql.Tx) error {
			_, e := tx.Exec(`UPDATE deermate_trigger_runs SET state='succeeded', inbox_item_id=?, summary=?, finished_at=? WHERE id=?`,
				item.ID, safeInboxText(summary, 400), finishedAt, run.ID)
			if e == nil {
				_, _ = tx.Exec(`UPDATE deermate_triggers SET consecutive_errors=0, last_error_code='', last_error_message='' WHERE id=?`, trig.ID)
			}
			return e
		})
		run.State = "succeeded"
		run.InboxItemID = item.ID
		run.Summary = safeInboxText(summary, 400)
		run.FinishedAt = finishedAt
		return run
	}

	// Direct model invocation via Python runtime plugin (/api/plugins/deermate.triggers/actions/execute).
	user, err := s.Store.User(trig.Owner)
	if err != nil || user.Disabled {
		return s.finishTriggerError(ctx, trig, run, "user_unavailable", "Owner account unavailable", false, now)
	}
	reqCtx, cancel := context.WithTimeout(ctx, triggerModelCallTimeout)
	defer cancel()
	syntheticReq, _ := http.NewRequestWithContext(context.WithValue(reqCtx, sessionKey{}, Session{User: user}), "POST", s.cfg.Origin+"/api/me/triggers/"+trig.ID, nil)

	modelName, err := s.resolveTriggerModel(syntheticReq, user.ID)
	if err != nil {
		return s.finishTriggerError(ctx, trig, run, "model_not_configured", "No chat model is configured for this account", false, now)
	}

	// Mark running before crossing network boundary.
	_ = s.Store.workTransaction(ctx, func(tx *sql.Tx) error {
		_, e := tx.Exec(`UPDATE deermate_trigger_runs SET state='running' WHERE id=?`, run.ID)
		return e
	})

	payload, _ := json.Marshal(map[string]any{
		"operation_id":     run.OperationID,
		"trigger_id":       trig.ID,
		"scheduled_slot":   run.ScheduledSlot,
		"kind":             trig.Kind,
		"title":            trig.Title,
		"prompt":           trig.Prompt,
		"model":            modelName,
		"timezone":         trig.Timezone,
		"autonomy_level":   trig.AutonomyLevel,
		"target_thread_id": trig.TargetThreadID,
	})
	raw, callErr := s.engine.query(reqCtx, syntheticReq, "POST", "/api/plugins/deermate.triggers/actions/execute", payload)
	if callErr != nil {
		slog.Warn("trigger model execution failed or timed out", "trigger_id", trig.ID, "run_id", run.ID, "error", callErr)
		isUncertain := errors.Is(callErr, context.DeadlineExceeded) || strings.Contains(strings.ToLower(callErr.Error()), "timeout") || strings.Contains(strings.ToLower(callErr.Error()), "eof")
		return s.finishTriggerError(ctx, trig, run, "runtime_call_error", callErr.Error(), isUncertain, now)
	}

	var result struct {
		OK       bool   `json:"ok"`
		ThreadID string `json:"thread_id"`
		RunID    string `json:"run_id"`
		Summary  string `json:"summary"`
		Model    string `json:"model"`
		Error    string `json:"error"`
	}
	if err := json.Unmarshal(raw, &result); err != nil || !result.OK {
		msg := result.Error
		if msg == "" {
			msg = "Invalid response from trigger runtime executor"
		}
		return s.finishTriggerError(ctx, trig, run, "runtime_rejected", msg, false, now)
	}

	summary := strings.TrimSpace(result.Summary)
	if summary == "" {
		summary = trig.Title
	}
	item, _, err := s.Store.DeliverInboxItem(ctx, InboxDeliverInput{
		Owner:       trig.Owner,
		SourceKind:  "trigger_run",
		SourceRefID: run.ID,
		DedupeKey:   "trigger_run:" + run.ID,
		Priority:    "normal",
		Title:       trig.Title,
		Summary:     summary,
		Evidence: map[string]any{
			"trigger_id":               trig.ID,
			"scheduled_slot":           run.ScheduledSlot,
			"kind":                     trig.Kind,
			"autonomy_level":           trig.AutonomyLevel,
			"draft_ready_for_approval": trig.AutonomyLevel == "L2",
			"thread_id":                result.ThreadID,
			"runtime_run_id":           result.RunID,
			"model":                    result.Model,
			"model_invoked":            true,
		},
		SuggestedAction: map[string]any{
			"trigger_id": trig.ID,
			"thread_id":  result.ThreadID,
		},
		QuietOnly:  trig.AutonomyLevel == "L0",
		OccurredAt: now,
	}, now)
	if err != nil {
		return s.finishTriggerError(ctx, trig, run, "inbox_delivery_failed", err.Error(), false, now)
	}

	finishedAt := time.Now().Unix()
	_ = s.Store.workTransaction(ctx, func(tx *sql.Tx) error {
		_, e := tx.Exec(`UPDATE deermate_trigger_runs SET state='succeeded', inbox_item_id=?, thread_id=?, runtime_run_id=?, summary=?, finished_at=? WHERE id=?`,
			item.ID, result.ThreadID, result.RunID, safeInboxText(summary, 500), finishedAt, run.ID)
		if e == nil {
			_, _ = tx.Exec(`UPDATE deermate_triggers SET consecutive_errors=0, last_error_code='', last_error_message='' WHERE id=?`, trig.ID)
		}
		return e
	})
	run.State = "succeeded"
	run.InboxItemID = item.ID
	run.ThreadID = result.ThreadID
	run.RuntimeRunID = result.RunID
	run.Summary = safeInboxText(summary, 500)
	run.FinishedAt = finishedAt
	return run
}

func (s *Server) resolveTriggerModel(r *http.Request, owner string) (string, error) {
	prefs, err := s.Store.Preferences(owner)
	if err != nil {
		return "", err
	}
	selected, _ := prefs["model_name"].(string)
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	raw, err := s.engine.query(ctx, r, "GET", "/api/models", nil)
	if err != nil {
		return "", err
	}
	var catalog struct {
		Models []struct {
			Name string `json:"name"`
		} `json:"models"`
	}
	if err = json.Unmarshal(raw, &catalog); err != nil || len(catalog.Models) == 0 {
		return "", ErrCredentials
	}
	model := catalog.Models[0].Name
	for _, c := range catalog.Models {
		if c.Name == selected && strings.TrimSpace(selected) != "" {
			model = selected
			break
		}
	}
	if strings.TrimSpace(model) == "" {
		return "", ErrCredentials
	}
	return model, nil
}

func (s *Server) finishTriggerError(ctx context.Context, trig Trigger, run TriggerRun, code, msg string, uncertain bool, now time.Time) TriggerRun {
	finishedAt := time.Now().Unix()
	runState := "failed"
	if uncertain {
		runState = "uncertain"
	}
	safeMsg := safeInboxText(msg, 240)
	var consecutive int
	tripped := false

	_ = s.Store.workTransaction(ctx, func(tx *sql.Tx) error {
		_, e := tx.Exec(`UPDATE deermate_trigger_runs SET state=?, error_code=?, error_message=?, finished_at=? WHERE id=?`,
			runState, code, safeMsg, finishedAt, run.ID)
		if e != nil {
			return e
		}
		_ = tx.QueryRow(`SELECT consecutive_errors FROM deermate_triggers WHERE id=?`, trig.ID).Scan(&consecutive)
		consecutive++
		if consecutive >= triggerMaxConsecutiveError {
			tripped = true
			_, e = tx.Exec(`UPDATE deermate_triggers SET state='error', next_fire_at=0, consecutive_errors=?, last_error_code=?, last_error_message=?, revision=revision+1, updated_at=? WHERE id=?`,
				consecutive, code, safeMsg, finishedAt, trig.ID)
		} else {
			_, e = tx.Exec(`UPDATE deermate_triggers SET consecutive_errors=?, last_error_code=?, last_error_message=?, updated_at=? WHERE id=?`,
				consecutive, code, safeMsg, finishedAt, trig.ID)
		}
		return e
	})

	if tripped || uncertain {
		title := trig.Title
		summary := safeMsg
		priority := "urgent"
		if uncertain {
			summary = "本次定时调用超时，系统已保留原操作号且不会自动重发，请查看详情核对结果。"
		} else if tripped {
			summary = "该定时任务已连续失败 3 次并自动暂停，请检查模型设置或任务配置后重新开启：" + safeMsg
		}
		_, _, _ = s.Store.DeliverInboxItem(ctx, InboxDeliverInput{
			Owner:       trig.Owner,
			SourceKind:  "trigger_run",
			SourceRefID: run.ID,
			DedupeKey:   "trigger_alert:" + run.ID,
			Priority:    priority,
			Title:       title,
			Summary:     summary,
			Evidence: map[string]any{
				"trigger_id": trig.ID,
				"error_code": code,
				"uncertain":  uncertain,
				"tripped":    tripped,
			},
			SuggestedAction: map[string]any{
				"trigger_id": trig.ID,
			},
			OccurredAt: now,
		}, now)
	}

	run.State = runState
	run.ErrorCode = code
	run.ErrorMessage = safeMsg
	run.FinishedAt = finishedAt
	return run
}
