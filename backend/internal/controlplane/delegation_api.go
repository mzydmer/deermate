package controlplane

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

func (s *Server) delegationRoutes() {
	// Read endpoints allow signed-in owner/member inspection; mutations require admin/device owner via workAccess.
	s.mux.HandleFunc("GET /api/me/items", s.protected(false, s.delegationItemsList))
	s.mux.HandleFunc("GET /api/me/items/{id}", s.protected(false, s.delegationItemGet))
	s.mux.HandleFunc("GET /api/me/attention-queue", s.protected(false, s.attentionQueueList))

	s.mux.HandleFunc("POST /api/me/items/draft", s.protected(true, s.delegationDraftCreate))
	s.mux.HandleFunc("PATCH /api/me/items/{id}/brief", s.protected(true, s.delegationBriefPatch))
	s.mux.HandleFunc("POST /api/me/items/{id}/confirm", s.protected(true, s.delegationItemConfirm))
	s.mux.HandleFunc("POST /api/me/items/{id}/abandon", s.protected(true, s.delegationItemAbandon))
	s.mux.HandleFunc("POST /api/me/items/{id}/stop", s.protected(true, s.delegationItemStop))
	s.mux.HandleFunc("POST /api/me/items/{id}/confirm-stop", s.protected(true, s.delegationItemConfirmStop))
	s.mux.HandleFunc("POST /api/me/items/{id}/steps/{stepId}/recover", s.protected(true, s.delegationStepRecover))
	s.mux.HandleFunc("POST /api/me/items/{id}/decisions/{decId}/choose", s.protected(true, s.delegationDecisionChoose))
	s.mux.HandleFunc("POST /api/me/items/{id}/decisions/{decId}/hold", s.protected(true, s.delegationDecisionHold))
	s.mux.HandleFunc("PATCH /api/me/items/{id}/decisions/{decId}/deadline", s.protected(true, s.delegationDecisionDeadline))
	s.mux.HandleFunc("POST /api/me/items/{id}/adopt", s.protected(true, s.delegationItemAdopt))
	s.mux.HandleFunc("POST /api/me/items/{id}/unadopt", s.protected(true, s.delegationItemUnadopt))
	s.mux.HandleFunc("POST /api/me/items/{id}/revise", s.protected(true, s.delegationItemRevise))
}

func (s *Server) loadDelegationItemByID(q delegationReader, owner, id string) (DelegationItem, error) {
	item, err := scanDelegationItem(q.QueryRow(
		"SELECT "+delegationItemColumns+" FROM deermate_delegation_items WHERE owner=? AND id=?",
		owner, id,
	))
	if err != nil {
		return item, err
	}
	if err := loadItemChildrenTx(q, owner, &item, s.cfg.RestoreQuarantine); err != nil {
		return item, err
	}
	return item, nil
}

