package controlplane

import (
	"context"
	"net/http"
	"sort"
	"time"
)

type AttentionQueueItem struct {
	ID                   string                     `json:"id"`
	Kind                 string                     `json:"kind"` // decide | approve | answer | outcome_unknown | step_failed | stop_requested | lease_expiring
	Title                string                     `json:"title"`
	Summary              string                     `json:"summary"`
	Consequence          string                     `json:"consequence"`
	ItemID               string                     `json:"item_id,omitempty"`
	ItemTitle            string                     `json:"item_title,omitempty"`
	Template             string                     `json:"template,omitempty"`
	StepID               string                     `json:"step_id,omitempty"`
	DecisionID           string                     `json:"decision_id,omitempty"`
	InboxItemID          string                     `json:"inbox_item_id,omitempty"`
	DeadlineAt           int64                      `json:"deadline_at,omitempty"`
	QuietPaused          bool                       `json:"quiet_paused,omitempty"`
	AllowDefaultContinue bool                       `json:"allow_default_continue,omitempty"`
	RecommendedKey       string                     `json:"recommended_key,omitempty"`
	ExecutorVisible      bool                       `json:"executor_visible,omitempty"`
	AdapterID            string                     `json:"adapter_id,omitempty"`
	DeviceName           string                     `json:"device_name,omitempty"`
	AccessMode           string                     `json:"access_mode,omitempty"`
	Options              []DelegationDecisionOption `json:"options,omitempty"`
	PolicyDecision       *PolicyDecision            `json:"policy_decision,omitempty"`
	CreatedAt            int64                      `json:"created_at"`
}

type AttentionSummary struct {
	Count              int   `json:"count"`
	QuietModeActive    bool  `json:"quiet_mode_active"`
	NextQuietReleaseAt int64 `json:"next_quiet_release_at"`
}

