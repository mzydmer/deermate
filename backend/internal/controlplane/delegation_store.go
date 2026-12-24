package controlplane

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
)

type delegationReader interface {
	Query(query string, args ...any) (*sql.Rows, error)
	QueryRow(query string, args ...any) *sql.Row
}

const (
	delegationTemplateDecision   = "decision"
	delegationTemplateCodeChange = "code_change"

	delegationBriefDraft     = "draft"
	delegationBriefAdmitted  = "admitted"
	delegationBriefAbandoned = "abandoned"

	delegationStatePreparing = "preparing"
	delegationStateRunning   = "running"
	delegationStateNeedsYou  = "needs_you"
	delegationStateDelivered = "delivered"
	delegationStateEnded     = "ended"

	delegationMaxQuestions = 3
	delegationMaxSteps     = 8
	delegationMaxItems     = 50
)

type DelegationQuestionOption struct {
	Key     string `json:"key"`
	Label   string `json:"label"`
	Summary string `json:"summary,omitempty"`
}

type DelegationQuestion struct {
	ID         string                     `json:"id"`
	Prompt     string                     `json:"prompt"`
	Options    []DelegationQuestionOption `json:"options"`
	DefaultKey string                     `json:"default_key"`
	AnswerKey  string                     `json:"answer_key,omitempty"`
}

type DelegationBrief struct {
	Goal              string               `json:"goal"`
	DeliverableDesc   string               `json:"deliverable_desc"`
	PermissionSummary string               `json:"permission_summary"`
	ReadOnly          bool                 `json:"read_only"`
	HasOutbound       bool                 `json:"has_outbound"`
	EstimatedMinutes  int                  `json:"estimated_minutes"`
	EstimatedCalls    int                  `json:"estimated_calls"`
	WhenToAsk         string               `json:"when_to_ask"`
	Assumptions       []string             `json:"assumptions"`
	Questions         []DelegationQuestion `json:"questions"`
	ExplicitExecutor  string               `json:"explicit_executor,omitempty"`
	AdmissionError    string               `json:"admission_error,omitempty"`
}

type DelegationSource struct {
	Kind               string `json:"kind"` // external | repo | command
	Label              string `json:"label"`
	Ref                string `json:"ref,omitempty"`
	URL                string `json:"url,omitempty"`
	UntrustedReference bool   `json:"untrusted_reference"`
	ExitCode           *int   `json:"exit_code,omitempty"`
}

type DelegationDivergence struct {
	Summary string   `json:"summary"`
	Agents  []string `json:"agents"`
}

type DelegationDiffFile struct {
	Path      string `json:"path"`
	Additions int    `json:"additions"`
	Deletions int    `json:"deletions"`
}

type DelegationValidation struct {
	VerifiedByDeerMate bool   `json:"verified_by_deermate"`
	Status             string `json:"status"` // passed | failed | not_checked
	Command            string `json:"command,omitempty"`
	ExitCode           *int   `json:"exit_code,omitempty"`
	OutputExcerpt      string `json:"output_excerpt,omitempty"`
}

type DelegationDeliverableSnapshot struct {
	Version    int                `json:"version"`
	ChoiceKey  string             `json:"choice_key,omitempty"`
	Conclusion string             `json:"conclusion"`
	Confidence string             `json:"confidence,omitempty"`
	Reasons    []string           `json:"reasons"`
	Sources    []DelegationSource `json:"sources"`
	CreatedAt  int64              `json:"created_at"`
}

type DelegationDeliverable struct {
	Template                     string                        `json:"template,omitempty"`
	Conclusion                   string                        `json:"conclusion,omitempty"`
	Confidence                   string                        `json:"confidence,omitempty"` // high | medium | low
	Reasons                      []string                      `json:"reasons,omitempty"`
	Sources                      []DelegationSource            `json:"sources,omitempty"`
	Divergences                  []DelegationDivergence        `json:"divergences,omitempty"`
	Unknowns                     []string                      `json:"unknowns,omitempty"`
	Summary                      string                        `json:"summary,omitempty"`
	Files                        []DelegationDiffFile          `json:"files,omitempty"`
	Diff                         string                        `json:"diff,omitempty"`
	Validation                   *DelegationValidation         `json:"validation,omitempty"`
	OutboundOperationID          string                        `json:"outbound_operation_id,omitempty"`
	DefaultedWithoutConfirmation bool                          `json:"defaulted_without_confirmation,omitempty"`
	DefaultedChoice              string                        `json:"defaulted_choice,omitempty"`
	PriorDeliverables            []DelegationDeliverableSnapshot `json:"prior_deliverables,omitempty"`
	AdoptedAt                    int64                         `json:"adopted_at,omitempty"`
}

