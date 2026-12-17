package controlplane

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	defaultQuietStart        = "22:30"
	defaultQuietEnd          = "08:00"
	defaultDailyProactiveCap = 12
	maxDailyProactiveCap     = 50
)

var hhmmPattern = regexp.MustCompile(`^([01][0-9]|2[0-3]):([0-5][0-9])$`)

type NotificationPrefs struct {
	Owner                  string `json:"-"`
	QuietHoursEnabled      bool   `json:"quiet_hours_enabled"`
	QuietStartLocal        string `json:"quiet_start_local"`
	QuietEndLocal          string `json:"quiet_end_local"`
	AllowUrgentDuringQuiet bool   `json:"allow_urgent_during_quiet"`
	DailyProactiveCap      int    `json:"daily_proactive_cap"`
	DigestEnabled          bool   `json:"digest_enabled"`
	DigestHourLocal        int    `json:"digest_hour_local"`
	Revision               int64  `json:"revision"`
	UpdatedAt              int64  `json:"updated_at"`
}

type ProactiveInboxItem struct {
	ID              string         `json:"id"`
	Owner           string         `json:"-"`
	SourceKind      string         `json:"source_kind"`
	SourceRefID     string         `json:"source_ref_id"`
	DedupeKey       string         `json:"-"`
	Priority        string         `json:"priority"`
	Title           string         `json:"title"`
	Summary         string         `json:"summary"`
	Evidence        map[string]any `json:"evidence"`
	SuggestedAction map[string]any `json:"suggested_action"`
	State           string         `json:"state"`
	SnoozedUntil    int64          `json:"snoozed_until"`
	DeliverAfter    int64          `json:"deliver_after"`
	OccurredAt      int64          `json:"occurred_at"`
	CreatedAt       int64          `json:"created_at"`
	UpdatedAt       int64          `json:"updated_at"`
}

type InboxDeliverInput struct {
	Owner           string
	SourceKind      string // trigger_reminder | trigger_run | task_attention | verification_result | source_change
	SourceRefID     string
	DedupeKey       string
	Priority        string // urgent | normal | low
	Title           string
	Summary         string
	Evidence        map[string]any
	SuggestedAction map[string]any
	QuietOnly       bool // L0 autonomy -> fold silently without urgent badge
	OccurredAt      time.Time
}

type InboxSummary struct {
	UnreadCount        int                  `json:"unread_count"`
	DeferredQuietCount int                  `json:"deferred_quiet_count"`
	QuietModeActive    bool                 `json:"quiet_mode_active"`
	NextQuietReleaseAt int64                `json:"next_quiet_release_at"`
	TopActionable      []ProactiveInboxItem `json:"top_actionable"`
}

func (s *Store) initializeProactiveInbox() error {
	_, err := s.DB.Exec(`
CREATE TABLE IF NOT EXISTS deermate_proactive_inbox (
  id                    TEXT PRIMARY KEY,
  owner                 TEXT NOT NULL REFERENCES users(id),
  source_kind           TEXT NOT NULL,
  source_ref_id         TEXT NOT NULL,
  dedupe_fingerprint    TEXT NOT NULL,
  priority              TEXT NOT NULL DEFAULT 'normal',
  title                 TEXT NOT NULL,
  summary               TEXT NOT NULL DEFAULT '',
  evidence_json         TEXT NOT NULL DEFAULT '{}',
  suggested_action_json TEXT NOT NULL DEFAULT '{}',
  state                 TEXT NOT NULL DEFAULT 'unread',
  snoozed_until         INTEGER NOT NULL DEFAULT 0,
  deliver_after         INTEGER NOT NULL DEFAULT 0,
  occurred_at           INTEGER NOT NULL,
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL,
  UNIQUE(owner, dedupe_fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_deermate_inbox_owner_state
  ON deermate_proactive_inbox(owner, state, deliver_after, occurred_at DESC);
CREATE TABLE IF NOT EXISTS deermate_notification_prefs (
  owner                     TEXT PRIMARY KEY REFERENCES users(id),
  quiet_hours_enabled       INTEGER NOT NULL DEFAULT 0,
  quiet_start_local         TEXT NOT NULL DEFAULT '22:30',
  quiet_end_local           TEXT NOT NULL DEFAULT '08:00',
  allow_urgent_during_quiet INTEGER NOT NULL DEFAULT 1,
  daily_proactive_cap       INTEGER NOT NULL DEFAULT 12,
  digest_enabled            INTEGER NOT NULL DEFAULT 0,
  digest_hour_local         INTEGER NOT NULL DEFAULT 9,
  revision                  INTEGER NOT NULL DEFAULT 1,
  updated_at                INTEGER NOT NULL DEFAULT 0
);`)
	return err
}

