package controlplane

import (
	"context"
	"database/sql"
	"time"
)

const delegationDefaultTimeoutSec = 1800

// EvaluateDefaultContinue deterministically determines whether a pending
// decision is eligible for automatic timeout continuation (FR-DL-07, AC-DL-08).
// Write, outbound, budget-exceeding, user-held, and non-choice decisions are
// strictly disallowed.
func EvaluateDefaultContinue(
	decisionKind string,
	remainingSteps []DelegationStep,
	brief DelegationBrief,
	dailyRemainingBudget int,
	userHeld bool,
) (bool, string) {
	if decisionKind != "choice" {
		return false, "non_choice_decision"
	}
	if userHeld {
		return false, "user_held"
	}
	if brief.HasOutbound {
		return false, "has_outbound"
	}
	totalCalls := 0
	for _, st := range remainingSteps {
		if st.AccessMode != "read_only" {
			return false, "non_readonly_step"
		}
		calls := st.EstimatedCalls
		if calls <= 0 {
			calls = 1
		}
		totalCalls += calls
	}
	if totalCalls > brief.EstimatedCalls {
		return false, "exceeds_brief_budget"
	}
	if totalCalls > dailyRemainingBudget {
		return false, "exceeds_daily_budget"
	}
	return true, ""
}

func (s *Server) delegationDailyRemainingBudget(q memoryReader, owner string, now time.Time) int {
	modelUsed, _ := s.triggerBudgetToday(q, owner, now)
	rem := triggerDailyModelLimit - modelUsed
	if rem < 0 {
		return 0
	}
	return rem
}

// ApplyDeliverableTrustRules sanitizes sources (forcing untrusted_reference on
// every external reference) and enforces AC-DL-11: VerifiedByDeerMate is ONLY
// true when backed by DeerMate's independent verification result.
func ApplyDeliverableTrustRules(d *DelegationDeliverable, independentVerification *DelegationValidation) {
	d.Sources = SanitizeDeliverableSources(d.Sources)
	if independentVerification != nil && independentVerification.VerifiedByDeerMate {
		v := *independentVerification
		d.Validation = &v
		return
	}
	if d.Validation != nil {
		d.Validation.VerifiedByDeerMate = false
		if d.Validation.Status == "passed" || d.Validation.Status == "failed" || d.Validation.Status == "" {
			d.Validation.Status = "not_checked"
		}
	}
}

func collectRemainingSteps(steps []DelegationStep) []DelegationStep {
	out := []DelegationStep{}
	for _, st := range steps {
		if st.State == "pending" || st.State == "queued" {
			out = append(out, st)
		}
	}
	return out
}