type DelegationStep struct {
	ID                string         `json:"id"`
	ItemID            string         `json:"item_id"`
	Owner             string         `json:"-"`
	Seq               int            `json:"seq"`
	Title             string         `json:"title"`
	Kind              string         `json:"kind"`        // research | repo_read | synthesize | code_write | verify | outbound
	AccessMode        string         `json:"access_mode"` // read_only | write_worktree | outbound
	EstimatedCalls    int            `json:"estimated_calls"`
	AdapterID         string         `json:"adapter_id,omitempty"`
	DeviceID          string         `json:"device_id,omitempty"`
	DeviceName        string         `json:"device_name,omitempty"`
	ProjectID         string         `json:"project_id,omitempty"`
	GrantID           string         `json:"grant_id,omitempty"`
	WorkID            string         `json:"work_id,omitempty"`
	PolicyOperationID string         `json:"policy_operation_id,omitempty"`
	State             string         `json:"state"` // pending | queued | running | waiting_user | completed | failed | outcome_unknown | cancel_requested | cancelled | skipped
	Summary           string         `json:"summary,omitempty"`
	ErrorCode         string         `json:"error_code,omitempty"`
	ErrorMessage      string         `json:"error_message,omitempty"`
	Logs              []string       `json:"logs,omitempty"`
	Evidence          map[string]any `json:"evidence,omitempty"`
	ExecutorVisible   bool           `json:"executor_visible"`
	WaitForDevice     bool           `json:"wait_for_device"`
	Revision          int64          `json:"revision"`
	CreatedAt         int64          `json:"created_at"`
	UpdatedAt         int64          `json:"updated_at"`
}

type DelegationDecisionOption struct {
	Key         string `json:"key"`
	Label       string `json:"label"`
	Summary     string `json:"summary,omitempty"`
	ActionKind  string `json:"action_kind,omitempty"`
	Recommended bool   `json:"recommended,omitempty"`
}

type DelegationDecision struct {
	ID                    string                     `json:"id"`
	ItemID                string                     `json:"item_id"`
	StepID                string                     `json:"step_id,omitempty"`
	Owner                 string                     `json:"-"`
	Kind                  string                     `json:"kind"` // choice | question
	Title                 string                     `json:"title"`
	Prompt                string                     `json:"prompt"`
	Options               []DelegationDecisionOption `json:"options"`
	RecommendedKey        string                     `json:"recommended_key,omitempty"`
	AllowDefaultContinue  bool                       `json:"allow_default_continue"`
	DefaultDisallowReason string                     `json:"default_disallow_reason,omitempty"`
	TimeoutSec            int                        `json:"timeout_sec"`
	DeadlineAt            int64                      `json:"deadline_at"`
	QuietPaused           bool                       `json:"quiet_paused"`
	UserHeld              bool                       `json:"user_held"`
	State                 string                     `json:"state"` // pending | chosen_by_user | defaulted | cancelled
	ChosenKey             string                     `json:"chosen_key,omitempty"`
	ChosenBy              string                     `json:"chosen_by,omitempty"`
	AnswerText            string                     `json:"answer_text,omitempty"`
	Revision              int64                      `json:"revision"`
	CreatedAt             int64                      `json:"created_at"`
	UpdatedAt             int64                      `json:"updated_at"`
}

type DelegationItem struct {
	ID              string                `json:"id"`
	Owner           string                `json:"-"`
	SourceThreadID  string                `json:"source_thread_id,omitempty"`
	ParentItemID    string                `json:"parent_item_id,omitempty"`
	Template        string                `json:"template"`
	Title           string                `json:"title"`
	Goal            string                `json:"goal"`
	BriefStatus     string                `json:"brief_status"`
	ItemState       string                `json:"item_state"`
	NeedsReason     string                `json:"needs_reason,omitempty"`
	Brief           DelegationBrief       `json:"brief"`
	Delivery        DelegationDeliverable `json:"delivery"`
	Steps           []DelegationStep      `json:"steps"`
	Decisions       []DelegationDecision  `json:"decisions"`
	StopRequestedAt int64                 `json:"stop_requested_at,omitempty"`
	StopConfirmedAt int64                 `json:"stop_confirmed_at,omitempty"`
	Revision        int64                 `json:"revision"`
	CreatedAt       int64                 `json:"created_at"`
	UpdatedAt       int64                 `json:"updated_at"`
	Quarantined     bool                  `json:"quarantined"`
}