func defaultNotificationPrefs(owner string) NotificationPrefs {
	return NotificationPrefs{
		Owner:                  owner,
		QuietHoursEnabled:      false,
		QuietStartLocal:        defaultQuietStart,
		QuietEndLocal:          defaultQuietEnd,
		AllowUrgentDuringQuiet: true,
		DailyProactiveCap:      defaultDailyProactiveCap,
		DigestEnabled:          false,
		DigestHourLocal:        9,
		Revision:               1,
	}
}

func readNotificationPrefs(q memoryReader, owner string) (NotificationPrefs, error) {
	p := defaultNotificationPrefs(owner)
	var quietOn, urgentOn, digestOn int
	err := q.QueryRow(`SELECT quiet_hours_enabled,quiet_start_local,quiet_end_local,allow_urgent_during_quiet,daily_proactive_cap,digest_enabled,digest_hour_local,revision,updated_at
		FROM deermate_notification_prefs WHERE owner=?`, owner).Scan(
		&quietOn, &p.QuietStartLocal, &p.QuietEndLocal, &urgentOn, &p.DailyProactiveCap, &digestOn, &p.DigestHourLocal, &p.Revision, &p.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return p, nil
	}
	if err != nil {
		return p, err
	}
	p.QuietHoursEnabled = quietOn != 0
	p.AllowUrgentDuringQuiet = urgentOn != 0
	p.DigestEnabled = digestOn != 0
	return p, nil
}

func parseHHMM(v string) (int, int, bool) {
	m := hhmmPattern.FindStringSubmatch(strings.TrimSpace(v))
	if len(m) != 3 {
		return 0, 0, false
	}
	h, _ := strconv.Atoi(m[1])
	mi, _ := strconv.Atoi(m[2])
	return h, mi, true
}

// quietWindow evaluates whether `now` falls inside the owner's configured quiet window
// and returns (inQuiet, nextReleaseUnix). Supports cross-midnight intervals like 22:30 -> 08:00.
func quietWindow(prefs NotificationPrefs, now time.Time, loc *time.Location) (bool, int64) {
	if !prefs.QuietHoursEnabled {
		return false, 0
	}
	if loc == nil {
		loc = time.UTC
	}
	sh, sm, ok1 := parseHHMM(prefs.QuietStartLocal)
	eh, em, ok2 := parseHHMM(prefs.QuietEndLocal)
	if !ok1 || !ok2 {
		return false, 0
	}
	startMin := sh*60 + sm
	endMin := eh*60 + em
	if startMin == endMin {
		return false, 0
	}
	local := now.In(loc)
	curMin := local.Hour()*60 + local.Minute()
	if startMin < endMin {
		// Same-day quiet window (e.g. 13:00 -> 15:00)
		if curMin >= startMin && curMin < endMin {
			release := time.Date(local.Year(), local.Month(), local.Day(), eh, em, 0, 0, loc)
			return true, release.Unix()
		}
		return false, 0
	}
	// Cross-midnight quiet window (e.g. 22:30 -> 08:00)
	if curMin >= startMin {
		release := time.Date(local.Year(), local.Month(), local.Day()+1, eh, em, 0, 0, loc)
		return true, release.Unix()
	}
	if curMin < endMin {
		release := time.Date(local.Year(), local.Month(), local.Day(), eh, em, 0, 0, loc)
		return true, release.Unix()
	}
	return false, 0
}

func ownerLocation(q memoryReader, owner string) (*time.Location, string) {
	p, err := readProfile(q, owner)
	tz := "UTC"
	if err == nil && strings.TrimSpace(p.Timezone) != "" {
		tz = p.Timezone
	}
	loc, err := time.LoadLocation(tz)
	if err != nil {
		return time.UTC, "UTC"
	}
	return loc, tz
}