// ProcessDelegationTimeouts enforces quiet-hours pause/full-restart semantics
// (§8.2) and executes eligible read-only timeout continuations (FR-DL-07).
// It never runs under RestoreQuarantine and never auto-adopts deliverables.
func (s *Server) ProcessDelegationTimeouts(ctx context.Context, now time.Time) (int, error) {
	if s.cfg.RestoreQuarantine {
		return 0, nil
	}
	type pendingRef struct {
		id     string
		itemID string
		owner  string
	}
	rows, err := s.Store.DB.QueryContext(
		ctx,
		"SELECT id, item_id, owner FROM deermate_delegation_decisions WHERE state='pending' AND kind='choice' ORDER BY created_at ASC, id ASC LIMIT 200",
	)
	if err != nil {
		return 0, err
	}
	refs := []pendingRef{}
	for rows.Next() {
		var ref pendingRef
		if scanErr := rows.Scan(&ref.id, &ref.itemID, &ref.owner); scanErr == nil {
			refs = append(refs, ref)
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return 0, err
	}
	rows.Close()

	nowUnix := now.Unix()
	processed := 0
	for _, ref := range refs {
		didFire := false
		txErr := s.Store.workTransaction(ctx, func(tx *sql.Tx) error {
			item, err := s.loadDelegationItemByID(tx, ref.owner, ref.itemID)
			if err != nil {
				return nil
			}
			if item.BriefStatus == delegationBriefAbandoned || item.StopRequestedAt > 0 || item.StopConfirmedAt > 0 || item.Delivery.AdoptedAt > 0 {
				return nil
			}
			d, err := scanDelegationDecision(tx.QueryRow(
				"SELECT "+delegationDecisionColumns+" FROM deermate_delegation_decisions WHERE owner=? AND id=?",
				ref.owner, ref.id,
			))
			if err != nil || d.State != "pending" || d.Kind != "choice" {
				return nil
			}
			prefs, prefErr := readNotificationPrefs(tx, ref.owner)
			if prefErr != nil {
				return prefErr
			}
			loc, _ := ownerLocation(tx, ref.owner)
			inQuiet, _ := quietWindow(prefs, now, loc)

			remaining := collectRemainingSteps(item.Steps)
			budget := s.delegationDailyRemainingBudget(tx, ref.owner, now)
			allow, reason := EvaluateDefaultContinue(d.Kind, remaining, item.Brief, budget, d.UserHeld)
			if !allow {
				if d.AllowDefaultContinue || d.DefaultDisallowReason != reason || d.DeadlineAt != 0 || d.QuietPaused {
					_, err = tx.Exec(
						`UPDATE deermate_delegation_decisions
						 SET allow_default_continue=0, default_disallow_reason=?, deadline_at=0, quiet_paused=0, revision=revision+1, updated_at=?
						 WHERE owner=? AND id=? AND state='pending'`,
						reason, nowUnix, ref.owner, d.ID,
					)
					return err
				}
				return nil
			}

			// Quiet hours: pause countdown while inside quiet window.
			if inQuiet {
				if !d.QuietPaused || d.DeadlineAt != 0 {
					_, err = tx.Exec(
						`UPDATE deermate_delegation_decisions
						 SET quiet_paused=1, deadline_at=0, revision=revision+1, updated_at=?
						 WHERE owner=? AND id=? AND state='pending'`,
						nowUnix, ref.owner, d.ID,
					)
					return err
				}
				return nil
			}

			// Exiting quiet hours: restart full countdown from scratch (NOT remaining time).
			if d.QuietPaused {
				sec := d.TimeoutSec
				if sec <= 0 {
					sec = delegationDefaultTimeoutSec
				}
				newDeadline := nowUnix + int64(sec)
				_, err = tx.Exec(
					`UPDATE deermate_delegation_decisions
					 SET quiet_paused=0, deadline_at=?, revision=revision+1, updated_at=?
					 WHERE owner=? AND id=? AND state='pending'`,
					newDeadline, nowUnix, ref.owner, d.ID,
				)
				return err
			}

			// Outside quiet hours and deadline expired: proceed with recommended read-only option.
			if d.DeadlineAt > 0 && nowUnix >= d.DeadlineAt {
				choiceKey := d.RecommendedKey
				if choiceKey == "" && len(d.Options) > 0 {
					choiceKey = d.Options[0].Key
				}
				if choiceKey == "" {
					return nil
				}
				if _, err := tx.Exec(
					`UPDATE deermate_delegation_decisions
					 SET state='defaulted', chosen_key=?, chosen_by='timeout_default',
					     allow_default_continue=1, default_disallow_reason='', quiet_paused=0,
					     revision=revision+1, updated_at=?
					 WHERE owner=? AND id=? AND state='pending'`,
					choiceKey, nowUnix, ref.owner, d.ID,
				); err != nil {
					return err
				}
				stepSummary := "按建议 " + choiceKey + " 继续完成（只读）"
				for i := range item.Steps {
					st := &item.Steps[i]
					if st.State == "pending" || st.State == "queued" || st.State == "running" {
						st.State = "completed"
						if st.Summary == "" {
							st.Summary = stepSummary
						}
						if _, err := tx.Exec(
							`UPDATE deermate_delegation_steps
							 SET state='completed', summary=?, revision=revision+1, updated_at=?
							 WHERE owner=? AND id=?`,
							st.Summary, nowUnix, ref.owner, st.ID,
						); err != nil {
							return err
						}
					}
				}
				item.Delivery.Template = item.Template
				item.Delivery.DefaultedWithoutConfirmation = true
				item.Delivery.DefaultedChoice = choiceKey
				if item.Delivery.Conclusion == "" {
					item.Delivery.Conclusion = "按建议 " + choiceKey + " 整理完成（未经你确认）"
				}
				item.Delivery.AdoptedAt = 0 // Never auto-adopt defaulted results.
				ApplyDeliverableTrustRules(&item.Delivery, item.Delivery.Validation)
				for i := range item.Decisions {
					if item.Decisions[i].ID == d.ID {
						item.Decisions[i].State = "defaulted"
						item.Decisions[i].ChosenKey = choiceKey
						item.Decisions[i].ChosenBy = "timeout_default"
						item.Decisions[i].QuietPaused = false
					}
				}
				item.ItemState, item.NeedsReason = DeriveItemState(
					item.BriefStatus, item.StopRequestedAt, item.StopConfirmedAt, item.Delivery.AdoptedAt,
					item.Steps, item.Decisions, nil,
				)
				if err := saveDelegationItemStateTx(tx, &item, nowUnix); err != nil {
					return err
				}
				if err := auditTx(tx, ref.owner, "delegation.decision.defaulted", d.ID); err != nil {
					return err
				}
				didFire = true
			}
			return nil
		})
		if txErr != nil {
			return processed, txErr
		}
		if didFire {
			processed++
		}
	}
	return processed, nil
}

// RunDelegationQueue periodically evaluates quiet-hours pauses and eligible
// default-continue deadlines. Immediately exits when RestoreQuarantine is active.
func (s *Server) RunDelegationQueue(ctx context.Context) {
	if s.cfg.RestoreQuarantine {
		return
	}
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			_, _ = s.ProcessDelegationTimeouts(ctx, now)
		}
	}
}