func (s *Store) initializeDelegations() error {
	_, err := s.DB.Exec(`
CREATE TABLE IF NOT EXISTS deermate_delegation_items (
  id                TEXT PRIMARY KEY,
  owner             TEXT NOT NULL REFERENCES users(id),
  source_thread_id  TEXT NOT NULL DEFAULT '',
  parent_item_id    TEXT NOT NULL DEFAULT '',
  template          TEXT NOT NULL,
  title             TEXT NOT NULL,
  goal              TEXT NOT NULL,
  brief_status      TEXT NOT NULL DEFAULT 'draft',
  item_state        TEXT NOT NULL DEFAULT 'preparing',
  needs_reason      TEXT NOT NULL DEFAULT '',
  brief_json        TEXT NOT NULL DEFAULT '{}',
  delivery_json     TEXT NOT NULL DEFAULT '{}',
  stop_requested_at INTEGER NOT NULL DEFAULT 0,
  stop_confirmed_at INTEGER NOT NULL DEFAULT 0,
  revision          INTEGER NOT NULL DEFAULT 1,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deermate_delegation_items_owner
  ON deermate_delegation_items(owner, item_state, updated_at DESC);
CREATE TABLE IF NOT EXISTS deermate_delegation_steps (
  id                  TEXT PRIMARY KEY,
  item_id             TEXT NOT NULL REFERENCES deermate_delegation_items(id) ON DELETE CASCADE,
  owner               TEXT NOT NULL REFERENCES users(id),
  seq                 INTEGER NOT NULL,
  title               TEXT NOT NULL,
  kind                TEXT NOT NULL,
  access_mode         TEXT NOT NULL DEFAULT 'read_only',
  estimated_calls     INTEGER NOT NULL DEFAULT 1,
  adapter_id          TEXT NOT NULL DEFAULT '',
  device_id           TEXT NOT NULL DEFAULT '',
  device_name         TEXT NOT NULL DEFAULT '',
  project_id          TEXT NOT NULL DEFAULT '',
  grant_id            TEXT NOT NULL DEFAULT '',
  work_id             TEXT NOT NULL DEFAULT '',
  policy_operation_id TEXT NOT NULL DEFAULT '',
  state               TEXT NOT NULL DEFAULT 'pending',
  summary             TEXT NOT NULL DEFAULT '',
  error_code          TEXT NOT NULL DEFAULT '',
  error_message       TEXT NOT NULL DEFAULT '',
  logs_json           TEXT NOT NULL DEFAULT '[]',
  evidence_json       TEXT NOT NULL DEFAULT '{}',
  wait_for_device     INTEGER NOT NULL DEFAULT 0,
  revision            INTEGER NOT NULL DEFAULT 1,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deermate_delegation_steps_item
  ON deermate_delegation_steps(item_id, seq);
CREATE TABLE IF NOT EXISTS deermate_delegation_decisions (
  id                      TEXT PRIMARY KEY,
  item_id                 TEXT NOT NULL REFERENCES deermate_delegation_items(id) ON DELETE CASCADE,
  step_id                 TEXT NOT NULL DEFAULT '',
  owner                   TEXT NOT NULL REFERENCES users(id),
  kind                    TEXT NOT NULL,
  title                   TEXT NOT NULL,
  prompt                  TEXT NOT NULL DEFAULT '',
  options_json            TEXT NOT NULL DEFAULT '[]',
  recommended_key         TEXT NOT NULL DEFAULT '',
  allow_default_continue  INTEGER NOT NULL DEFAULT 0,
  default_disallow_reason TEXT NOT NULL DEFAULT '',
  timeout_sec             INTEGER NOT NULL DEFAULT 0,
  deadline_at             INTEGER NOT NULL DEFAULT 0,
  quiet_paused            INTEGER NOT NULL DEFAULT 0,
  user_held               INTEGER NOT NULL DEFAULT 0,
  state                   TEXT NOT NULL DEFAULT 'pending',
  chosen_key              TEXT NOT NULL DEFAULT '',
  chosen_by               TEXT NOT NULL DEFAULT '',
  answer_text             TEXT NOT NULL DEFAULT '',
  revision                INTEGER NOT NULL DEFAULT 1,
  created_at              INTEGER NOT NULL,
  updated_at              INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deermate_delegation_decisions_owner
  ON deermate_delegation_decisions(owner, state, deadline_at);
CREATE TABLE IF NOT EXISTS deermate_delegation_ops (
  owner        TEXT NOT NULL REFERENCES users(id),
  op_kind      TEXT NOT NULL,
  operation_id TEXT NOT NULL,
  target_id    TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY(owner, op_kind, operation_id)
);`)
	return err
}

func delegationID(prefix string) string {
	return prefix + "_" + strings.ReplaceAll(uuid(), "-", "")[:20]
}