// DeliverInboxItem applies Notification Governor rules (dedupe, quiet hours, urgent override,
// daily proactive cap folding) and persists the item inside a writer-intent transaction.
func (s *Store) DeliverInboxItem(ctx context.Context, in InboxDeliverInput, now time.Time) (ProactiveInboxItem, bool, error) {
	var out ProactiveInboxItem
	if strings.TrimSpace(in.Owner) == "" || strings.TrimSpace(in.Title) == "" {
		return out, false, ErrCredentials
	}
	created := false
	err := s.workTransaction(ctx, func(tx *sql.Tx) error {
		var e error
		out, created, e = deliverInboxItemTx(tx, in, now)
		return e
	})
	return out, created, err
}

func deliverInboxItemTx(tx *sql.Tx, in InboxDeliverInput, now time.Time) (ProactiveInboxItem, bool, error) {
	var out ProactiveInboxItem
	if strings.TrimSpace(in.Owner) == "" || strings.TrimSpace(in.Title) == "" {
		return out, false, ErrCredentials
	}
	if in.Priority == "" {
		in.Priority = "normal"
	}
	if in.OccurredAt.IsZero() {
		in.OccurredAt = now
	}
	dedupe := strings.TrimSpace(in.DedupeKey)
	if dedupe == "" {
		dedupe = in.SourceKind + ":" + in.SourceRefID + ":" + strconv.FormatInt(in.OccurredAt.Unix(), 10)
	}

	// Check dedupe first.
	existing, err := scanInboxRow(tx.QueryRow(`SELECT id,owner,source_kind,source_ref_id,dedupe_fingerprint,priority,title,summary,evidence_json,suggested_action_json,state,snoozed_until,deliver_after,occurred_at,created_at,updated_at
		FROM deermate_proactive_inbox WHERE owner=? AND dedupe_fingerprint=?`, in.Owner, dedupe))
	if err == nil {
		return existing, false, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return out, false, err
	}

	prefs, err := readNotificationPrefs(tx, in.Owner)
	if err != nil {
		return out, false, err
	}
	loc, _ := ownerLocation(tx, in.Owner)
	inQuiet, releaseAt := quietWindow(prefs, now, loc)

	evidenceCopy := map[string]any{}
	for k, v := range nonNilMap(in.Evidence) {
		evidenceCopy[k] = v
	}

	state := "unread"
	deliverAfter := int64(0)
	isUrgent := in.Priority == "urgent"
	isApproval := in.SourceKind == "approval_request"

	if isApproval {
		// Approval requests are never deferred silently into deferred_quiet or folded by daily cap;
		// during quiet hours they stay unread with quiet_mode_silent=true ("安静时段内只显示不打扰").
		if inQuiet {
			evidenceCopy["quiet_mode_silent"] = true
		}
	} else if in.QuietOnly {
		// L0 quiet digest: recorded as read so it never bumps unread attention count.
		state = "read"
	} else if inQuiet && (!isUrgent || !prefs.AllowUrgentDuringQuiet) {
		state = "deferred_quiet"
		deliverAfter = releaseAt
	} else if !isUrgent {
		// Count today's delivered non-quiet items in user's local day.
		local := now.In(loc)
		dayStart := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, loc).Unix()
		var deliveredToday int
		if e := tx.QueryRow(`SELECT count(*) FROM deermate_proactive_inbox
			WHERE owner=? AND created_at>=? AND state IN ('unread','read','done','snoozed')`, in.Owner, dayStart).Scan(&deliveredToday); e == nil {
			if prefs.DailyProactiveCap > 0 && deliveredToday >= prefs.DailyProactiveCap {
				// Cap reached: fold quietly into read digest instead of noisy unread badge.
				state = "read"
			}
		}
	}

	evBytes, _ := json.Marshal(evidenceCopy)
	actBytes, _ := json.Marshal(nonNilMap(in.SuggestedAction))

	nowUnix := now.Unix()
	id := "inb_" + strings.ReplaceAll(uuid(), "-", "")[:24]
	_, err = tx.Exec(`INSERT INTO deermate_proactive_inbox
		(id,owner,source_kind,source_ref_id,dedupe_fingerprint,priority,title,summary,evidence_json,suggested_action_json,state,snoozed_until,deliver_after,occurred_at,created_at,updated_at)
		VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		id, in.Owner, in.SourceKind, in.SourceRefID, dedupe, in.Priority,
		safeInboxText(in.Title, 160), safeInboxText(in.Summary, 600),
		string(evBytes), string(actBytes), state, 0, deliverAfter,
		in.OccurredAt.Unix(), nowUnix, nowUnix,
	)
	if err != nil {
		return out, false, err
	}
	out = ProactiveInboxItem{
		ID:              id,
		Owner:           in.Owner,
		SourceKind:      in.SourceKind,
		SourceRefID:     in.SourceRefID,
		DedupeKey:       dedupe,
		Priority:        in.Priority,
		Title:           safeInboxText(in.Title, 160),
		Summary:         safeInboxText(in.Summary, 600),
		Evidence:        evidenceCopy,
		SuggestedAction: nonNilMap(in.SuggestedAction),
		State:           state,
		DeliverAfter:    deliverAfter,
		OccurredAt:      in.OccurredAt.Unix(),
		CreatedAt:       nowUnix,
		UpdatedAt:       nowUnix,
	}
	return out, true, nil
}

func settleApprovalInboxTx(tx *sql.Tx, owner, operationID, decisionState string, nowUnix int64) error {
	type pendingRow struct {
		id  string
		raw string
	}
	rows, err := tx.Query(
		`SELECT id, evidence_json FROM deermate_proactive_inbox
		 WHERE owner=? AND source_kind='approval_request' AND source_ref_id=?`,
		owner, operationID,
	)
	if err != nil {
		return err
	}
	items := []pendingRow{}
	for rows.Next() {
		var r pendingRow
		if scanErr := rows.Scan(&r.id, &r.raw); scanErr != nil {
			rows.Close()
			return scanErr
		}
		items = append(items, r)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()

	for _, item := range items {
		ev := map[string]any{}
		_ = json.Unmarshal([]byte(item.raw), &ev)
		ev["decision_state"] = decisionState
		evBytes, _ := json.Marshal(ev)
		if _, err := tx.Exec(
			`UPDATE deermate_proactive_inbox SET state='done', deliver_after=0, evidence_json=?, updated_at=? WHERE owner=? AND id=?`,
			string(evBytes), nowUnix, owner, item.id,
		); err != nil {
			return err
		}
	}
	return nil
}

// ReleaseDueInboxItems promotes deferred_quiet and expired snoozed items back to unread.
func (s *Store) ReleaseDueInboxItems(ctx context.Context, now time.Time) (int64, error) {
	nowUnix := now.Unix()
	var count int64
	err := s.workTransaction(ctx, func(tx *sql.Tx) error {
		res1, err := tx.ExecContext(ctx, `UPDATE deermate_proactive_inbox
			SET state='unread', deliver_after=0, updated_at=?
			WHERE state='deferred_quiet' AND deliver_after>0 AND deliver_after<=?`, nowUnix, nowUnix)
		if err != nil {
			return err
		}
		n1, _ := res1.RowsAffected()
		res2, err := tx.ExecContext(ctx, `UPDATE deermate_proactive_inbox
			SET state='unread', snoozed_until=0, updated_at=?
			WHERE state='snoozed' AND snoozed_until>0 AND snoozed_until<=?`, nowUnix, nowUnix)
		if err != nil {
			return err
		}
		n2, _ := res2.RowsAffected()
		count = n1 + n2
		return nil
	})
	return count, err
}

func scanInboxRow(row scanner) (ProactiveInboxItem, error) {
	var item ProactiveInboxItem
	var evRaw, actRaw string
	err := row.Scan(
		&item.ID, &item.Owner, &item.SourceKind, &item.SourceRefID, &item.DedupeKey,
		&item.Priority, &item.Title, &item.Summary, &evRaw, &actRaw,
		&item.State, &item.SnoozedUntil, &item.DeliverAfter,
		&item.OccurredAt, &item.CreatedAt, &item.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return item, ErrNotFound
	}
	if err != nil {
		return item, err
	}
	item.Evidence = map[string]any{}
	item.SuggestedAction = map[string]any{}
	_ = json.Unmarshal([]byte(evRaw), &item.Evidence)
	_ = json.Unmarshal([]byte(actRaw), &item.SuggestedAction)
	return item, nil
}

func nonNilMap(m map[string]any) map[string]any {
	if m == nil {
		return map[string]any{}
	}
	return m
}

func safeInboxText(s string, maxRunes int) string {
	cleaned := strings.TrimSpace(s)
	runes := []rune(cleaned)
	if len(runes) <= maxRunes {
		return cleaned
	}
	return string(runes[:maxRunes])
}

func (s *Store) InboxSummaryForOwner(owner string, now time.Time) (InboxSummary, error) {
	summary := InboxSummary{TopActionable: []ProactiveInboxItem{}}
	prefs, err := readNotificationPrefs(s.DB, owner)
	if err != nil {
		return summary, err
	}
	loc, _ := ownerLocation(s.DB, owner)
	summary.QuietModeActive, summary.NextQuietReleaseAt = quietWindow(prefs, now, loc)

	_ = s.DB.QueryRow(`SELECT count(*) FROM deermate_proactive_inbox WHERE owner=? AND state='unread'`, owner).Scan(&summary.UnreadCount)
	_ = s.DB.QueryRow(`SELECT count(*) FROM deermate_proactive_inbox WHERE owner=? AND state='deferred_quiet'`, owner).Scan(&summary.DeferredQuietCount)

	rows, err := s.DB.Query(`SELECT id,owner,source_kind,source_ref_id,dedupe_fingerprint,priority,title,summary,evidence_json,suggested_action_json,state,snoozed_until,deliver_after,occurred_at,created_at,updated_at
		FROM deermate_proactive_inbox
		WHERE owner=? AND state IN ('unread','read')
		ORDER BY CASE WHEN source_kind='approval_request' THEN 0 ELSE 1 END,
		         CASE priority WHEN 'urgent' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
		         CASE state WHEN 'unread' THEN 0 ELSE 1 END,
		         occurred_at DESC
		LIMIT 5`, owner)
	if err != nil {
		return summary, err
	}
	defer rows.Close()
	for rows.Next() {
		item, e := scanInboxRow(rows)
		if e == nil {
			summary.TopActionable = append(summary.TopActionable, item)
		}
	}
	return summary, rows.Err()
}

func (s *Server) proactiveInboxRoutes() {
	s.mux.HandleFunc("GET /api/me/inbox", s.protected(false, s.inboxList))
	s.mux.HandleFunc("POST /api/me/inbox/{id}/action", s.protected(false, s.inboxAction))
	s.mux.HandleFunc("POST /api/me/inbox/mark-all-read", s.protected(false, s.inboxMarkAllRead))
	s.mux.HandleFunc("GET /api/me/notification-preferences", s.protected(false, s.notificationPrefsGet))
	s.mux.HandleFunc("PATCH /api/me/notification-preferences", s.protected(false, s.notificationPrefsPatch))
}

func (s *Server) inboxList(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	now := time.Now()
	tab := strings.TrimSpace(r.URL.Query().Get("tab"))
	if tab == "" {
		tab = "actionable"
	}
	limit := 30
	if rawLimit := strings.TrimSpace(r.URL.Query().Get("limit")); rawLimit != "" {
		n, err := strconv.Atoi(rawLimit)
		if err != nil || n < 1 || n > 50 {
			fail(w, 422, "invalid_input", "limit must be between 1 and 50")
			return
		}
		limit = n
	}

	var where string
	switch tab {
	case "actionable":
		where = "state IN ('unread','read')"
	case "snoozed":
		where = "state IN ('snoozed','deferred_quiet')"
	case "done":
		where = "state IN ('done','dismissed')"
	case "all":
		where = "state != 'dismissed'"
	default:
		fail(w, 422, "invalid_input", "Unsupported inbox tab")
		return
	}

	rows, err := s.Store.DB.Query(`SELECT id,owner,source_kind,source_ref_id,dedupe_fingerprint,priority,title,summary,evidence_json,suggested_action_json,state,snoozed_until,deliver_after,occurred_at,created_at,updated_at
		FROM deermate_proactive_inbox WHERE owner=? AND `+where+`
		ORDER BY CASE WHEN source_kind='approval_request' THEN 0 ELSE 1 END,
		         CASE priority WHEN 'urgent' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, occurred_at DESC, id DESC LIMIT ?`, owner, limit)
	if err != nil {
		storeError(w, err)
		return
	}
	items := []ProactiveInboxItem{}
	for rows.Next() {
		item, e := scanInboxRow(rows)
		if e != nil {
			rows.Close()
			storeError(w, e)
			return
		}
		items = append(items, item)
	}
	rows.Close()

	summary, err := s.Store.InboxSummaryForOwner(owner, now)
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{
		"items":                 items,
		"unread_count":          summary.UnreadCount,
		"deferred_quiet_count":  summary.DeferredQuietCount,
		"quiet_mode_active":     summary.QuietModeActive,
		"next_quiet_release_at": summary.NextQuietReleaseAt,
		"checked_at":            now.Unix(),
	})
}

func (s *Server) inboxAction(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" || len(id) > 64 {
		fail(w, 422, "invalid_input", "Invalid inbox item id")
		return
	}
	var body struct {
		Action string `json:"action"`
	}
	if !decode(w, r, &body) {
		return
	}
	now := time.Now()
	nowUnix := now.Unix()
	var nextState string
	var snoozeUntil int64

	switch body.Action {
	case "read":
		nextState = "read"
	case "done":
		nextState = "done"
	case "dismiss":
		nextState = "dismissed"
	case "snooze_2h":
		nextState = "snoozed"
		snoozeUntil = now.Add(2 * time.Hour).Unix()
	case "snooze_tomorrow":
		nextState = "snoozed"
		loc, _ := ownerLocation(s.Store.DB, owner)
		local := now.In(loc)
		snoozeUntil = time.Date(local.Year(), local.Month(), local.Day()+1, 9, 0, 0, 0, loc).Unix()
	default:
		fail(w, 422, "invalid_input", "Unsupported inbox action")
		return
	}

	var updated ProactiveInboxItem
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		cur, err := scanInboxRow(tx.QueryRow(`SELECT id,owner,source_kind,source_ref_id,dedupe_fingerprint,priority,title,summary,evidence_json,suggested_action_json,state,snoozed_until,deliver_after,occurred_at,created_at,updated_at
			FROM deermate_proactive_inbox WHERE owner=? AND id=?`, owner, id))
		if err != nil {
			return err
		}
		_, err = tx.Exec(`UPDATE deermate_proactive_inbox SET state=?, snoozed_until=?, deliver_after=0, updated_at=? WHERE owner=? AND id=?`,
			nextState, snoozeUntil, nowUnix, owner, id)
		if err != nil {
			return err
		}
		cur.State = nextState
		cur.SnoozedUntil = snoozeUntil
		cur.DeliverAfter = 0
		cur.UpdatedAt = nowUnix
		updated = cur
		return nil
	})
	if err != nil {
		storeError(w, err)
		return
	}
	summary, _ := s.Store.InboxSummaryForOwner(owner, now)
	respond(w, 200, map[string]any{
		"item":                 updated,
		"unread_count":         summary.UnreadCount,
		"deferred_quiet_count": summary.DeferredQuietCount,
	})
}

func (s *Server) inboxMarkAllRead(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	nowUnix := time.Now().Unix()
	var updated int64
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		res, err := tx.Exec(`UPDATE deermate_proactive_inbox SET state='read', updated_at=? WHERE owner=? AND state='unread'`, nowUnix, owner)
		if err != nil {
			return err
		}
		updated, _ = res.RowsAffected()
		return nil
	})
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"marked_read": updated, "unread_count": 0})
}

func (s *Server) notificationPrefsGet(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	prefs, err := readNotificationPrefs(s.Store.DB, owner)
	if err != nil {
		storeError(w, err)
		return
	}
	loc, tz := ownerLocation(s.Store.DB, owner)
	active, release := quietWindow(prefs, time.Now(), loc)
	respond(w, 200, map[string]any{
		"preferences":           prefs,
		"timezone":              tz,
		"quiet_mode_active":     active,
		"next_quiet_release_at": release,
	})
}

func (s *Server) notificationPrefsPatch(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	var body struct {
		QuietHoursEnabled      *bool   `json:"quiet_hours_enabled"`
		QuietStartLocal        *string `json:"quiet_start_local"`
		QuietEndLocal          *string `json:"quiet_end_local"`
		AllowUrgentDuringQuiet *bool   `json:"allow_urgent_during_quiet"`
		DailyProactiveCap      *int    `json:"daily_proactive_cap"`
		DigestEnabled          *bool   `json:"digest_enabled"`
		DigestHourLocal        *int    `json:"digest_hour_local"`
		ExpectedRevision       *int64  `json:"expected_revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	var saved NotificationPrefs
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		cur, err := readNotificationPrefs(tx, owner)
		if err != nil {
			return err
		}
		if body.ExpectedRevision != nil && *body.ExpectedRevision != cur.Revision {
			return ErrConflict
		}
		if body.QuietHoursEnabled != nil {
			cur.QuietHoursEnabled = *body.QuietHoursEnabled
		}
		if body.QuietStartLocal != nil {
			if _, _, ok := parseHHMM(*body.QuietStartLocal); !ok {
				return fmt.Errorf("%w: invalid quiet_start_local", ErrCredentials)
			}
			cur.QuietStartLocal = strings.TrimSpace(*body.QuietStartLocal)
		}
		if body.QuietEndLocal != nil {
			if _, _, ok := parseHHMM(*body.QuietEndLocal); !ok {
				return fmt.Errorf("%w: invalid quiet_end_local", ErrCredentials)
			}
			cur.QuietEndLocal = strings.TrimSpace(*body.QuietEndLocal)
		}
		if body.AllowUrgentDuringQuiet != nil {
			cur.AllowUrgentDuringQuiet = *body.AllowUrgentDuringQuiet
		}
		if body.DailyProactiveCap != nil {
			if *body.DailyProactiveCap < 1 || *body.DailyProactiveCap > maxDailyProactiveCap {
				return fmt.Errorf("%w: daily_proactive_cap out of range", ErrCredentials)
			}
			cur.DailyProactiveCap = *body.DailyProactiveCap
		}
		if body.DigestEnabled != nil {
			cur.DigestEnabled = *body.DigestEnabled
		}
		if body.DigestHourLocal != nil {
			if *body.DigestHourLocal < 0 || *body.DigestHourLocal > 23 {
				return fmt.Errorf("%w: digest_hour_local out of range", ErrCredentials)
			}
			cur.DigestHourLocal = *body.DigestHourLocal
		}
		cur.Revision++
		cur.UpdatedAt = time.Now().Unix()
		_, err = tx.Exec(`INSERT INTO deermate_notification_prefs
			(owner,quiet_hours_enabled,quiet_start_local,quiet_end_local,allow_urgent_during_quiet,daily_proactive_cap,digest_enabled,digest_hour_local,revision,updated_at)
			VALUES(?,?,?,?,?,?,?,?,?,?)
			ON CONFLICT(owner) DO UPDATE SET
				quiet_hours_enabled=excluded.quiet_hours_enabled,
				quiet_start_local=excluded.quiet_start_local,
				quiet_end_local=excluded.quiet_end_local,
				allow_urgent_during_quiet=excluded.allow_urgent_during_quiet,
				daily_proactive_cap=excluded.daily_proactive_cap,
				digest_enabled=excluded.digest_enabled,
				digest_hour_local=excluded.digest_hour_local,
				revision=excluded.revision,
				updated_at=excluded.updated_at`,
			owner, boolInt(cur.QuietHoursEnabled), cur.QuietStartLocal, cur.QuietEndLocal,
			boolInt(cur.AllowUrgentDuringQuiet), cur.DailyProactiveCap,
			boolInt(cur.DigestEnabled), cur.DigestHourLocal, cur.Revision, cur.UpdatedAt,
		)
		if err != nil {
			return err
		}
		saved = cur
		return nil
	})
	if err != nil {
		if errors.Is(err, ErrCredentials) {
			fail(w, 422, "invalid_input", "Check quiet hours format (HH:MM) and cap limits")
			return
		}
		storeError(w, err)
		return
	}
	loc, tz := ownerLocation(s.Store.DB, owner)
	active, release := quietWindow(saved, time.Now(), loc)
	respond(w, 200, map[string]any{
		"preferences":           saved,
		"timezone":              tz,
		"quiet_mode_active":     active,
		"next_quiet_release_at": release,
	})
}

func boolInt(b bool) int {
	if b {
		return 1
	}
	return 0
}