func (s *Server) delegationItemsList(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	u := sessionOf(r).User
	if u.Role != "admin" {
		respond(w, 200, map[string]any{"items": []DelegationItem{}, "ended_count": 0, "quarantined": s.cfg.RestoreQuarantine})
		return
	}
	owner := u.ID
	stateFilter := strings.TrimSpace(r.URL.Query().Get("state"))
	if stateFilter != "" && stateFilter != delegationStatePreparing && stateFilter != delegationStateRunning &&
		stateFilter != delegationStateNeedsYou && stateFilter != delegationStateDelivered && stateFilter != delegationStateEnded {
		fail(w, 422, "invalid_input", "Unsupported item state filter")
		return
	}
	rows, err := s.Store.DB.QueryContext(
		r.Context(),
		"SELECT "+delegationItemColumns+" FROM deermate_delegation_items WHERE owner=? ORDER BY updated_at DESC, id DESC LIMIT ?",
		owner, delegationMaxItems,
	)
	if err != nil {
		storeError(w, err)
		return
	}
	items := []DelegationItem{}
	for rows.Next() {
		item, scanErr := scanDelegationItem(rows)
		if scanErr != nil {
			rows.Close()
			storeError(w, scanErr)
			return
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		storeError(w, err)
		return
	}
	rows.Close()

	filtered := make([]DelegationItem, 0, len(items))
	endedCount := 0
	for i := range items {
		if err := loadItemChildrenTx(s.Store.DB, owner, &items[i], s.cfg.RestoreQuarantine); err != nil {
			storeError(w, err)
			return
		}
		if items[i].ItemState == delegationStateEnded {
			endedCount++
		}
		if stateFilter == "" || items[i].ItemState == stateFilter {
			filtered = append(filtered, items[i])
		}
	}
	respond(w, 200, map[string]any{
		"items":       filtered,
		"ended_count": endedCount,
		"quarantined": s.cfg.RestoreQuarantine,
	})
}

func (s *Server) delegationItemGet(w http.ResponseWriter, r *http.Request) {
	if !personalAccess(w, r) {
		return
	}
	u := sessionOf(r).User
	if u.Role != "admin" {
		fail(w, 404, "not_found", "Record not found")
		return
	}
	item, err := s.loadDelegationItemByID(s.Store.DB, u.ID, strings.TrimSpace(r.PathValue("id")))
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": item})
}

func (s *Server) delegationDraftCreate(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	var body struct {
		Goal             string `json:"goal"`
		Title            string `json:"title"`
		Template         string `json:"template"`
		SourceThreadID   string `json:"source_thread_id"`
		ExplicitExecutor string `json:"explicit_executor"`
		OperationID      string `json:"operation_id"`
	}
	if !decode(w, r, &body) {
		return
	}
	goal := strings.TrimSpace(body.Goal)
	if goal == "" || len(goal) > 4000 || strings.ContainsRune(goal, '\x00') {
		fail(w, 422, "invalid_input", "Goal must be 1..4000 characters")
		return
	}
	owner := sessionOf(r).User.ID
	threadID := strings.TrimSpace(body.SourceThreadID)
	if threadID != "" {
		var mode string
		err := s.Store.DB.QueryRowContext(
			r.Context(),
			"SELECT mode FROM deermate_topic_memory WHERE owner=? AND thread_id=?",
			owner, threadID,
		).Scan(&mode)
		if err == nil && mode == "temporary" {
			fail(w, 403, "temporary_topic_forbidden", "Temporary chats cannot create delegation items")
			return
		}
	}
	opID := strings.TrimSpace(body.OperationID)
	if opID != "" && !workOperationID.MatchString(opID) {
		fail(w, 422, "invalid_input", "Invalid operation_id")
		return
	}

	adapters, _ := s.loadOwnerAdapters(r.Context(), owner)
	tpl, brief, steps := BuildDefaultBrief(goal, body.Template, body.ExplicitExecutor, adapters)
	title := safeWorkText(strings.TrimSpace(body.Title), 120)
	if title == "" {
		title = shortItemTitle(goal)
	}

	var created DelegationItem
	nowUnix := time.Now().Unix()
	reqHash := workHash([]any{goal, title, tpl, threadID, strings.TrimSpace(body.ExplicitExecutor)})
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		if opID != "" {
			if targetID, savedHash, found, err := lookupDelegationOpTx(tx, owner, "draft", opID); err != nil {
				return err
			} else if found {
				if savedHash != reqHash {
					return ErrConflict
				}
				loaded, loadErr := s.loadDelegationItemByID(tx, owner, targetID)
				if loadErr != nil {
					return loadErr
				}
				created = loaded
				return nil
			}
		}
		itemID := delegationID("itm")
		briefBytes, _ := json.Marshal(brief)
		deliveryBytes, _ := json.Marshal(DelegationDeliverable{Template: tpl})
		if _, err := tx.Exec(
			`INSERT INTO deermate_delegation_items
			 (id,owner,source_thread_id,parent_item_id,template,title,goal,brief_status,item_state,needs_reason,brief_json,delivery_json,stop_requested_at,stop_confirmed_at,revision,created_at,updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0,0,1,?,?)`,
			itemID, owner, threadID, "", tpl, title, goal, delegationBriefDraft, delegationStatePreparing, "",
			string(briefBytes), string(deliveryBytes), nowUnix, nowUnix,
		); err != nil {
			return err
		}
		for i := range steps {
			steps[i].ItemID = itemID
			steps[i].Owner = owner
			steps[i].Revision = 1
			steps[i].CreatedAt = nowUnix
			steps[i].UpdatedAt = nowUnix
			if err := insertDelegationStepTx(tx, steps[i]); err != nil {
				return err
			}
		}
		if opID != "" {
			if err := recordDelegationOpTx(tx, owner, "draft", opID, itemID, reqHash, nowUnix); err != nil {
				return err
			}
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, itemID)
		if loadErr != nil {
			return loadErr
		}
		created = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": created})
}

type briefStepPatch struct {
	ID             string `json:"id"`
	Title          string `json:"title"`
	Kind           string `json:"kind"`
	AccessMode     string `json:"access_mode"`
	EstimatedCalls int    `json:"estimated_calls"`
	AdapterID      string `json:"adapter_id"`
	DeviceID       string `json:"device_id"`
	DeviceName     string `json:"device_name"`
	ProjectID      string `json:"project_id"`
	GrantID        string `json:"grant_id"`
	WaitForDevice  bool   `json:"wait_for_device"`
}

func validStepKind(kind string) bool {
	switch kind {
	case "research", "repo_read", "synthesize", "code_write", "verify", "outbound":
		return true
	}
	return false
}

func validStepAccessMode(mode string) bool {
	switch mode {
	case "read_only", "write_worktree", "outbound":
		return true
	}
	return false
}

func (s *Server) delegationBriefPatch(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	var body struct {
		ExpectedRevision int64                  `json:"expected_revision"`
		Title            *string                `json:"title"`
		Goal             *string                `json:"goal"`
		DeliverableDesc  *string                `json:"deliverable_desc"`
		PermissionSum    *string                `json:"permission_summary"`
		WhenToAsk        *string                `json:"when_to_ask"`
		EstimatedMinutes *int                   `json:"estimated_minutes"`
		EstimatedCalls   *int                   `json:"estimated_calls"`
		Assumptions      []string               `json:"assumptions"`
		ExplicitExecutor *string                `json:"explicit_executor"`
		Questions        []DelegationQuestion   `json:"questions"`
		ApplyDefaults    bool                   `json:"apply_defaults"`
		Answers          map[string]string      `json:"answers"`
		Steps            []briefStepPatch       `json:"steps"`
	}
	if !decode(w, r, &body) {
		return
	}
	var updated DelegationItem
	nowUnix := time.Now().Unix()
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		item, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if item.BriefStatus != delegationBriefDraft {
			return ErrConflict
		}
		if body.ExpectedRevision > 0 && item.Revision != body.ExpectedRevision {
			return ErrConflict
		}
		if body.Title != nil {
			t := safeWorkText(strings.TrimSpace(*body.Title), 120)
			if t == "" {
				return ErrCredentials
			}
			item.Title = t
		}
		if body.Goal != nil {
			g := safeWorkText(strings.TrimSpace(*body.Goal), 4000)
			if g == "" {
				return ErrCredentials
			}
			item.Goal = g
			item.Brief.Goal = safeWorkText(g, 240)
		}
		if body.DeliverableDesc != nil {
			item.Brief.DeliverableDesc = safeWorkText(strings.TrimSpace(*body.DeliverableDesc), 240)
		}
		if body.PermissionSum != nil {
			item.Brief.PermissionSummary = safeWorkText(strings.TrimSpace(*body.PermissionSum), 240)
		}
		if body.WhenToAsk != nil {
			item.Brief.WhenToAsk = safeWorkText(strings.TrimSpace(*body.WhenToAsk), 240)
		}
		if body.EstimatedMinutes != nil && *body.EstimatedMinutes >= 1 && *body.EstimatedMinutes <= 240 {
			item.Brief.EstimatedMinutes = *body.EstimatedMinutes
		}
		if body.EstimatedCalls != nil && *body.EstimatedCalls >= 1 && *body.EstimatedCalls <= 30 {
			item.Brief.EstimatedCalls = *body.EstimatedCalls
		}
		if body.Assumptions != nil {
			clean := make([]string, 0, len(body.Assumptions))
			for _, a := range body.Assumptions {
				if trimmed := safeWorkText(strings.TrimSpace(a), 200); trimmed != "" {
					clean = append(clean, trimmed)
				}
			}
			item.Brief.Assumptions = clean
		}
		if body.ExplicitExecutor != nil {
			item.Brief.ExplicitExecutor = safeWorkText(strings.TrimSpace(*body.ExplicitExecutor), 80)
		}
		if body.Questions != nil {
			normalized, qErr := NormalizeBriefQuestions(body.Questions)
			if qErr != nil {
				return qErr
			}
			item.Brief.Questions = normalized
		}
		if body.ApplyDefaults {
			for i := range item.Brief.Questions {
				item.Brief.Questions[i].AnswerKey = item.Brief.Questions[i].DefaultKey
			}
		}
		if body.Answers != nil {
			for i := range item.Brief.Questions {
				if ans, ok := body.Answers[item.Brief.Questions[i].ID]; ok {
					valid := false
					for _, opt := range item.Brief.Questions[i].Options {
						if opt.Key == ans {
							valid = true
							break
						}
					}
					if !valid {
						return ErrCredentials
					}
					item.Brief.Questions[i].AnswerKey = ans
				}
			}
		}
		if body.Steps != nil {
			if len(body.Steps) == 0 || len(body.Steps) > delegationMaxSteps {
				return ErrCredentials
			}
			if _, err := tx.Exec("DELETE FROM deermate_delegation_steps WHERE owner=? AND item_id=?", owner, item.ID); err != nil {
				return err
			}
			nextSteps := make([]DelegationStep, 0, len(body.Steps))
			for idx, sp := range body.Steps {
				title := safeWorkText(strings.TrimSpace(sp.Title), 160)
				kind := strings.TrimSpace(sp.Kind)
				if kind == "" {
					kind = "research"
				}
				accessMode := strings.TrimSpace(sp.AccessMode)
				if accessMode == "" {
					accessMode = "read_only"
				}
				if title == "" || !validStepKind(kind) || !validStepAccessMode(accessMode) {
					return ErrCredentials
				}
				calls := sp.EstimatedCalls
				if calls < 1 {
					calls = 1
				}
				if calls > 10 {
					calls = 10
				}
				stID := strings.TrimSpace(sp.ID)
				if stID == "" || !workOperationID.MatchString(stID) {
					stID = delegationID("stp")
				}
				st := DelegationStep{
					ID:             stID,
					ItemID:         item.ID,
					Owner:          owner,
					Seq:            idx + 1,
					Title:          title,
					Kind:           kind,
					AccessMode:     accessMode,
					EstimatedCalls: calls,
					AdapterID:      strings.TrimSpace(sp.AdapterID),
					DeviceID:       strings.TrimSpace(sp.DeviceID),
					DeviceName:     safeWorkText(strings.TrimSpace(sp.DeviceName), 80),
					ProjectID:      strings.TrimSpace(sp.ProjectID),
					GrantID:        strings.TrimSpace(sp.GrantID),
					State:          "pending",
					WaitForDevice:  sp.WaitForDevice,
					Revision:       1,
					CreatedAt:      nowUnix,
					UpdatedAt:      nowUnix,
				}
				if err := insertDelegationStepTx(tx, st); err != nil {
					return err
				}
				nextSteps = append(nextSteps, st)
			}
			recomputeBriefFlags(&item.Brief, nextSteps)
		}
		item.Brief.AdmissionError = ""
		if err := saveDelegationItemStateTx(tx, &item, nowUnix); err != nil {
			return err
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
		if loadErr != nil {
			return loadErr
		}
		updated = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": updated})
}

func stepRequiredCapabilities(st DelegationStep) []string {
	switch st.Kind {
	case "research", "synthesize":
		return []string{"web.read"}
	case "repo_read", "verify":
		return []string{"code.read"}
	case "code_write":
		return []string{"code.read", "code.write.worktree"}
	case "outbound":
		return []string{"code.read"}
	default:
		return []string{"code.read"}
	}
}

func (s *Server) delegationItemConfirm(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	var body struct {
		OperationID      string `json:"operation_id"`
		ExpectedRevision int64  `json:"expected_revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	if !workOperationID.MatchString(strings.TrimSpace(body.OperationID)) {
		fail(w, 422, "invalid_input", "Valid operation_id is required")
		return
	}
	opID := strings.TrimSpace(body.OperationID)
	reqHash := workHash([]any{"confirm", itemID})
	adapters, _ := s.loadOwnerAdapters(r.Context(), owner)
	candidates := make([]AdapterCandidate, 0, len(adapters))
	for _, a := range adapters {
		candidates = append(candidates, AdapterCandidate{
			DeviceID:     a.DeviceID,
			DeviceName:   a.DeviceName,
			DeviceOnline: a.DeviceOnline,
			GrantValid:   a.GrantValid,
			Enabled:      a.Enabled,
			Health:       a.Health,
			IsDefault:    a.IsDefault,
			Manifest:     a.Manifest,
		})
	}

	var result DelegationItem
	var admissionRejectedMsg string
	nowUnix := time.Now().Unix()

	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		if targetID, savedHash, found, err := lookupDelegationOpTx(tx, owner, "confirm", opID); err != nil {
			return err
		} else if found {
			if savedHash != reqHash || targetID != itemID {
				return ErrConflict
			}
			loaded, loadErr := s.loadDelegationItemByID(tx, owner, itemID)
			if loadErr != nil {
				return loadErr
			}
			result = loaded
			return nil
		}

		item, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if item.BriefStatus != delegationBriefDraft {
			return ErrConflict
		}
		if body.ExpectedRevision > 0 && item.Revision != body.ExpectedRevision {
			return ErrConflict
		}

		// Run deterministic Go admission per step before changing brief_status.
		admittedSteps := make([]DelegationStep, len(item.Steps))
		copy(admittedSteps, item.Steps)
		for i := range admittedSteps {
			st := &admittedSteps[i]
			if (st.Kind == "research" || st.Kind == "synthesize") && st.AccessMode == "read_only" {
				if st.AdapterID == "" {
					st.AdapterID = "research"
				}
				if st.DeviceName == "" {
					st.DeviceName = "云端"
				}
				continue
			}
			if st.AdapterID == "research" && st.AccessMode == "read_only" {
				if st.DeviceName == "" {
					st.DeviceName = "云端"
				}
				continue
			}
			if st.WaitForDevice {
				continue
			}
			decision := AdmitAgentDispatch(DispatchRequest{
				ThreadID:     item.SourceThreadID,
				Goal:         st.Title,
				Capabilities: stepRequiredCapabilities(*st),
				Prefer:       st.AdapterID,
			}, candidates)
			if !decision.Admitted || decision.Chosen == nil {
				admissionRejectedMsg = "步骤「" + st.Title + "」没有可用的在线执行环境：" + decision.Message
				item.Brief.AdmissionError = admissionRejectedMsg
				if saveErr := saveDelegationItemStateTx(tx, &item, nowUnix); saveErr != nil {
					return saveErr
				}
				result = item
				return nil
			}
			st.AdapterID = decision.Chosen.AdapterID
			st.DeviceID = decision.Chosen.DeviceID
			st.DeviceName = decision.Chosen.DeviceName
		}

		// Fill unanswered questions with their defaults per FR-DL-02.
		for i := range item.Brief.Questions {
			if item.Brief.Questions[i].AnswerKey == "" {
				item.Brief.Questions[i].AnswerKey = item.Brief.Questions[i].DefaultKey
			}
		}
		item.Brief.AdmissionError = ""
		item.BriefStatus = delegationBriefAdmitted

		for i := range admittedSteps {
			st := &admittedSteps[i]
			if i == 0 {
				if st.WaitForDevice {
					st.State = "queued"
				} else {
					st.State = "running"
				}
			} else {
				st.State = "pending"
			}
			st.UpdatedAt = nowUnix
			st.Revision++
			if _, err := tx.Exec(
				`UPDATE deermate_delegation_steps
				 SET adapter_id=?, device_id=?, device_name=?, state=?, revision=?, updated_at=?
				 WHERE owner=? AND id=?`,
				st.AdapterID, st.DeviceID, st.DeviceName, st.State, st.Revision, st.UpdatedAt, owner, st.ID,
			); err != nil {
				return err
			}
		}

		item.ItemState, item.NeedsReason = DeriveItemState(
			item.BriefStatus, item.StopRequestedAt, item.StopConfirmedAt, item.Delivery.AdoptedAt,
			admittedSteps, item.Decisions, nil,
		)
		if err := saveDelegationItemStateTx(tx, &item, nowUnix); err != nil {
			return err
		}
		if err := recordDelegationOpTx(tx, owner, "confirm", opID, item.ID, reqHash, nowUnix); err != nil {
			return err
		}
		if err := auditTx(tx, owner, "delegation.confirm", item.ID); err != nil {
			return err
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
		if loadErr != nil {
			return loadErr
		}
		result = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	if admissionRejectedMsg != "" {
		respond(w, 409, map[string]any{
			"detail": map[string]string{
				"code":    "admission_rejected",
				"message": admissionRejectedMsg,
			},
			"item": result,
		})
		return
	}
	respond(w, 200, map[string]any{"item": result})
}

func (s *Server) delegationItemAbandon(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	var body struct {
		OperationID      string `json:"operation_id"`
		ExpectedRevision int64  `json:"expected_revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	opID := strings.TrimSpace(body.OperationID)
	if opID != "" && !workOperationID.MatchString(opID) {
		fail(w, 422, "invalid_input", "Invalid operation_id")
		return
	}
	var updated DelegationItem
	nowUnix := time.Now().Unix()
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		item, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if item.BriefStatus == delegationBriefAbandoned {
			updated = item
			return nil
		}
		if item.BriefStatus != delegationBriefDraft {
			return ErrConflict
		}
		if body.ExpectedRevision > 0 && item.Revision != body.ExpectedRevision {
			return ErrConflict
		}
		item.BriefStatus = delegationBriefAbandoned
		item.ItemState = delegationStateEnded
		item.NeedsReason = ""
		if err := saveDelegationItemStateTx(tx, &item, nowUnix); err != nil {
			return err
		}
		if opID != "" {
			_ = recordDelegationOpTx(tx, owner, "abandon", opID, item.ID, workHash([]any{"abandon", item.ID}), nowUnix)
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
		if loadErr != nil {
			return loadErr
		}
		updated = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": updated})
}

func (s *Server) delegationItemStop(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	var body struct {
		OperationID      string `json:"operation_id"`
		ExpectedRevision int64  `json:"expected_revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	opID := strings.TrimSpace(body.OperationID)
	if opID != "" && !workOperationID.MatchString(opID) {
		fail(w, 422, "invalid_input", "Invalid operation_id")
		return
	}
	var updated DelegationItem
	nowUnix := time.Now().Unix()
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		item, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if item.StopConfirmedAt > 0 || item.BriefStatus == delegationBriefAbandoned {
			return ErrConflict
		}
		// Single-shot stop: if already requested and awaiting confirmation, return idempotently without re-sending.
		if item.StopRequestedAt > 0 {
			updated = item
			return nil
		}
		if body.ExpectedRevision > 0 && item.Revision != body.ExpectedRevision {
			return ErrConflict
		}
		item.StopRequestedAt = nowUnix
		for i := range item.Steps {
			if item.Steps[i].State == "running" || item.Steps[i].State == "queued" {
				if _, err := tx.Exec(
					"UPDATE deermate_delegation_steps SET state='cancel_requested', revision=revision+1, updated_at=? WHERE owner=? AND id=?",
					nowUnix, owner, item.Steps[i].ID,
				); err != nil {
					return err
				}
				item.Steps[i].State = "cancel_requested"
			}
		}
		item.ItemState, item.NeedsReason = DeriveItemState(
			item.BriefStatus, item.StopRequestedAt, item.StopConfirmedAt, item.Delivery.AdoptedAt,
			item.Steps, item.Decisions, nil,
		)
		if err := saveDelegationItemStateTx(tx, &item, nowUnix); err != nil {
			return err
		}
		if opID != "" {
			_ = recordDelegationOpTx(tx, owner, "stop", opID, item.ID, workHash([]any{"stop", item.ID}), nowUnix)
		}
		if err := auditTx(tx, owner, "delegation.stop_requested", item.ID); err != nil {
			return err
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
		if loadErr != nil {
			return loadErr
		}
		updated = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": updated})
}

func (s *Server) delegationItemConfirmStop(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	var updated DelegationItem
	nowUnix := time.Now().Unix()
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		item, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if item.StopRequestedAt == 0 {
			return ErrConflict
		}
		if item.StopConfirmedAt > 0 {
			updated = item
			return nil
		}
		item.StopConfirmedAt = nowUnix
		for i := range item.Steps {
			if item.Steps[i].State == "cancel_requested" || item.Steps[i].State == "running" || item.Steps[i].State == "queued" || item.Steps[i].State == "pending" {
				if _, err := tx.Exec(
					"UPDATE deermate_delegation_steps SET state='cancelled', revision=revision+1, updated_at=? WHERE owner=? AND id=?",
					nowUnix, owner, item.Steps[i].ID,
				); err != nil {
					return err
				}
				item.Steps[i].State = "cancelled"
			}
		}
		if _, err := tx.Exec(
			"UPDATE deermate_delegation_decisions SET state='cancelled', quiet_paused=0, deadline_at=0, revision=revision+1, updated_at=? WHERE owner=? AND item_id=? AND state='pending'",
			nowUnix, owner, item.ID,
		); err != nil {
			return err
		}
		item.ItemState = delegationStateEnded
		item.NeedsReason = ""
		if err := saveDelegationItemStateTx(tx, &item, nowUnix); err != nil {
			return err
		}
		if err := auditTx(tx, owner, "delegation.stop_confirmed", item.ID); err != nil {
			return err
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
		if loadErr != nil {
			return loadErr
		}
		updated = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": updated})
}

func advanceSequentialStepsTx(tx *sql.Tx, owner, itemID string, nowUnix int64) error {
	rows, err := tx.Query(
		"SELECT "+delegationStepColumns+" FROM deermate_delegation_steps WHERE owner=? AND item_id=? ORDER BY seq ASC, id ASC",
		owner, itemID,
	)
	if err != nil {
		return err
	}
	steps := []DelegationStep{}
	for rows.Next() {
		st, scanErr := scanDelegationStep(rows)
		if scanErr != nil {
			rows.Close()
			return scanErr
		}
		steps = append(steps, st)
	}
	rows.Close()
	for _, st := range steps {
		if st.State == "running" || st.State == "queued" || st.State == "failed" || st.State == "outcome_unknown" || st.State == "cancel_requested" {
			return nil
		}
		if st.State == "pending" {
			nextState := "running"
			if st.WaitForDevice {
				nextState = "queued"
			}
			_, err = tx.Exec(
				"UPDATE deermate_delegation_steps SET state=?, revision=revision+1, updated_at=? WHERE owner=? AND id=?",
				nextState, nowUnix, owner, st.ID,
			)
			return err
		}
	}
	return nil
}

func (s *Server) delegationStepRecover(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	stepID := strings.TrimSpace(r.PathValue("stepId"))
	var body struct {
		Action           string `json:"action"` // wait_device | fallback_research | skip_step | reconcile_done | reconcile_retry
		OperationID      string `json:"operation_id"`
		ExpectedRevision int64  `json:"expected_revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	opID := strings.TrimSpace(body.OperationID)
	if opID != "" && !workOperationID.MatchString(opID) {
		fail(w, 422, "invalid_input", "Invalid operation_id")
		return
	}
	var updated DelegationItem
	nowUnix := time.Now().Unix()
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		reqHash := workHash([]any{"recover", itemID, stepID, body.Action})
		if opID != "" {
			if targetID, savedHash, found, err := lookupDelegationOpTx(tx, owner, "recover", opID); err != nil {
				return err
			} else if found {
				if savedHash != reqHash || targetID != itemID {
					return ErrConflict
				}
				loaded, loadErr := s.loadDelegationItemByID(tx, owner, itemID)
				if loadErr != nil {
					return loadErr
				}
				updated = loaded
				return nil
			}
		}
		item, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if body.ExpectedRevision > 0 && item.Revision != body.ExpectedRevision {
			return ErrConflict
		}
		var target *DelegationStep
		for i := range item.Steps {
			if item.Steps[i].ID == stepID {
				target = &item.Steps[i]
				break
			}
		}
		if target == nil {
			return ErrNotFound
		}

		switch body.Action {
		case "wait_device":
			if target.State != "failed" {
				return ErrConflict
			}
			target.State = "queued"
			target.WaitForDevice = true
			target.ErrorCode = ""
			target.ErrorMessage = ""
			target.Summary = "等设备上线后自动继续"
		case "fallback_research":
			if target.State != "failed" || target.AccessMode != "read_only" {
				return ErrConflict
			}
			target.AdapterID = "research"
			target.DeviceID = ""
			target.DeviceName = "云端"
			target.State = "running"
			target.WaitForDevice = false
			target.ErrorCode = ""
			target.ErrorMessage = ""
			target.Summary = "已改用云端只读调研继续"
		case "skip_step":
			if target.State != "failed" {
				return ErrConflict
			}
			target.State = "skipped"
			target.ErrorCode = ""
			target.ErrorMessage = ""
			target.Summary = "已按你的选择跳过"
		case "reconcile_done":
			if target.State != "outcome_unknown" {
				return ErrConflict
			}
			target.State = "completed"
			target.Summary = "已核对原结果：已完成"
		case "reconcile_retry":
			if target.State != "outcome_unknown" {
				return ErrConflict
			}
			target.State = "running"
			target.Summary = "已核对原结果未成，按原操作号重试一次"
		default:
			return ErrCredentials
		}

		if _, err := tx.Exec(
			`UPDATE deermate_delegation_steps
			 SET adapter_id=?, device_id=?, device_name=?, state=?, wait_for_device=?,
			     error_code=?, error_message=?, summary=?, revision=revision+1, updated_at=?
			 WHERE owner=? AND id=?`,
			target.AdapterID, target.DeviceID, target.DeviceName, target.State, boolInt(target.WaitForDevice),
			target.ErrorCode, target.ErrorMessage, target.Summary, nowUnix, owner, target.ID,
		); err != nil {
			return err
		}
		if body.Action == "skip_step" || body.Action == "reconcile_done" {
			if err := advanceSequentialStepsTx(tx, owner, item.ID, nowUnix); err != nil {
				return err
			}
		}
		if opID != "" {
			if err := recordDelegationOpTx(tx, owner, "recover", opID, item.ID, reqHash, nowUnix); err != nil {
				return err
			}
		}
		if err := auditTx(tx, owner, "delegation.step."+body.Action, target.ID); err != nil {
			return err
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
		if loadErr != nil {
			return loadErr
		}
		if err := saveDelegationItemStateTx(tx, &loaded, nowUnix); err != nil {
			return err
		}
		updated = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": updated})
}

func findDecisionIndex(decs []DelegationDecision, decID string) int {
	for i := range decs {
		if decs[i].ID == decID {
			return i
		}
	}
	return -1
}

func validDecisionOption(opts []DelegationDecisionOption, key string) bool {
	for _, opt := range opts {
		if opt.Key == key {
			return true
		}
	}
	return false
}

func (s *Server) delegationDecisionChoose(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	decID := strings.TrimSpace(r.PathValue("decId"))
	var body struct {
		ChoiceKey        string `json:"choice_key"`
		AnswerText       string `json:"answer_text"`
		OperationID      string `json:"operation_id"`
		ExpectedRevision int64  `json:"expected_revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	choiceKey := strings.TrimSpace(body.ChoiceKey)
	answerText := safeWorkText(strings.TrimSpace(body.AnswerText), 2000)
	opID := strings.TrimSpace(body.OperationID)
	if opID != "" && !workOperationID.MatchString(opID) {
		fail(w, 422, "invalid_input", "Invalid operation_id")
		return
	}
	reqHash := workHash([]any{"choose", itemID, decID, choiceKey, answerText})
	var updated DelegationItem
	nowUnix := time.Now().Unix()

	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		if opID != "" {
			if targetID, savedHash, found, err := lookupDelegationOpTx(tx, owner, "choose", opID); err != nil {
				return err
			} else if found {
				if savedHash != reqHash || targetID != itemID {
					return ErrConflict
				}
				loaded, loadErr := s.loadDelegationItemByID(tx, owner, itemID)
				if loadErr != nil {
					return loadErr
				}
				updated = loaded
				return nil
			}
		}
		item, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if item.BriefStatus == delegationBriefAbandoned || item.StopConfirmedAt > 0 {
			return ErrConflict
		}
		if body.ExpectedRevision > 0 && item.Revision != body.ExpectedRevision {
			return ErrConflict
		}
		idx := findDecisionIndex(item.Decisions, decID)
		if idx < 0 {
			return ErrNotFound
		}
		d := &item.Decisions[idx]
		if d.State == "cancelled" {
			return ErrConflict
		}
		if d.Kind == "choice" {
			if choiceKey == "" || !validDecisionOption(d.Options, choiceKey) {
				return ErrCredentials
			}
		} else {
			if choiceKey != "" && len(d.Options) > 0 && !validDecisionOption(d.Options, choiceKey) {
				return ErrCredentials
			}
			if choiceKey == "" && answerText == "" {
				return ErrCredentials
			}
		}

		// Idempotent replay when user already picked the exact same choice.
		if d.State == "chosen_by_user" && d.ChosenKey == choiceKey && d.AnswerText == answerText {
			updated = item
			return nil
		}

		isSwitch := d.State == "defaulted" || (d.State == "chosen_by_user" && d.ChosenKey != choiceKey)
		if isSwitch {
			// Snapshot prior deliverable so switching choices never deletes old evidence (AC-DL-09).
			if item.Delivery.Conclusion != "" || len(item.Delivery.Reasons) > 0 || len(item.Delivery.Sources) > 0 {
				prevReasons := make([]string, len(item.Delivery.Reasons))
				copy(prevReasons, item.Delivery.Reasons)
				prevSources := make([]DelegationSource, len(item.Delivery.Sources))
				copy(prevSources, item.Delivery.Sources)
				item.Delivery.PriorDeliverables = append(item.Delivery.PriorDeliverables, DelegationDeliverableSnapshot{
					Version:    len(item.Delivery.PriorDeliverables) + 1,
					ChoiceKey:  d.ChosenKey,
					Conclusion: item.Delivery.Conclusion,
					Confidence: item.Delivery.Confidence,
					Reasons:    prevReasons,
					Sources:    prevSources,
					CreatedAt:  nowUnix,
				})
			}
			item.Delivery.DefaultedWithoutConfirmation = false
			item.Delivery.DefaultedChoice = ""
			item.Delivery.AdoptedAt = 0

			// Re-queue steps after the decision step (or the final synthesize/last step) without wiping old evidence.
			resetAny := false
			afterDecision := d.StepID == ""
			for i := range item.Steps {
				st := &item.Steps[i]
				if afterDecision && st.State != "cancelled" && st.State != "skipped" {
					if st.Kind == "synthesize" || d.StepID != "" {
						st.State = "pending"
						resetAny = true
						if _, err := tx.Exec(
							"UPDATE deermate_delegation_steps SET state='pending', revision=revision+1, updated_at=? WHERE owner=? AND id=?",
							nowUnix, owner, st.ID,
						); err != nil {
							return err
						}
					}
				}
				if d.StepID != "" && st.ID == d.StepID {
					afterDecision = true
				}
			}
			if !resetAny && len(item.Steps) > 0 {
				last := &item.Steps[len(item.Steps)-1]
				if last.State != "cancelled" && last.State != "skipped" {
					last.State = "pending"
					if _, err := tx.Exec(
						"UPDATE deermate_delegation_steps SET state='pending', revision=revision+1, updated_at=? WHERE owner=? AND id=?",
						nowUnix, owner, last.ID,
					); err != nil {
						return err
					}
				}
			}
		}

		if _, err := tx.Exec(
			`UPDATE deermate_delegation_decisions
			 SET state='chosen_by_user', chosen_key=?, chosen_by='user', answer_text=?,
			     quiet_paused=0, deadline_at=0, revision=revision+1, updated_at=?
			 WHERE owner=? AND id=?`,
			choiceKey, answerText, nowUnix, owner, d.ID,
		); err != nil {
			return err
		}
		if err := advanceSequentialStepsTx(tx, owner, item.ID, nowUnix); err != nil {
			return err
		}
		if opID != "" {
			if err := recordDelegationOpTx(tx, owner, "choose", opID, item.ID, reqHash, nowUnix); err != nil {
				return err
			}
		}
		if err := auditTx(tx, owner, "delegation.decision.choose", d.ID); err != nil {
			return err
		}
		if err := saveDelegationItemStateTx(tx, &item, nowUnix); err != nil {
			return err
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
		if loadErr != nil {
			return loadErr
		}
		if err := saveDelegationItemStateTx(tx, &loaded, nowUnix); err != nil {
			return err
		}
		updated = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": updated})
}

func (s *Server) delegationDecisionHold(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	decID := strings.TrimSpace(r.PathValue("decId"))
	var body struct {
		ExpectedRevision int64 `json:"expected_revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	var updated DelegationItem
	nowUnix := time.Now().Unix()
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		item, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if body.ExpectedRevision > 0 && item.Revision != body.ExpectedRevision {
			return ErrConflict
		}
		idx := findDecisionIndex(item.Decisions, decID)
		if idx < 0 {
			return ErrNotFound
		}
		d := item.Decisions[idx]
		if d.State != "pending" {
			return ErrConflict
		}
		if _, err := tx.Exec(
			`UPDATE deermate_delegation_decisions
			 SET user_held=1, allow_default_continue=0, default_disallow_reason='user_held',
			     deadline_at=0, quiet_paused=0, revision=revision+1, updated_at=?
			 WHERE owner=? AND id=?`,
			nowUnix, owner, d.ID,
		); err != nil {
			return err
		}
		if err := auditTx(tx, owner, "delegation.decision.hold", d.ID); err != nil {
			return err
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
		if loadErr != nil {
			return loadErr
		}
		if err := saveDelegationItemStateTx(tx, &loaded, nowUnix); err != nil {
			return err
		}
		updated = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": updated})
}

func (s *Server) delegationDecisionDeadline(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	decID := strings.TrimSpace(r.PathValue("decId"))
	var body struct {
		TimeoutSec       int   `json:"timeout_sec"`
		ExpectedRevision int64 `json:"expected_revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	if body.TimeoutSec < 300 || body.TimeoutSec > 86400 {
		fail(w, 422, "invalid_input", "timeout_sec must be between 300 and 86400")
		return
	}
	var updated DelegationItem
	var disallowReason string
	now := time.Now()
	nowUnix := now.Unix()
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		item, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if body.ExpectedRevision > 0 && item.Revision != body.ExpectedRevision {
			return ErrConflict
		}
		idx := findDecisionIndex(item.Decisions, decID)
		if idx < 0 {
			return ErrNotFound
		}
		d := item.Decisions[idx]
		if d.State != "pending" {
			return ErrConflict
		}
		remaining := collectRemainingSteps(item.Steps)
		budget := s.delegationDailyRemainingBudget(tx, owner, now)
		allow, reason := EvaluateDefaultContinue(d.Kind, remaining, item.Brief, budget, d.UserHeld)
		if !allow {
			disallowReason = reason
			_, _ = tx.Exec(
				`UPDATE deermate_delegation_decisions
				 SET allow_default_continue=0, default_disallow_reason=?, deadline_at=0, quiet_paused=0, revision=revision+1, updated_at=?
				 WHERE owner=? AND id=?`,
				reason, nowUnix, owner, d.ID,
			)
			loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
			if loadErr == nil {
				updated = loaded
			}
			return nil
		}
		prefs, prefErr := readNotificationPrefs(tx, owner)
		if prefErr != nil {
			return prefErr
		}
		loc, _ := ownerLocation(tx, owner)
		inQuiet, _ := quietWindow(prefs, now, loc)
		quietInt := 0
		deadlineAt := nowUnix + int64(body.TimeoutSec)
		if inQuiet {
			quietInt = 1
			deadlineAt = 0
		}
		if _, err := tx.Exec(
			`UPDATE deermate_delegation_decisions
			 SET timeout_sec=?, deadline_at=?, quiet_paused=?, allow_default_continue=1,
			     default_disallow_reason='', revision=revision+1, updated_at=?
			 WHERE owner=? AND id=?`,
			body.TimeoutSec, deadlineAt, quietInt, nowUnix, owner, d.ID,
		); err != nil {
			return err
		}
		if err := auditTx(tx, owner, "delegation.decision.deadline", d.ID); err != nil {
			return err
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
		if loadErr != nil {
			return loadErr
		}
		if err := saveDelegationItemStateTx(tx, &loaded, nowUnix); err != nil {
			return err
		}
		updated = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	if disallowReason != "" {
		respond(w, 409, map[string]any{
			"detail": map[string]string{
				"code":    "default_continue_disallowed",
				"message": disallowReason,
			},
			"item": updated,
		})
		return
	}
	respond(w, 200, map[string]any{"item": updated})
}

func (s *Server) delegationItemAdopt(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	var updated DelegationItem
	nowUnix := time.Now().Unix()
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		item, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if item.Delivery.AdoptedAt > 0 {
			updated = item
			return nil
		}
		if item.ItemState != delegationStateDelivered {
			return ErrConflict
		}
		item.Delivery.AdoptedAt = nowUnix
		item.ItemState = delegationStateEnded
		item.NeedsReason = ""
		if err := saveDelegationItemStateTx(tx, &item, nowUnix); err != nil {
			return err
		}
		if err := auditTx(tx, owner, "delegation.adopt", item.ID); err != nil {
			return err
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
		if loadErr != nil {
			return loadErr
		}
		updated = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": updated})
}

func (s *Server) delegationItemUnadopt(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	var updated DelegationItem
	nowUnix := time.Now().Unix()
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		item, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if item.Delivery.AdoptedAt == 0 {
			updated = item
			return nil
		}
		item.Delivery.AdoptedAt = 0
		item.ItemState, item.NeedsReason = DeriveItemState(
			item.BriefStatus, item.StopRequestedAt, item.StopConfirmedAt, item.Delivery.AdoptedAt,
			item.Steps, item.Decisions, nil,
		)
		if err := saveDelegationItemStateTx(tx, &item, nowUnix); err != nil {
			return err
		}
		if err := auditTx(tx, owner, "delegation.unadopt", item.ID); err != nil {
			return err
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, item.ID)
		if loadErr != nil {
			return loadErr
		}
		updated = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": updated})
}

func (s *Server) delegationItemRevise(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	itemID := strings.TrimSpace(r.PathValue("id"))
	var body struct {
		OperationID      string `json:"operation_id"`
		ExpectedRevision int64  `json:"expected_revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	opID := strings.TrimSpace(body.OperationID)
	if opID != "" && !workOperationID.MatchString(opID) {
		fail(w, 422, "invalid_input", "Invalid operation_id")
		return
	}
	adapters, _ := s.loadOwnerAdapters(r.Context(), owner)
	var created DelegationItem
	nowUnix := time.Now().Unix()
	reqHash := workHash([]any{"revise", itemID})
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		if opID != "" {
			if targetID, savedHash, found, err := lookupDelegationOpTx(tx, owner, "revise", opID); err != nil {
				return err
			} else if found {
				if savedHash != reqHash {
					return ErrConflict
				}
				loaded, loadErr := s.loadDelegationItemByID(tx, owner, targetID)
				if loadErr != nil {
					return loadErr
				}
				created = loaded
				return nil
			}
		}
		orig, err := s.loadDelegationItemByID(tx, owner, itemID)
		if err != nil {
			return err
		}
		if body.ExpectedRevision > 0 && orig.Revision != body.ExpectedRevision {
			return ErrConflict
		}
		tpl, brief, steps := BuildDefaultBrief(orig.Goal, orig.Template, orig.Brief.ExplicitExecutor, adapters)
		if len(orig.Brief.Assumptions) > 0 {
			brief.Assumptions = append([]string{}, orig.Brief.Assumptions...)
		}
		newID := delegationID("itm")
		newTitle := safeWorkText(orig.Title+"（修订）", 120)
		briefBytes, _ := json.Marshal(brief)
		deliveryBytes, _ := json.Marshal(DelegationDeliverable{Template: tpl})
		if _, err := tx.Exec(
			`INSERT INTO deermate_delegation_items
			 (id,owner,source_thread_id,parent_item_id,template,title,goal,brief_status,item_state,needs_reason,brief_json,delivery_json,stop_requested_at,stop_confirmed_at,revision,created_at,updated_at)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0,0,1,?,?)`,
			newID, owner, orig.SourceThreadID, orig.ID, tpl, newTitle, orig.Goal,
			delegationBriefDraft, delegationStatePreparing, "",
			string(briefBytes), string(deliveryBytes), nowUnix, nowUnix,
		); err != nil {
			return err
		}
		for i := range steps {
			steps[i].ItemID = newID
			steps[i].Owner = owner
			steps[i].Revision = 1
			steps[i].CreatedAt = nowUnix
			steps[i].UpdatedAt = nowUnix
			if err := insertDelegationStepTx(tx, steps[i]); err != nil {
				return err
			}
		}
		if opID != "" {
			if err := recordDelegationOpTx(tx, owner, "revise", opID, newID, reqHash, nowUnix); err != nil {
				return err
			}
		}
		if err := auditTx(tx, owner, "delegation.revise", newID); err != nil {
			return err
		}
		loaded, loadErr := s.loadDelegationItemByID(tx, owner, newID)
		if loadErr != nil {
			return loadErr
		}
		created = loaded
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"item": created})
}