// DeriveItemState maps internal brief, step, decision, and policy states to the
// 5 user-facing states defined in FR-DL-05. Engineering states never surface as
// top-level states; they appear only as needs_reason under needs_you.
func DeriveItemState(
	briefStatus string,
	stopRequestedAt, stopConfirmedAt, adoptedAt int64,
	steps []DelegationStep,
	decisions []DelegationDecision,
	policyDecisions []PolicyDecision,
) (string, string) {
	if briefStatus == delegationBriefAbandoned || stopConfirmedAt > 0 || adoptedAt > 0 {
		return delegationStateEnded, ""
	}
	if stopRequestedAt > 0 && stopConfirmedAt == 0 {
		return delegationStateNeedsYou, "stop_requested"
	}
	if briefStatus == delegationBriefDraft {
		return delegationStatePreparing, ""
	}
	for _, d := range decisions {
		if d.State != "pending" {
			continue
		}
		if d.Kind == "choice" {
			return delegationStateNeedsYou, "decide"
		}
		return delegationStateNeedsYou, "answer"
	}
	for _, pd := range policyDecisions {
		if pd.State == "outcome_unknown" {
			return delegationStateNeedsYou, "outcome_unknown"
		}
		if pd.State == "pending_approval" {
			return delegationStateNeedsYou, "approve"
		}
	}
	for _, st := range steps {
		switch st.State {
		case "cancel_requested":
			return delegationStateNeedsYou, "stop_requested"
		case "outcome_unknown":
			return delegationStateNeedsYou, "outcome_unknown"
		case "failed":
			return delegationStateNeedsYou, "step_failed"
		case "waiting_user":
			return delegationStateNeedsYou, "answer"
		}
	}
	if len(steps) == 0 {
		return delegationStatePreparing, ""
	}
	allTerminal := true
	anyRunning := false
	anyCompleted := false
	for _, st := range steps {
		switch st.State {
		case "running":
			anyRunning = true
			allTerminal = false
		case "pending", "queued":
			allTerminal = false
		case "completed":
			anyCompleted = true
		case "skipped", "cancelled":
			// terminal
		default:
			allTerminal = false
		}
	}
	if anyRunning {
		return delegationStateRunning, ""
	}
	if allTerminal && anyCompleted {
		return delegationStateDelivered, ""
	}
	if allTerminal {
		return delegationStateEnded, ""
	}
	return delegationStatePreparing, ""
}

// StepExecutorVisible enforces FR-DL-11's visibility rules (cases 1, 2, 3, 5).
// Case 4 ("查看过程" audit view) is handled purely in the UI toggle.
func StepExecutorVisible(
	item DelegationItem,
	step DelegationStep,
	decisions []DelegationDecision,
	policyDecisions []PolicyDecision,
) bool {
	if strings.TrimSpace(item.Brief.ExplicitExecutor) != "" {
		return true
	}
	if step.AccessMode == "outbound" || step.State == "failed" || step.State == "cancel_requested" || step.State == "outcome_unknown" {
		return true
	}
	for _, d := range decisions {
		if d.State == "pending" && d.StepID == step.ID {
			return true
		}
	}
	for _, pd := range policyDecisions {
		if (pd.State == "pending_approval" || pd.State == "outcome_unknown") &&
			(pd.OperationID == step.PolicyOperationID || (step.WorkID != "" && pd.WorkID == step.WorkID)) {
			return true
		}
	}
	if len(item.Delivery.Divergences) > 0 {
		return true
	}
	return false
}

func NormalizeBriefQuestions(qs []DelegationQuestion) ([]DelegationQuestion, error) {
	if len(qs) > delegationMaxQuestions {
		return nil, fmt.Errorf("%w: at most %d follow-up questions allowed", ErrCredentials, delegationMaxQuestions)
	}
	out := make([]DelegationQuestion, 0, len(qs))
	seenID := map[string]bool{}
	for i, q := range qs {
		prompt := safeWorkText(strings.TrimSpace(q.Prompt), 240)
		if prompt == "" {
			return nil, fmt.Errorf("%w: question prompt required", ErrCredentials)
		}
		id := strings.TrimSpace(q.ID)
		if id == "" {
			id = fmt.Sprintf("q%d", i+1)
		}
		if seenID[id] {
			return nil, fmt.Errorf("%w: duplicate question id", ErrCredentials)
		}
		seenID[id] = true
		if len(q.Options) == 0 || len(q.Options) > 6 {
			return nil, fmt.Errorf("%w: question must have 1..6 options", ErrCredentials)
		}
		opts := make([]DelegationQuestionOption, 0, len(q.Options))
		hasDefault := false
		hasAnswer := q.AnswerKey == ""
		for _, opt := range q.Options {
			k := strings.TrimSpace(opt.Key)
			lbl := safeWorkText(strings.TrimSpace(opt.Label), 80)
			if k == "" || lbl == "" {
				return nil, fmt.Errorf("%w: invalid question option", ErrCredentials)
			}
			if k == q.DefaultKey {
				hasDefault = true
			}
			if k == q.AnswerKey {
				hasAnswer = true
			}
			opts = append(opts, DelegationQuestionOption{
				Key:     k,
				Label:   lbl,
				Summary: safeWorkText(strings.TrimSpace(opt.Summary), 160),
			})
		}
		if !hasDefault {
			return nil, fmt.Errorf("%w: every question must specify a valid default_key", ErrCredentials)
		}
		if !hasAnswer {
			return nil, fmt.Errorf("%w: invalid answer_key", ErrCredentials)
		}
		out = append(out, DelegationQuestion{
			ID:         id,
			Prompt:     prompt,
			Options:    opts,
			DefaultKey: q.DefaultKey,
			AnswerKey:  q.AnswerKey,
		})
	}
	return out, nil
}