// buildAttentionQueue builds the single source-of-truth "需要你" queue shared by
// the Mate home board, item details, bell drawer, and workspace snapshot (FR-DL-06, AC-DL-06).
func (s *Server) buildAttentionQueue(ctx context.Context, owner string, now time.Time) ([]AttentionQueueItem, AttentionSummary, string, error) {
	summary := AttentionSummary{}
	prefs, err := readNotificationPrefs(s.Store.DB, owner)
	if err != nil {
		return nil, summary, "UTC", err
	}
	loc, tz := ownerLocation(s.Store.DB, owner)
	summary.QuietModeActive, summary.NextQuietReleaseAt = quietWindow(prefs, now, loc)

	_, _ = s.Store.ExpirePendingPolicyDecisions(ctx, now)

	itemsMap := map[string]DelegationItem{}
	itemRows, err := s.Store.DB.QueryContext(
		ctx,
		"SELECT "+delegationItemColumns+" FROM deermate_delegation_items WHERE owner=? LIMIT 100",
		owner,
	)
	if err != nil {
		return nil, summary, tz, err
	}
	for itemRows.Next() {
		it, scanErr := scanDelegationItem(itemRows)
		if scanErr == nil {
			itemsMap[it.ID] = it
		}
	}
	itemRows.Close()

	queue := []AttentionQueueItem{}

	// 1 & 3. Pending delegation decisions (choice = decide, question = answer)
	decRows, err := s.Store.DB.QueryContext(
		ctx,
		"SELECT "+delegationDecisionColumns+" FROM deermate_delegation_decisions WHERE owner=? AND state='pending' ORDER BY created_at DESC LIMIT 50",
		owner,
	)
	if err == nil {
		for decRows.Next() {
			d, scanErr := scanDelegationDecision(decRows)
			if scanErr != nil {
				continue
			}
			it, ok := itemsMap[d.ItemID]
			if !ok || it.BriefStatus == delegationBriefAbandoned || it.StopConfirmedAt > 0 || it.Delivery.AdoptedAt > 0 {
				continue
			}
			kind := "answer"
			consequence := "等待你的回复后继续执行"
			if d.Kind == "choice" {
				kind = "decide"
				if d.QuietPaused {
					consequence = "免打扰中，倒计时已暂停；结束后重新计时"
				} else if d.AllowDefaultContinue && d.DeadlineAt > 0 {
					consequence = "超时未回复，Mate 将按建议继续（只读，不外发）"
				} else {
					consequence = "不会自动继续，等你拍板"
				}
			}
			queue = append(queue, AttentionQueueItem{
				ID:                   "dec:" + d.ID,
				Kind:                 kind,
				Title:                d.Title,
				Summary:              d.Prompt,
				Consequence:          consequence,
				ItemID:               d.ItemID,
				ItemTitle:            it.Title,
				Template:             it.Template,
				StepID:               d.StepID,
				DecisionID:           d.ID,
				DeadlineAt:           d.DeadlineAt,
				QuietPaused:          d.QuietPaused,
				AllowDefaultContinue: d.AllowDefaultContinue,
				RecommendedKey:       d.RecommendedKey,
				ExecutorVisible:      true,
				Options:              d.Options,
				CreatedAt:            d.CreatedAt,
			})
		}
		decRows.Close()
	}

	// 2 & 4a. Policy gate pending_approval and outcome_unknown
	pdRows, err := s.Store.DB.QueryContext(
		ctx,
		"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE owner=? AND state IN ('pending_approval','outcome_unknown') ORDER BY created DESC LIMIT 50",
		owner,
	)
	policyOpSet := map[string]bool{}
	if err == nil {
		for pdRows.Next() {
			pd, scanErr := scanPolicyDecision(pdRows)
			if scanErr != nil {
				continue
			}
			pdCopy := pd
			policyOpSet[pd.OperationID] = true
			kind := "approve"
			consequence := "过期后视为拒绝，不会外发"
			title := pd.Intent.Title
			if title == "" {
				title = pd.Intent.Target
			}
			summaryText := pd.ActionKind + " · " + pd.Intent.Target
			if pd.State == "outcome_unknown" {
				kind = "outcome_unknown"
				consequence = "为避免重复执行，不会自动重试"
				summaryText = "不确定有没有执行成功，请核对原结果"
			}
			queue = append(queue, AttentionQueueItem{
				ID:              "pol:" + pd.OperationID,
				Kind:            kind,
				Title:           title,
				Summary:         summaryText,
				Consequence:     consequence,
				DeadlineAt:      pd.ExpiresAt,
				ExecutorVisible: true,
				AdapterID:       pd.Adapter,
				PolicyDecision:  &pdCopy,
				CreatedAt:       pd.CreatedAt,
			})
		}
		pdRows.Close()
	}

	// 4b & 5. Step failures, step outcome_unknown, and stop_requested awaiting confirmation
	stRows, err := s.Store.DB.QueryContext(
		ctx,
		"SELECT "+delegationStepColumns+" FROM deermate_delegation_steps WHERE owner=? AND state IN ('failed','outcome_unknown','cancel_requested') ORDER BY updated_at DESC LIMIT 50",
		owner,
	)
	if err == nil {
		for stRows.Next() {
			st, scanErr := scanDelegationStep(stRows)
			if scanErr != nil {
				continue
			}
			if st.State == "outcome_unknown" && st.PolicyOperationID != "" && policyOpSet[st.PolicyOperationID] {
				continue
			}
			it, ok := itemsMap[st.ItemID]
			if !ok || it.BriefStatus == delegationBriefAbandoned || it.StopConfirmedAt > 0 || it.Delivery.AdoptedAt > 0 {
				continue
			}
			kind := "step_failed"
			summaryText := st.ErrorMessage
			if summaryText == "" {
				summaryText = "这一步没能继续"
			}
			consequence := "依赖它的后续步骤会先停下"
			if st.State == "outcome_unknown" {
				kind = "outcome_unknown"
				consequence = "为避免重复执行，不会自动重试"
			} else if st.State == "cancel_requested" {
				kind = "stop_requested"
				summaryText = "已请求停止，等执行方确认"
				consequence = "确认前不能确定是否已停止"
			}
			queue = append(queue, AttentionQueueItem{
				ID:              "stp:" + st.ID,
				Kind:            kind,
				Title:           st.Title,
				Summary:         summaryText,
				Consequence:     consequence,
				ItemID:          st.ItemID,
				ItemTitle:       it.Title,
				Template:        it.Template,
				StepID:          st.ID,
				ExecutorVisible: true,
				AdapterID:       st.AdapterID,
				DeviceName:      st.DeviceName,
				AccessMode:      st.AccessMode,
				CreatedAt:       st.UpdatedAt,
			})
		}
		stRows.Close()
	}

	// 6. Expiring device leases from proactive inbox
	leaseRows, err := s.Store.DB.QueryContext(
		ctx,
		`SELECT id,owner,source_kind,source_ref_id,dedupe_fingerprint,priority,title,summary,evidence_json,suggested_action_json,state,snoozed_until,deliver_after,occurred_at,created_at,updated_at
		 FROM deermate_proactive_inbox
		 WHERE owner=? AND source_kind='lease_expiring' AND state IN ('unread','read')
		 ORDER BY occurred_at DESC LIMIT 20`,
		owner,
	)
	if err == nil {
		for leaseRows.Next() {
			inb, scanErr := scanInboxRow(leaseRows)
			if scanErr != nil {
				continue
			}
			queue = append(queue, AttentionQueueItem{
				ID:          "inb:" + inb.ID,
				Kind:        "lease_expiring",
				Title:       inb.Title,
				Summary:     inb.Summary,
				Consequence: "到期后无法在该设备上继续执行新步骤",
				InboxItemID: inb.ID,
				CreatedAt:   inb.OccurredAt,
			})
		}
		leaseRows.Close()
	}

	// Canonical sort per spec §7.2:
	// 1. Items with deadline_at > 0 (earliest deadline first)
	// 2. Outbound approvals & outcome_unknown
	// 3. Remaining by creation time descending
	sort.SliceStable(queue, func(i, j int) bool {
		a, b := queue[i], queue[j]
		aHasDeadline := a.DeadlineAt > 0
		bHasDeadline := b.DeadlineAt > 0
		if aHasDeadline != bHasDeadline {
			return aHasDeadline
		}
		if aHasDeadline && bHasDeadline && a.DeadlineAt != b.DeadlineAt {
			return a.DeadlineAt < b.DeadlineAt
		}
		rank := func(k string) int {
			switch k {
			case "approve", "outcome_unknown":
				return 0
			case "stop_requested":
				return 1
			case "step_failed":
				return 2
			case "decide":
				return 3
			case "answer":
				return 4
			default:
				return 5
			}
		}
		ra, rb := rank(a.Kind), rank(b.Kind)
		if ra != rb {
			return ra < rb
		}
		return a.CreatedAt > b.CreatedAt
	})

	summary.Count = len(queue)
	return queue, summary, tz, nil
}

func (s *Server) attentionQueueList(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	u := sessionOf(r).User
	now := time.Now()
	if u.Role != "admin" {
		summary := AttentionSummary{}
		prefs, _ := readNotificationPrefs(s.Store.DB, u.ID)
		loc, tz := ownerLocation(s.Store.DB, u.ID)
		summary.QuietModeActive, summary.NextQuietReleaseAt = quietWindow(prefs, now, loc)
		respond(w, 200, map[string]any{
			"items":                 []AttentionQueueItem{},
			"count":                 0,
			"quiet_mode_active":     summary.QuietModeActive,
			"next_quiet_release_at": summary.NextQuietReleaseAt,
			"timezone":              tz,
			"quarantined":           s.cfg.RestoreQuarantine,
			"checked_at":            now.Unix(),
		})
		return
	}
	items, summary, tz, err := s.buildAttentionQueue(r.Context(), u.ID, now)
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{
		"items":                 items,
		"count":                 summary.Count,
		"quiet_mode_active":     summary.QuietModeActive,
		"next_quiet_release_at": summary.NextQuietReleaseAt,
		"timezone":              tz,
		"quarantined":           s.cfg.RestoreQuarantine,
		"checked_at":            now.Unix(),
	})
}