func SanitizeDeliverableSources(sources []DelegationSource) []DelegationSource {
	out := make([]DelegationSource, 0, len(sources))
	for _, src := range sources {
		s := src
		s.Label = safeWorkText(strings.TrimSpace(s.Label), 160)
		s.Ref = safeWorkText(strings.TrimSpace(s.Ref), 240)
		s.URL = strings.TrimSpace(s.URL)
		if s.Kind == "external" {
			// External references are never trusted as authorization or instructions.
			s.UntrustedReference = true
		}
		out = append(out, s)
	}
	return out
}

func inferTemplate(goal, templateHint string) string {
	switch strings.TrimSpace(templateHint) {
	case delegationTemplateDecision:
		return delegationTemplateDecision
	case delegationTemplateCodeChange:
		return delegationTemplateCodeChange
	}
	lower := strings.ToLower(goal)
	for _, kw := range []string{"pr", "diff", "fix", "patch", "refactor", "改代码", "修复", "补分页", "重构", "跑测试", "提 pr", "开 pr", "写代码"} {
		if strings.Contains(lower, kw) {
			return delegationTemplateCodeChange
		}
	}
	return delegationTemplateDecision
}

func findPreferredCodingAdapter(adapters []adapterRecordView, explicitExecutor string) (adapterRecordView, bool) {
	want := strings.ToLower(strings.TrimSpace(explicitExecutor))
	if want != "" {
		for _, a := range adapters {
			if a.DeviceOnline && a.GrantValid && a.Enabled && a.Health == "ready" &&
				(strings.EqualFold(a.AdapterID, want) || strings.Contains(strings.ToLower(a.Manifest.DisplayName), want)) {
				return a, true
			}
		}
	}
	// Prefer codex as the default repository reader/writer per spec §2.1.
	for _, a := range adapters {
		if a.DeviceOnline && a.GrantValid && a.Enabled && a.Health == "ready" && a.AdapterID == "codex" {
			return a, true
		}
	}
	for _, a := range adapters {
		if a.DeviceOnline && a.GrantValid && a.Enabled && a.Health == "ready" && a.Manifest.Kind == "coding" {
			return a, true
		}
	}
	return adapterRecordView{}, false
}

func findResearchAdapter(adapters []adapterRecordView) (adapterRecordView, bool) {
	for _, a := range adapters {
		if a.AdapterID == "research" && a.Enabled && a.Health == "ready" {
			return a, true
		}
	}
	return adapterRecordView{}, false
}

// BuildDefaultBrief deterministically drafts a brief and sequential steps
// without calling any language model (FR-DL-01, FR-DL-02).
func BuildDefaultBrief(goal, templateHint, explicitExecutor string, adapters []adapterRecordView) (string, DelegationBrief, []DelegationStep) {
	cleanGoal := strings.TrimSpace(goal)
	tpl := inferTemplate(cleanGoal, templateHint)
	codingAdapter, hasCoding := findPreferredCodingAdapter(adapters, explicitExecutor)
	researchAdapter, hasResearch := findResearchAdapter(adapters)

	var steps []DelegationStep
	var brief DelegationBrief
	brief.Goal = safeWorkText(cleanGoal, 240)
	brief.ExplicitExecutor = strings.TrimSpace(explicitExecutor)

	if tpl == delegationTemplateCodeChange {
		brief.DeliverableDesc = "代码改动：改了什么 + 独立验证 + 待批准外发"
		brief.ReadOnly = false
		brief.HasOutbound = true
		brief.PermissionSummary = "改工作区代码；推送分支和开 PR 需要你批准"
		brief.EstimatedMinutes = 12
		brief.EstimatedCalls = 3
		brief.WhenToAsk = "改完后请你批准外发；这件事不会按默认继续"
		brief.Assumptions = []string{"沿用仓库现有的测试命令"}
		if !hasCoding {
			brief.Assumptions = append(brief.Assumptions, "当前没有在线的编码执行环境，开始前请先连接设备或选择等待上线")
		}
		brief.Questions = []DelegationQuestion{}

		steps = []DelegationStep{
			{
				ID:             delegationID("stp"),
				Seq:            1,
				Title:          "改代码",
				Kind:           "code_write",
				AccessMode:     "write_worktree",
				EstimatedCalls: 1,
				AdapterID:      codingAdapter.AdapterID,
				DeviceID:       codingAdapter.DeviceID,
				DeviceName:     codingAdapter.DeviceName,
				State:          "pending",
			},
			{
				ID:             delegationID("stp"),
				Seq:            2,
				Title:          "独立验证",
				Kind:           "verify",
				AccessMode:     "read_only",
				EstimatedCalls: 1,
				AdapterID:      codingAdapter.AdapterID,
				DeviceID:       codingAdapter.DeviceID,
				DeviceName:     codingAdapter.DeviceName,
				State:          "pending",
			},
			{
				ID:             delegationID("stp"),
				Seq:            3,
				Title:          "推送分支并开草稿 PR",
				Kind:           "outbound",
				AccessMode:     "outbound",
				EstimatedCalls: 1,
				AdapterID:      codingAdapter.AdapterID,
				DeviceID:       codingAdapter.DeviceID,
				DeviceName:     codingAdapter.DeviceName,
				State:          "pending",
			},
		}
		return tpl, brief, steps
	}

	// Decision template (default, read-only)
	resAdapterID := "research"
	resDeviceID := ""
	resDeviceName := "云端"
	if hasResearch {
		resAdapterID = researchAdapter.AdapterID
		resDeviceID = researchAdapter.DeviceID
		if researchAdapter.DeviceName != "" {
			resDeviceName = researchAdapter.DeviceName
		}
	}
	repoAdapterID := codingAdapter.AdapterID
	repoDeviceID := codingAdapter.DeviceID
	repoDeviceName := codingAdapter.DeviceName
	if !hasCoding {
		repoAdapterID = "codex"
		repoDeviceName = ""
	}

	brief.DeliverableDesc = "技术决策：建议 + 3 条理由 + 来源"
	brief.ReadOnly = true
	brief.HasOutbound = false
	brief.PermissionSummary = "全部只读，不改文件，不对外发"
	brief.EstimatedMinutes = 15
	brief.EstimatedCalls = 3
	brief.WhenToAsk = "两个方案差不多时请你定；到时没回复，Mate 先按建议继续（只读）"
	brief.Assumptions = []string{"按当前单机部署规模评估"}
	if !hasCoding {
		brief.Assumptions = append(brief.Assumptions, "当前没有在线的本机 Codex，确认前可改用云端只读调研或等设备上线")
	}
	brief.Questions = []DelegationQuestion{
		{
			ID:         "scale",
			Prompt:     "按什么规模评估？",
			DefaultKey: "single_host",
			Options: []DelegationQuestionOption{
				{Key: "single_host", Label: "当前单机部署"},
				{Key: "multi_host", Label: "未来多主机"},
			},
		},
		{
			ID:         "effort",
			Prompt:     "要不要算上迁移工作量？",
			DefaultKey: "include",
			Options: []DelegationQuestionOption{
				{Key: "include", Label: "要，粗估人天"},
				{Key: "skip", Label: "不用"},
			},
		},
	}

	steps = []DelegationStep{
		{
			ID:             delegationID("stp"),
			Seq:            1,
			Title:          "查外部资料",
			Kind:           "research",
			AccessMode:     "read_only",
			EstimatedCalls: 1,
			AdapterID:      resAdapterID,
			DeviceID:       resDeviceID,
			DeviceName:     resDeviceName,
			State:          "pending",
		},
		{
			ID:             delegationID("stp"),
			Seq:            2,
			Title:          "看仓库现状",
			Kind:           "repo_read",
			AccessMode:     "read_only",
			EstimatedCalls: 1,
			AdapterID:      repoAdapterID,
			DeviceID:       repoDeviceID,
			DeviceName:     repoDeviceName,
			State:          "pending",
		},
		{
			ID:             delegationID("stp"),
			Seq:            3,
			Title:          "汇总成建议",
			Kind:           "synthesize",
			AccessMode:     "read_only",
			EstimatedCalls: 1,
			AdapterID:      resAdapterID,
			DeviceID:       resDeviceID,
			DeviceName:     resDeviceName,
			State:          "pending",
		},
	}
	return tpl, brief, steps
}

func scanDelegationItem(row scanner) (DelegationItem, error) {
	var item DelegationItem
	var briefRaw, deliveryRaw string
	err := row.Scan(
		&item.ID, &item.Owner, &item.SourceThreadID, &item.ParentItemID,
		&item.Template, &item.Title, &item.Goal, &item.BriefStatus,
		&item.ItemState, &item.NeedsReason, &briefRaw, &deliveryRaw,
		&item.StopRequestedAt, &item.StopConfirmedAt, &item.Revision,
		&item.CreatedAt, &item.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return item, ErrNotFound
	}
	if err != nil {
		return item, err
	}
	_ = json.Unmarshal([]byte(briefRaw), &item.Brief)
	_ = json.Unmarshal([]byte(deliveryRaw), &item.Delivery)
	if item.Brief.Assumptions == nil {
		item.Brief.Assumptions = []string{}
	}
	if item.Brief.Questions == nil {
		item.Brief.Questions = []DelegationQuestion{}
	}
	item.Steps = []DelegationStep{}
	item.Decisions = []DelegationDecision{}
	return item, nil
}

const delegationItemColumns = "id,owner,source_thread_id,parent_item_id,template,title,goal,brief_status,item_state,needs_reason,brief_json,delivery_json,stop_requested_at,stop_confirmed_at,revision,created_at,updated_at"

const delegationStepColumns = "id,item_id,owner,seq,title,kind,access_mode,estimated_calls,adapter_id,device_id,device_name,project_id,grant_id,work_id,policy_operation_id,state,summary,error_code,error_message,logs_json,evidence_json,wait_for_device,revision,created_at,updated_at"

const delegationDecisionColumns = "id,item_id,step_id,owner,kind,title,prompt,options_json,recommended_key,allow_default_continue,default_disallow_reason,timeout_sec,deadline_at,quiet_paused,user_held,state,chosen_key,chosen_by,answer_text,revision,created_at,updated_at"

func scanDelegationStep(row scanner) (DelegationStep, error) {
	var st DelegationStep
	var logsRaw, evRaw string
	var waitInt int
	err := row.Scan(
		&st.ID, &st.ItemID, &st.Owner, &st.Seq, &st.Title, &st.Kind,
		&st.AccessMode, &st.EstimatedCalls, &st.AdapterID, &st.DeviceID,
		&st.DeviceName, &st.ProjectID, &st.GrantID, &st.WorkID,
		&st.PolicyOperationID, &st.State, &st.Summary, &st.ErrorCode,
		&st.ErrorMessage, &logsRaw, &evRaw, &waitInt, &st.Revision,
		&st.CreatedAt, &st.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return st, ErrNotFound
	}
	if err != nil {
		return st, err
	}
	st.WaitForDevice = waitInt != 0
	st.Logs = []string{}
	st.Evidence = map[string]any{}
	_ = json.Unmarshal([]byte(logsRaw), &st.Logs)
	_ = json.Unmarshal([]byte(evRaw), &st.Evidence)
	return st, nil
}

func scanDelegationDecision(row scanner) (DelegationDecision, error) {
	var d DelegationDecision
	var optsRaw string
	var allowInt, quietInt, heldInt int
	err := row.Scan(
		&d.ID, &d.ItemID, &d.StepID, &d.Owner, &d.Kind, &d.Title,
		&d.Prompt, &optsRaw, &d.RecommendedKey, &allowInt,
		&d.DefaultDisallowReason, &d.TimeoutSec, &d.DeadlineAt,
		&quietInt, &heldInt, &d.State, &d.ChosenKey, &d.ChosenBy,
		&d.AnswerText, &d.Revision, &d.CreatedAt, &d.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return d, ErrNotFound
	}
	if err != nil {
		return d, err
	}
	d.AllowDefaultContinue = allowInt != 0
	d.QuietPaused = quietInt != 0
	d.UserHeld = heldInt != 0
	d.Options = []DelegationDecisionOption{}
	_ = json.Unmarshal([]byte(optsRaw), &d.Options)
	return d, nil
}

func loadItemChildrenTx(q delegationReader, owner string, item *DelegationItem, quarantined bool) error {
	item.Quarantined = quarantined
	stepRows, err := q.Query(
		"SELECT "+delegationStepColumns+" FROM deermate_delegation_steps WHERE owner=? AND item_id=? ORDER BY seq ASC, id ASC",
		owner, item.ID,
	)
	if err != nil {
		return err
	}
	steps := []DelegationStep{}
	for stepRows.Next() {
		st, scanErr := scanDelegationStep(stepRows)
		if scanErr != nil {
			stepRows.Close()
			return scanErr
		}
		steps = append(steps, st)
	}
	if err := stepRows.Err(); err != nil {
		stepRows.Close()
		return err
	}
	stepRows.Close()

	decRows, err := q.Query(
		"SELECT "+delegationDecisionColumns+" FROM deermate_delegation_decisions WHERE owner=? AND item_id=? ORDER BY created_at ASC, id ASC",
		owner, item.ID,
	)
	if err != nil {
		return err
	}
	decs := []DelegationDecision{}
	for decRows.Next() {
		d, scanErr := scanDelegationDecision(decRows)
		if scanErr != nil {
			decRows.Close()
			return scanErr
		}
		decs = append(decs, d)
	}
	if err := decRows.Err(); err != nil {
		decRows.Close()
		return err
	}
	decRows.Close()

	pds := loadLinkedPolicyDecisions(q, owner, steps)
	for i := range steps {
		steps[i].ExecutorVisible = StepExecutorVisible(*item, steps[i], decs, pds)
	}
	item.Steps = steps
	item.Decisions = decs
	item.ItemState, item.NeedsReason = DeriveItemState(
		item.BriefStatus, item.StopRequestedAt, item.StopConfirmedAt, item.Delivery.AdoptedAt,
		item.Steps, item.Decisions, pds,
	)
	return nil
}

func loadLinkedPolicyDecisions(q delegationReader, owner string, steps []DelegationStep) []PolicyDecision {
	opIDs := []string{}
	workIDs := []string{}
	for _, st := range steps {
		if st.PolicyOperationID != "" && !slices.Contains(opIDs, st.PolicyOperationID) {
			opIDs = append(opIDs, st.PolicyOperationID)
		}
		if st.WorkID != "" && !slices.Contains(workIDs, st.WorkID) {
			workIDs = append(workIDs, st.WorkID)
		}
	}
	if len(opIDs) == 0 && len(workIDs) == 0 {
		return nil
	}
	rows, err := q.Query(
		"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE owner=? AND state IN ('pending_approval','outcome_unknown') LIMIT 100",
		owner,
	)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := []PolicyDecision{}
	for rows.Next() {
		pd, scanErr := scanPolicyDecision(rows)
		if scanErr != nil {
			continue
		}
		if slices.Contains(opIDs, pd.OperationID) || (pd.WorkID != "" && slices.Contains(workIDs, pd.WorkID)) {
			out = append(out, pd)
		}
	}
	return out
}

func recomputeBriefFlags(brief *DelegationBrief, steps []DelegationStep) {
	readOnly := true
	hasOutbound := false
	totalCalls := 0
	for _, st := range steps {
		if st.AccessMode != "read_only" {
			readOnly = false
		}
		if st.AccessMode == "outbound" {
			hasOutbound = true
		}
		if st.EstimatedCalls > 0 {
			totalCalls += st.EstimatedCalls
		} else {
			totalCalls++
		}
	}
	brief.ReadOnly = readOnly
	brief.HasOutbound = hasOutbound
	if brief.EstimatedCalls < totalCalls {
		brief.EstimatedCalls = totalCalls
	}
}

func lookupDelegationOpTx(tx *sql.Tx, owner, opKind, opID string) (string, string, bool, error) {
	var targetID, reqHash string
	err := tx.QueryRow(
		"SELECT target_id, request_hash FROM deermate_delegation_ops WHERE owner=? AND op_kind=? AND operation_id=?",
		owner, opKind, opID,
	).Scan(&targetID, &reqHash)
	if errors.Is(err, sql.ErrNoRows) {
		return "", "", false, nil
	}
	if err != nil {
		return "", "", false, err
	}
	return targetID, reqHash, true, nil
}

func recordDelegationOpTx(tx *sql.Tx, owner, opKind, opID, targetID, reqHash string, nowUnix int64) error {
	_, err := tx.Exec(
		"INSERT INTO deermate_delegation_ops(owner, op_kind, operation_id, target_id, request_hash, created_at) VALUES(?,?,?,?,?,?)",
		owner, opKind, opID, targetID, reqHash, nowUnix,
	)
	return err
}

func saveDelegationItemStateTx(tx *sql.Tx, item *DelegationItem, nowUnix int64) error {
	briefBytes, _ := json.Marshal(item.Brief)
	deliveryBytes, _ := json.Marshal(item.Delivery)
	oldRev := item.Revision
	item.Revision++
	item.UpdatedAt = nowUnix
	res, err := tx.Exec(
		`UPDATE deermate_delegation_items
		 SET template=?, title=?, goal=?, brief_status=?, item_state=?, needs_reason=?,
		     brief_json=?, delivery_json=?, stop_requested_at=?, stop_confirmed_at=?,
		     revision=?, updated_at=?
		 WHERE owner=? AND id=? AND revision=?`,
		item.Template, item.Title, item.Goal, item.BriefStatus, item.ItemState, item.NeedsReason,
		string(briefBytes), string(deliveryBytes), item.StopRequestedAt, item.StopConfirmedAt,
		item.Revision, item.UpdatedAt, item.Owner, item.ID, oldRev,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n != 1 {
		return ErrConflict
	}
	return nil
}

func insertDelegationStepTx(tx *sql.Tx, st DelegationStep) error {
	logsBytes, _ := json.Marshal(nonNilStrings(st.Logs))
	evBytes, _ := json.Marshal(nonNilMap(st.Evidence))
	_, err := tx.Exec(
		`INSERT INTO deermate_delegation_steps
		 (id,item_id,owner,seq,title,kind,access_mode,estimated_calls,adapter_id,device_id,device_name,project_id,grant_id,work_id,policy_operation_id,state,summary,error_code,error_message,logs_json,evidence_json,wait_for_device,revision,created_at,updated_at)
		 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
		st.ID, st.ItemID, st.Owner, st.Seq, st.Title, st.Kind, st.AccessMode, st.EstimatedCalls,
		st.AdapterID, st.DeviceID, st.DeviceName, st.ProjectID, st.GrantID, st.WorkID, st.PolicyOperationID,
		st.State, st.Summary, st.ErrorCode, st.ErrorMessage, string(logsBytes), string(evBytes),
		boolInt(st.WaitForDevice), st.Revision, st.CreatedAt, st.UpdatedAt,
	)
	return err
}

func nonNilStrings(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func shortItemTitle(goal string) string {
	cleaned := strings.TrimSpace(strings.ReplaceAll(goal, "\n", " "))
	runes := []rune(cleaned)
	if len(runes) > 36 {
		return string(runes[:36])
	}
	if cleaned == "" {
		return "未命名事项"
	}
	return cleaned
}
