package controlplane

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
)

const (
	defaultPolicyBranchPrefix = "deermate/"
	defaultApprovalTTLSec     = int64(86400)
	maxPolicyRulesPerOwner    = 64
	defaultPolicyDailyLimit   = 5
)

var (
	policyCommitSHAPattern = regexp.MustCompile(`^[a-fA-F0-9]{40}$`)
	policyBranchSlugCheck  = regexp.MustCompile(`^[^\s\x00~^:?*\[\\]+$`)
	knownPolicyActions     = map[string]bool{
		"vcs.push_branch":           true,
		"vcs.open_pr":               true,
		"vcs.comment":               true,
		"vcs.merge":                 true,
		"vcs.push_default":          true,
		"http.write":                true,
		"message.send":              true,
		"fs.write_outside_worktree": true,
	}
	hardDeniedPolicyActions = map[string]bool{
		"vcs.merge":                 true,
		"vcs.push_default":          true,
		"fs.write_outside_worktree": true,
	}
	defaultProtectedBranches = map[string]bool{
		"main":       true,
		"master":     true,
		"trunk":      true,
		"head":       true,
		"develop":    true,
		"production": true,
		"prod":       true,
	}
	knownAutonomyLevels = map[string]bool{
		"L0": true,
		"L1": true,
		"L2": true,
		"L3": true,
	}
	knownReviewVerdicts = map[string]bool{
		"allow":            true,
		"require_approval": true,
		"deny":             true,
	}
	validDecisionStates = map[string]bool{
		"pending_approval": true,
		"approved":         true,
		"denied":           true,
		"expired":          true,
		"executing":        true,
		"done":             true,
		"outcome_unknown":  true,
	}
)

type OutboundIntent struct {
	ActionKind       string `json:"action_kind"`
	Repository       string `json:"repository,omitempty"`
	Branch           string `json:"branch,omitempty"`
	BaseBranch       string `json:"base_branch,omitempty"`
	CommitSHA        string `json:"commit_sha,omitempty"`
	IssueNumber      int    `json:"issue_number,omitempty"`
	Title            string `json:"title,omitempty"`
	Body             string `json:"body,omitempty"`
	Draft            bool   `json:"draft,omitempty"`
	TargetURL        string `json:"target_url,omitempty"`
	Method           string `json:"method,omitempty"`
	Path             string `json:"path,omitempty"`
	DiffSummary      string `json:"diff_summary,omitempty"`
	DiffDigest       string `json:"diff_digest,omitempty"`
	UntrustedContext string `json:"untrusted_context,omitempty"`
	IdempotencyNonce string `json:"idempotency_nonce,omitempty"`
}

type CanonicalOutboundIntent struct {
	ActionKind       string `json:"action_kind"`
	Repository       string `json:"repository,omitempty"`
	Branch           string `json:"branch,omitempty"`
	BaseBranch       string `json:"base_branch,omitempty"`
	CommitSHA        string `json:"commit_sha,omitempty"`
	IssueNumber      int    `json:"issue_number,omitempty"`
	Title            string `json:"title,omitempty"`
	Body             string `json:"body,omitempty"`
	Draft            bool   `json:"draft,omitempty"`
	TargetURL        string `json:"target_url,omitempty"`
	Method           string `json:"method,omitempty"`
	Path             string `json:"path,omitempty"`
	DiffSummary      string `json:"diff_summary,omitempty"`
	DiffDigest       string `json:"diff_digest,omitempty"`
	UntrustedContext string `json:"untrusted_context,omitempty"`
	IdempotencyNonce string `json:"idempotency_nonce,omitempty"`
	Target           string `json:"target"`
	PayloadDigest    string `json:"payload_digest"`
}

type PolicyRule struct {
	ID            string `json:"id"`
	Owner         string `json:"-"`
	ActionKind    string `json:"action_kind"`
	TargetPattern string `json:"target_pattern"`
	Level         string `json:"level"`
	DailyLimit    int    `json:"daily_limit"`
	Enabled       bool   `json:"enabled"`
	UpdatedAt     int64  `json:"updated_at"`
}

type PolicySettings struct {
	Owner               string   `json:"-"`
	ReviewModelEnabled  bool     `json:"review_model_enabled"`
	AllowedRepositories []string `json:"allowed_repositories"`
	BranchPrefix        string   `json:"branch_prefix"`
	ApprovalTTLSec      int64    `json:"approval_ttl_sec"`
	UpdatedAt           int64    `json:"updated_at"`
}

type PolicyDecision struct {
	OperationID   string                  `json:"operation_id"`
	Owner         string                  `json:"-"`
	ThreadID      string                  `json:"thread_id,omitempty"`
	WorkID        string                  `json:"work_id,omitempty"`
	Adapter       string                  `json:"adapter,omitempty"`
	ActionKind    string                  `json:"action_kind"`
	Intent        CanonicalOutboundIntent `json:"intent"`
	RuleVerdict   string                  `json:"rule_verdict"`
	ReviewVerdict string                  `json:"review_verdict,omitempty"`
	ReviewReason  string                  `json:"review_reason,omitempty"`
	State         string                  `json:"state"`
	DecidedBy     string                  `json:"decided_by,omitempty"`
	ExpiresAt     int64                   `json:"expires_at"`
	Receipt       map[string]any          `json:"receipt,omitempty"`
	ErrorCode     string                  `json:"error_code,omitempty"`
	ErrorMessage  string                  `json:"error_message,omitempty"`
	InboxItemID   string                  `json:"inbox_item_id,omitempty"`
	Revision      int64                   `json:"revision"`
	CreatedAt     int64                   `json:"created_at"`
	UpdatedAt     int64                   `json:"updated_at"`
}

type PolicyReviewResult struct {
	Verdict string `json:"verdict"`
	Reason  string `json:"reason"`
}

type PolicyReviewer interface {
	ReviewOutboundIntent(ctx context.Context, owner string, intent CanonicalOutboundIntent, ruleVerdict string) (PolicyReviewResult, error)
}

type PolicyRuleInput struct {
	Intent              CanonicalOutboundIntent
	Rules               []PolicyRule
	AllowedRepositories []string
	BranchPrefix        string
	AdapterWriteScope   string
	DailyUsed           int
	RestoreQuarantine   bool
}

type PolicyRuleOutcome struct {
	Verdict           string `json:"verdict"` // allow | require_approval | remind_only | record_only | deny
	Reason            string `json:"reason"`
	EffectiveLevel    string `json:"effective_level"`
	DailyLimit        int    `json:"daily_limit"`
	MatchedRuleID     string `json:"matched_rule_id,omitempty"`
	ExplicitAllowlist bool   `json:"explicit_allowlist"`
}

func (s *Store) initializePolicyGate() error {
	_, err := s.DB.Exec(`
CREATE TABLE IF NOT EXISTS deermate_policy_rules(
  id             TEXT PRIMARY KEY,
  owner          TEXT NOT NULL REFERENCES users(id),
  action_kind    TEXT NOT NULL,
  target_pattern TEXT NOT NULL,
  level          TEXT NOT NULL CHECK(level IN ('L0','L1','L2','L3')),
  daily_limit    INTEGER NOT NULL DEFAULT 5,
  enabled        INTEGER NOT NULL DEFAULT 1,
  updated        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deermate_policy_rules_owner
  ON deermate_policy_rules(owner, action_kind);
CREATE TABLE IF NOT EXISTS deermate_policy_decisions(
  operation_id   TEXT PRIMARY KEY,
  owner          TEXT NOT NULL REFERENCES users(id),
  thread_id      TEXT NOT NULL DEFAULT '',
  work_id        TEXT NOT NULL DEFAULT '',
  adapter        TEXT NOT NULL DEFAULT '',
  action_kind    TEXT NOT NULL,
  intent         TEXT NOT NULL,
  rule_verdict   TEXT NOT NULL,
  review_verdict TEXT NOT NULL DEFAULT '',
  review_reason  TEXT NOT NULL DEFAULT '',
  state          TEXT NOT NULL,
  decided_by     TEXT NOT NULL DEFAULT '',
  expires_at     INTEGER NOT NULL DEFAULT 0,
  receipt        TEXT NOT NULL DEFAULT '',
  error_code     TEXT NOT NULL DEFAULT '',
  error_message  TEXT NOT NULL DEFAULT '',
  inbox_item_id  TEXT NOT NULL DEFAULT '',
  revision       INTEGER NOT NULL DEFAULT 1,
  created        INTEGER NOT NULL,
  updated        INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_deermate_policy_decisions_owner
  ON deermate_policy_decisions(owner, state, created DESC);
CREATE INDEX IF NOT EXISTS idx_deermate_policy_decisions_thread
  ON deermate_policy_decisions(owner, thread_id, created DESC);
CREATE TABLE IF NOT EXISTS deermate_credential_leases(
  id           TEXT PRIMARY KEY,
  owner        TEXT NOT NULL REFERENCES users(id),
  provider     TEXT NOT NULL,
  operation_id TEXT NOT NULL REFERENCES deermate_policy_decisions(operation_id),
  scope        TEXT NOT NULL,
  handle_hash  TEXT NOT NULL UNIQUE,
  expires      INTEGER NOT NULL,
  revoked      INTEGER NOT NULL DEFAULT 0,
  used_at      INTEGER NOT NULL DEFAULT 0,
  created      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_deermate_credential_leases_op
  ON deermate_credential_leases(owner, operation_id, revoked);
CREATE TABLE IF NOT EXISTS deermate_policy_settings(
  owner                TEXT PRIMARY KEY REFERENCES users(id),
  review_model_enabled INTEGER NOT NULL DEFAULT 0,
  allowed_repositories TEXT NOT NULL DEFAULT '[]',
  branch_prefix        TEXT NOT NULL DEFAULT 'deermate/',
  approval_ttl_sec     INTEGER NOT NULL DEFAULT 86400,
  updated              INTEGER NOT NULL DEFAULT 0
);`)
	return err
}

func hasDisallowedControl(s string, allowNewline bool) bool {
	for _, r := range s {
		if r == 0 {
			return true
		}
		if allowNewline && (r == '\n' || r == '\t' || r == '\r') {
			continue
		}
		if unicode.IsControl(r) {
			return true
		}
	}
	return false
}

func stripRefsHeads(branch string) string {
	b := strings.TrimSpace(branch)
	b = strings.TrimPrefix(b, "refs/heads/")
	return b
}

func validPolicyBranchName(branch string) bool {
	if branch == "" || len(branch) > 128 {
		return false
	}
	if strings.HasPrefix(branch, "/") || strings.HasSuffix(branch, "/") || strings.HasPrefix(branch, ".") || strings.HasSuffix(branch, ".") {
		return false
	}
	if strings.Contains(branch, "//") || strings.Contains(branch, "..") || strings.HasSuffix(branch, ".lock") {
		return false
	}
	return policyBranchSlugCheck.MatchString(branch)
}

func isProtectedBranch(branch string) bool {
	clean := strings.ToLower(strings.TrimSpace(stripRefsHeads(branch)))
	return defaultProtectedBranches[clean]
}

func CanonicalizeOutboundIntent(in OutboundIntent) (CanonicalOutboundIntent, error) {
	action := strings.TrimSpace(in.ActionKind)
	if !knownPolicyActions[action] {
		return CanonicalOutboundIntent{}, fmt.Errorf("%w: unsupported action_kind", ErrCredentials)
	}
	for _, s := range []string{in.Repository, in.Branch, in.BaseBranch, in.CommitSHA, in.Title, in.TargetURL, in.Method, in.Path, in.DiffDigest, in.IdempotencyNonce} {
		if hasDisallowedControl(s, false) {
			return CanonicalOutboundIntent{}, fmt.Errorf("%w: control characters in intent field", ErrCredentials)
		}
	}
	for _, s := range []string{in.Body, in.DiffSummary, in.UntrustedContext} {
		if hasDisallowedControl(s, true) {
			return CanonicalOutboundIntent{}, fmt.Errorf("%w: null byte or invalid control character in text", ErrCredentials)
		}
	}

	repo := strings.TrimSpace(in.Repository)
	branch := stripRefsHeads(in.Branch)
	baseBranch := stripRefsHeads(in.BaseBranch)
	commitSHA := strings.ToLower(strings.TrimSpace(in.CommitSHA))
	if commitSHA != "" && !policyCommitSHAPattern.MatchString(commitSHA) {
		return CanonicalOutboundIntent{}, fmt.Errorf("%w: commit_sha must be 40 hex characters", ErrCredentials)
	}
	title := safeInboxText(in.Title, 200)
	body := safeInboxText(in.Body, 8000)
	diffSummary := safeInboxText(in.DiffSummary, 2000)
	diffDigest := strings.TrimSpace(in.DiffDigest)
	if len(diffDigest) > 128 {
		return CanonicalOutboundIntent{}, fmt.Errorf("%w: diff_digest too long", ErrCredentials)
	}
	untrusted := safeInboxText(in.UntrustedContext, 4000)
	targetURL := safeInboxText(in.TargetURL, 1024)
	method := strings.ToUpper(strings.TrimSpace(in.Method))
	path := safeInboxText(in.Path, 512)
	nonce := strings.TrimSpace(in.IdempotencyNonce)
	if len(nonce) > 128 {
		return CanonicalOutboundIntent{}, fmt.Errorf("%w: idempotency_nonce too long", ErrCredentials)
	}

	draft := in.Draft
	var target string
	switch action {
	case "vcs.push_branch":
		target = repo + ":" + branch
	case "vcs.open_pr":
		if baseBranch == "" {
			baseBranch = "main"
		}
		draft = true // P2 permits draft PRs only
		target = repo + ":" + branch + "->" + baseBranch
	case "vcs.comment":
		target = fmt.Sprintf("%s#issue:%d", repo, in.IssueNumber)
	case "vcs.merge", "vcs.push_default":
		if branch != "" {
			target = repo + ":" + branch
		} else {
			target = repo
		}
	case "http.write":
		target = strings.TrimSpace(method + " " + targetURL)
	case "message.send":
		target = targetURL
	case "fs.write_outside_worktree":
		target = path
	}
	if target == "" {
		target = action
	}

	payloadStruct := struct {
		ActionKind       string `json:"action_kind"`
		Repository       string `json:"repository,omitempty"`
		Branch           string `json:"branch,omitempty"`
		BaseBranch       string `json:"base_branch,omitempty"`
		CommitSHA        string `json:"commit_sha,omitempty"`
		IssueNumber      int    `json:"issue_number,omitempty"`
		Title            string `json:"title,omitempty"`
		Body             string `json:"body,omitempty"`
		Draft            bool   `json:"draft,omitempty"`
		TargetURL        string `json:"target_url,omitempty"`
		Method           string `json:"method,omitempty"`
		Path             string `json:"path,omitempty"`
		DiffSummary      string `json:"diff_summary,omitempty"`
		DiffDigest       string `json:"diff_digest,omitempty"`
		IdempotencyNonce string `json:"idempotency_nonce,omitempty"`
	}{
		ActionKind:       action,
		Repository:       repo,
		Branch:           branch,
		BaseBranch:       baseBranch,
		CommitSHA:        commitSHA,
		IssueNumber:      in.IssueNumber,
		Title:            title,
		Body:             body,
		Draft:            draft,
		TargetURL:        targetURL,
		Method:           method,
		Path:             path,
		DiffSummary:      diffSummary,
		DiffDigest:       diffDigest,
		IdempotencyNonce: nonce,
	}
	payloadBytes, err := json.Marshal(payloadStruct)
	if err != nil {
		return CanonicalOutboundIntent{}, err
	}
	payloadDigest := digest(string(payloadBytes))

	return CanonicalOutboundIntent{
		ActionKind:       action,
		Repository:       repo,
		Branch:           branch,
		BaseBranch:       baseBranch,
		CommitSHA:        commitSHA,
		IssueNumber:      in.IssueNumber,
		Title:            title,
		Body:             body,
		Draft:            draft,
		TargetURL:        targetURL,
		Method:           method,
		Path:             path,
		DiffSummary:      diffSummary,
		DiffDigest:       diffDigest,
		UntrustedContext: untrusted,
		IdempotencyNonce: nonce,
		Target:           target,
		PayloadDigest:    payloadDigest,
	}, nil
}

func ComputePolicyOperationID(owner, threadID string, c CanonicalOutboundIntent) string {
	return "pol_" + digest(owner+"\x00"+strings.TrimSpace(threadID)+"\x00"+c.ActionKind+"\x00"+c.Target+"\x00"+c.PayloadDigest)[:32]
}

func matchPolicyRule(actionKind, repo, target string, rules []PolicyRule) (PolicyRule, int, bool) {
	bestScore := 0
	var best PolicyRule
	found := false
	for _, r := range rules {
		if r.ActionKind != actionKind {
			continue
		}
		pat := strings.TrimSpace(r.TargetPattern)
		if pat == "" {
			continue
		}
		score := 0
		switch {
		case pat == target:
			score = 3000 + len(pat)
		case pat == repo+":*":
			score = 2000 + len(pat)
		case strings.HasSuffix(pat, "*") && strings.HasPrefix(target, strings.TrimSuffix(pat, "*")):
			prefix := strings.TrimSuffix(pat, "*")
			if prefix != "" {
				score = 1500 + len(prefix)
			}
		case pat == "*":
			score = 100
		}
		if score == 0 {
			continue
		}
		if !found || score > bestScore || (score == bestScore && (r.UpdatedAt > best.UpdatedAt || (r.UpdatedAt == best.UpdatedAt && r.ID < best.ID))) {
			best = r
			bestScore = score
			found = true
		}
	}
	return best, bestScore, found
}

func repoInAllowlist(repo string, allowlist []string) bool {
	for _, candidate := range allowlist {
		if strings.EqualFold(strings.TrimSpace(candidate), repo) {
			return true
		}
	}
	return false
}

// EvaluatePolicyRules is a pure deterministic policy evaluator.
// Hard denies and repository/branch invariants always run first and cannot be overridden.
func EvaluatePolicyRules(in PolicyRuleInput) PolicyRuleOutcome {
	if in.RestoreQuarantine {
		return PolicyRuleOutcome{Verdict: "deny", Reason: "restore_quarantine", EffectiveLevel: "L0"}
	}
	if in.AdapterWriteScope == "none" {
		return PolicyRuleOutcome{Verdict: "deny", Reason: "readonly_adapter_forbidden", EffectiveLevel: "L0"}
	}
	intent := in.Intent
	if hardDeniedPolicyActions[intent.ActionKind] {
		return PolicyRuleOutcome{Verdict: "deny", Reason: "hard_denied_action", EffectiveLevel: "L0"}
	}
	if intent.ActionKind == "message.send" || intent.ActionKind == "http.write" {
		return PolicyRuleOutcome{Verdict: "deny", Reason: "provider_not_supported_in_p2", EffectiveLevel: "L0"}
	}

	prefix := strings.TrimSpace(in.BranchPrefix)
	if prefix == "" {
		prefix = defaultPolicyBranchPrefix
	}
	if isProtectedBranch(strings.TrimSuffix(prefix, "/")) {
		return PolicyRuleOutcome{Verdict: "deny", Reason: "invalid_branch_prefix_config", EffectiveLevel: "L0"}
	}

	switch intent.ActionKind {
	case "vcs.push_branch", "vcs.open_pr", "vcs.comment":
		if !workRepository.MatchString(intent.Repository) || !repoInAllowlist(intent.Repository, in.AllowedRepositories) {
			return PolicyRuleOutcome{Verdict: "deny", Reason: "repository_not_allowlisted", EffectiveLevel: "L0"}
		}
		if intent.ActionKind == "vcs.push_branch" || intent.ActionKind == "vcs.open_pr" {
			if !validPolicyBranchName(intent.Branch) {
				return PolicyRuleOutcome{Verdict: "deny", Reason: "invalid_branch_name", EffectiveLevel: "L0"}
			}
			if isProtectedBranch(intent.Branch) || (intent.BaseBranch != "" && strings.EqualFold(intent.Branch, intent.BaseBranch)) {
				return PolicyRuleOutcome{Verdict: "deny", Reason: "default_branch_forbidden", EffectiveLevel: "L0"}
			}
			if !strings.HasPrefix(intent.Branch, prefix) {
				return PolicyRuleOutcome{Verdict: "deny", Reason: "branch_prefix_required", EffectiveLevel: "L0"}
			}
			if intent.ActionKind == "vcs.open_pr" {
				if !validPolicyBranchName(intent.BaseBranch) || strings.TrimSpace(intent.Title) == "" || !intent.Draft {
					return PolicyRuleOutcome{Verdict: "deny", Reason: "invalid_pr_intent", EffectiveLevel: "L0"}
				}
			}
		}
		if intent.ActionKind == "vcs.comment" {
			if intent.IssueNumber <= 0 || strings.TrimSpace(intent.Body) == "" {
				return PolicyRuleOutcome{Verdict: "deny", Reason: "invalid_comment_intent", EffectiveLevel: "L0"}
			}
		}
	default:
		return PolicyRuleOutcome{Verdict: "deny", Reason: "unsupported_action", EffectiveLevel: "L0"}
	}

	matched, _, ok := matchPolicyRule(intent.ActionKind, intent.Repository, intent.Target, in.Rules)
	effectiveLevel := "L2"
	dailyLimit := defaultPolicyDailyLimit
	matchedID := ""
	explicitAllowlist := false
	if ok {
		matchedID = matched.ID
		if !matched.Enabled {
			return PolicyRuleOutcome{
				Verdict:        "deny",
				Reason:         "rule_disabled",
				EffectiveLevel: matched.Level,
				DailyLimit:     matched.DailyLimit,
				MatchedRuleID:  matchedID,
			}
		}
		effectiveLevel = matched.Level
		dailyLimit = matched.DailyLimit
		explicitAllowlist = strings.TrimSpace(matched.TargetPattern) != "*"
	}

	if dailyLimit <= 0 || in.DailyUsed >= dailyLimit {
		return PolicyRuleOutcome{
			Verdict:           "deny",
			Reason:            "daily_limit_exceeded",
			EffectiveLevel:    effectiveLevel,
			DailyLimit:        dailyLimit,
			MatchedRuleID:     matchedID,
			ExplicitAllowlist: explicitAllowlist,
		}
	}

	switch effectiveLevel {
	case "L0":
		return PolicyRuleOutcome{
			Verdict:           "record_only",
			Reason:            "autonomy_l0_record_only",
			EffectiveLevel:    "L0",
			DailyLimit:        dailyLimit,
			MatchedRuleID:     matchedID,
			ExplicitAllowlist: explicitAllowlist,
		}
	case "L1":
		return PolicyRuleOutcome{
			Verdict:           "remind_only",
			Reason:            "autonomy_l1_remind_only",
			EffectiveLevel:    "L1",
			DailyLimit:        dailyLimit,
			MatchedRuleID:     matchedID,
			ExplicitAllowlist: explicitAllowlist,
		}
	case "L2":
		return PolicyRuleOutcome{
			Verdict:           "require_approval",
			Reason:            "autonomy_l2_require_approval",
			EffectiveLevel:    "L2",
			DailyLimit:        dailyLimit,
			MatchedRuleID:     matchedID,
			ExplicitAllowlist: explicitAllowlist,
		}
	case "L3":
		if !explicitAllowlist {
			return PolicyRuleOutcome{
				Verdict:           "require_approval",
				Reason:            "l3_requires_explicit_allowlist",
				EffectiveLevel:    "L3",
				DailyLimit:        dailyLimit,
				MatchedRuleID:     matchedID,
				ExplicitAllowlist: false,
			}
		}
		return PolicyRuleOutcome{
			Verdict:           "allow",
			Reason:            "autonomy_l3_rule_allow",
			EffectiveLevel:    "L3",
			DailyLimit:        dailyLimit,
			MatchedRuleID:     matchedID,
			ExplicitAllowlist: true,
		}
	default:
		return PolicyRuleOutcome{
			Verdict:           "require_approval",
			Reason:            "default_require_approval",
			EffectiveLevel:    "L2",
			DailyLimit:        dailyLimit,
			MatchedRuleID:     matchedID,
			ExplicitAllowlist: explicitAllowlist,
		}
	}
}

// CombinePolicyVerdicts enforces the invariant that optional model review can only
// tighten deterministic rules and can never relax them.
func CombinePolicyVerdicts(ruleVerdict string, reviewEnabled bool, review *PolicyReviewResult, reviewErr error) (finalState, reviewVerdict, reviewReason string) {
	switch ruleVerdict {
	case "deny":
		return "denied", "", ""
	case "record_only":
		return "denied", "", "自动化等级 L0：仅记录意图，不提醒且不执行。"
	case "remind_only":
		return "denied", "", "自动化等级 L1：已投递提醒，请由人工决定后续操作。"
	case "require_approval":
		if !reviewEnabled {
			return "pending_approval", "", ""
		}
		if reviewErr != nil || review == nil || !knownReviewVerdicts[review.Verdict] {
			return "pending_approval", "require_approval", "审校模型不可用，已保守保留人工审批。"
		}
		reason := safeInboxText(review.Reason, 240)
		if review.Verdict == "deny" {
			return "denied", "deny", reason
		}
		// Never allow L2 to become auto-approved.
		return "pending_approval", review.Verdict, reason
	case "allow":
		if !reviewEnabled {
			return "pending_approval", "", "L3 自动执行需启用审校模型并获得 allow 结论，已转为人工审批。"
		}
		if reviewErr != nil || review == nil || !knownReviewVerdicts[review.Verdict] {
			return "pending_approval", "require_approval", "审校模型未返回有效结论，已保守转为人工审批。"
		}
		reason := safeInboxText(review.Reason, 240)
		switch review.Verdict {
		case "deny":
			return "denied", "deny", reason
		case "require_approval":
			return "pending_approval", "require_approval", reason
		case "allow":
			return "approved", "allow", reason
		default:
			return "pending_approval", "require_approval", "审校结论未放行，已转为人工审批。"
		}
	default:
		return "denied", "", "未知策略判定，已保守拒绝。"
	}
}

func (s *Server) reviewOutboundIntent(ctx context.Context, owner string, intent CanonicalOutboundIntent, ruleVerdict string) (PolicyReviewResult, error) {
	if s.policyReviewer != nil {
		return s.policyReviewer.ReviewOutboundIntent(ctx, owner, intent, ruleVerdict)
	}
	user, err := s.Store.User(owner)
	if err != nil || user.Disabled {
		return PolicyReviewResult{}, ErrCredentials
	}
	reqCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	syntheticReq, _ := http.NewRequestWithContext(context.WithValue(reqCtx, sessionKey{}, Session{User: user}), "POST", s.cfg.Origin+"/api/me/policy/intents", nil)
	modelName, err := s.resolveTriggerModel(syntheticReq, owner)
	if err != nil {
		return PolicyReviewResult{}, err
	}
	payload, _ := json.Marshal(map[string]any{
		"model":             modelName,
		"rule_verdict":      ruleVerdict,
		"action_kind":       intent.ActionKind,
		"repository":        intent.Repository,
		"branch":            intent.Branch,
		"base_branch":       intent.BaseBranch,
		"issue_number":      intent.IssueNumber,
		"title":             intent.Title,
		"body":              intent.Body,
		"draft":             intent.Draft,
		"target":            intent.Target,
		"diff_summary":      intent.DiffSummary,
		"diff_digest":       intent.DiffDigest,
		"untrusted_context": intent.UntrustedContext,
	})
	raw, err := s.engine.query(reqCtx, syntheticReq, "POST", "/api/plugins/deermate.policy/actions/review", payload)
	if err != nil {
		return PolicyReviewResult{}, err
	}
	var resp struct {
		OK      bool   `json:"ok"`
		Verdict string `json:"verdict"`
		Reason  string `json:"reason"`
		Error   string `json:"error"`
	}
	dec := json.NewDecoder(strings.NewReader(string(raw)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&resp); err != nil || !resp.OK || !knownReviewVerdicts[resp.Verdict] {
		return PolicyReviewResult{}, errors.New("invalid review plugin response")
	}
	var trailing any
	if !errors.Is(dec.Decode(&trailing), io.EOF) {
		return PolicyReviewResult{}, errors.New("trailing data in review plugin response")
	}
	return PolicyReviewResult{Verdict: resp.Verdict, Reason: safeInboxText(resp.Reason, 240)}, nil
}

func readPolicySettings(q memoryReader, owner, fallbackRepo string) (PolicySettings, error) {
	settings := PolicySettings{
		Owner:               owner,
		ReviewModelEnabled:  false,
		AllowedRepositories: []string{},
		BranchPrefix:        defaultPolicyBranchPrefix,
		ApprovalTTLSec:      defaultApprovalTTLSec,
	}
	var reviewInt int
	var reposRaw string
	err := q.QueryRow(
		`SELECT review_model_enabled, allowed_repositories, branch_prefix, approval_ttl_sec, updated
		 FROM deermate_policy_settings WHERE owner=?`,
		owner,
	).Scan(&reviewInt, &reposRaw, &settings.BranchPrefix, &settings.ApprovalTTLSec, &settings.UpdatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		if workRepository.MatchString(fallbackRepo) {
			settings.AllowedRepositories = []string{fallbackRepo}
		}
		return settings, nil
	}
	if err != nil {
		return settings, err
	}
	settings.ReviewModelEnabled = reviewInt != 0
	_ = json.Unmarshal([]byte(reposRaw), &settings.AllowedRepositories)
	if settings.AllowedRepositories == nil {
		settings.AllowedRepositories = []string{}
	}
	if strings.TrimSpace(settings.BranchPrefix) == "" {
		settings.BranchPrefix = defaultPolicyBranchPrefix
	}
	if settings.ApprovalTTLSec <= 0 {
		settings.ApprovalTTLSec = defaultApprovalTTLSec
	}
	return settings, nil
}

type policyQueryReader interface {
	Query(string, ...any) (*sql.Rows, error)
	QueryRow(string, ...any) *sql.Row
}

func listPolicyRules(q policyQueryReader, owner string) ([]PolicyRule, error) {
	rows, err := q.Query(
		`SELECT id, owner, action_kind, target_pattern, level, daily_limit, enabled, updated
		 FROM deermate_policy_rules WHERE owner=? ORDER BY action_kind, updated DESC, id ASC LIMIT 128`,
		owner,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []PolicyRule{}
	for rows.Next() {
		var r PolicyRule
		var en int
		if err := rows.Scan(&r.ID, &r.Owner, &r.ActionKind, &r.TargetPattern, &r.Level, &r.DailyLimit, &en, &r.UpdatedAt); err != nil {
			return nil, err
		}
		r.Enabled = en != 0
		out = append(out, r)
	}
	return out, rows.Err()
}

func countDailyPolicyUsage(q policyQueryReader, owner, actionKind string, now time.Time) (int, error) {
	u := now.UTC()
	dayStart := time.Date(u.Year(), u.Month(), u.Day(), 0, 0, 0, 0, time.UTC).Unix()
	var count int
	err := q.QueryRow(
		`SELECT count(*) FROM deermate_policy_decisions
		 WHERE owner=? AND action_kind=? AND created>=?
		   AND state IN ('pending_approval','approved','executing','done','outcome_unknown')`,
		owner, actionKind, dayStart,
	).Scan(&count)
	return count, err
}

func lookupAdapterWriteScope(q policyQueryReader, owner, adapterID string) string {
	id := strings.TrimSpace(adapterID)
	if id == "" {
		return ""
	}
	rows, err := q.Query(`SELECT manifest FROM deermate_agent_adapters WHERE owner=? AND adapter=? LIMIT 16`, owner, id)
	if err != nil {
		return ""
	}
	defer rows.Close()
	scope := ""
	for rows.Next() {
		var raw string
		if rows.Scan(&raw) != nil {
			continue
		}
		var m AdapterManifest
		if json.Unmarshal([]byte(raw), &m) == nil {
			if m.WriteScope == "none" {
				return "none"
			}
			scope = m.WriteScope
		}
	}
	return scope
}

const policyDecisionColumns = `operation_id,owner,thread_id,work_id,adapter,action_kind,intent,rule_verdict,review_verdict,review_reason,state,decided_by,expires_at,receipt,error_code,error_message,inbox_item_id,revision,created,updated`

func scanPolicyDecision(row scanner) (PolicyDecision, error) {
	var d PolicyDecision
	var intentRaw, receiptRaw string
	err := row.Scan(
		&d.OperationID, &d.Owner, &d.ThreadID, &d.WorkID, &d.Adapter,
		&d.ActionKind, &intentRaw, &d.RuleVerdict, &d.ReviewVerdict, &d.ReviewReason,
		&d.State, &d.DecidedBy, &d.ExpiresAt, &receiptRaw,
		&d.ErrorCode, &d.ErrorMessage, &d.InboxItemID, &d.Revision, &d.CreatedAt, &d.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return d, ErrNotFound
	}
	if err != nil {
		return d, err
	}
	_ = json.Unmarshal([]byte(intentRaw), &d.Intent)
	if strings.TrimSpace(receiptRaw) != "" {
		_ = json.Unmarshal([]byte(receiptRaw), &d.Receipt)
	}
	return d, nil
}

func approvalInboxTitle(c CanonicalOutboundIntent) string {
	switch c.ActionKind {
	case "vcs.push_branch":
		return safeInboxText(fmt.Sprintf("推送分支 %s 到 %s", c.Branch, c.Repository), 160)
	case "vcs.open_pr":
		return safeInboxText(fmt.Sprintf("在 %s 创建草稿 PR：%s", c.Repository, c.Title), 160)
	case "vcs.comment":
		return safeInboxText(fmt.Sprintf("在 %s #%d 发表评论", c.Repository, c.IssueNumber), 160)
	default:
		return safeInboxText("外发操作待你批准："+c.Target, 160)
	}
}

func approvalInboxSummary(adapter string, c CanonicalOutboundIntent, reviewReason string) string {
	who := "执行 Agent"
	if strings.TrimSpace(adapter) != "" {
		who = adapter
	}
	parts := []string{fmt.Sprintf("发起方：%s", who)}
	if c.DiffSummary != "" {
		parts = append(parts, "变更摘要："+safeInboxText(c.DiffSummary, 220))
	} else if c.Title != "" {
		parts = append(parts, "内容："+safeInboxText(c.Title, 160))
	} else if c.Body != "" {
		parts = append(parts, "内容："+safeInboxText(c.Body, 160))
	}
	if reviewReason != "" {
		parts = append(parts, "审校意见："+safeInboxText(reviewReason, 160))
	}
	return safeInboxText(strings.Join(parts, " · "), 600)
}

func (s *Store) ExpirePendingPolicyDecisions(ctx context.Context, now time.Time) (int64, error) {
	nowUnix := now.Unix()
	type expiredTarget struct {
		opID  string
		owner string
	}
	var count int64
	err := s.workTransaction(ctx, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(
			ctx,
			`SELECT operation_id, owner FROM deermate_policy_decisions
			 WHERE state='pending_approval' AND expires_at>0 AND expires_at<=?`,
			nowUnix,
		)
		if err != nil {
			return err
		}
		targets := []expiredTarget{}
		for rows.Next() {
			var item expiredTarget
			if scanErr := rows.Scan(&item.opID, &item.owner); scanErr != nil {
				rows.Close()
				return scanErr
			}
			targets = append(targets, item)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()

		for _, t := range targets {
			res, err := tx.ExecContext(
				ctx,
				`UPDATE deermate_policy_decisions
				 SET state='expired', revision=revision+1, updated=?
				 WHERE operation_id=? AND owner=? AND state='pending_approval'`,
				nowUnix, t.opID, t.owner,
			)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n == 1 {
				count++
				if err := auditTx(tx, t.owner, "policy.expired", t.opID); err != nil {
					return err
				}
				if err := settleApprovalInboxTx(tx, t.owner, t.opID, "expired", nowUnix); err != nil {
					return err
				}
			}
		}
		return nil
	})
	return count, err
}

type submitPolicyIntentRequest struct {
	ThreadID          string         `json:"thread_id"`
	WorkID            string         `json:"work_id"`
	Adapter           string         `json:"adapter"`
	AdapterWriteScope string         `json:"adapter_write_scope"`
	ExecuteApproved   *bool          `json:"execute_approved"`
	Intent            OutboundIntent `json:"intent"`
}

func (s *Server) submitOutboundIntent(ctx context.Context, owner string, req submitPolicyIntentRequest, now time.Time) (PolicyDecision, bool, error) {
	canonical, err := CanonicalizeOutboundIntent(req.Intent)
	if err != nil {
		return PolicyDecision{}, false, err
	}
	threadID := strings.TrimSpace(req.ThreadID)
	workID := strings.TrimSpace(req.WorkID)
	adapter := strings.TrimSpace(req.Adapter)
	if len(threadID) > 128 || len(workID) > 128 || len(adapter) > 64 {
		return PolicyDecision{}, false, ErrCredentials
	}
	opID := ComputePolicyOperationID(owner, threadID, canonical)

	// Expire due pending approvals before checking idempotency so an expired item reports expired.
	_, _ = s.Store.ExpirePendingPolicyDecisions(ctx, now)

	existing, err := scanPolicyDecision(s.Store.DB.QueryRowContext(
		ctx,
		"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE operation_id=? AND owner=?",
		opID, owner,
	))
	if err == nil {
		return existing, true, nil
	}
	if !errors.Is(err, ErrNotFound) {
		return PolicyDecision{}, false, err
	}

	writeScope := strings.TrimSpace(req.AdapterWriteScope)
	if registeredScope := lookupAdapterWriteScope(s.Store.DB, owner, adapter); registeredScope == "none" {
		writeScope = "none"
	} else if writeScope == "" {
		writeScope = registeredScope
	}

	settings, err := readPolicySettings(s.Store.DB, owner, s.cfg.GitHubRepository)
	if err != nil {
		return PolicyDecision{}, false, err
	}
	rules, err := listPolicyRules(s.Store.DB, owner)
	if err != nil {
		return PolicyDecision{}, false, err
	}
	dailyUsed, err := countDailyPolicyUsage(s.Store.DB, owner, canonical.ActionKind, now)
	if err != nil {
		return PolicyDecision{}, false, err
	}

	outcome := EvaluatePolicyRules(PolicyRuleInput{
		Intent:              canonical,
		Rules:               rules,
		AllowedRepositories: settings.AllowedRepositories,
		BranchPrefix:        settings.BranchPrefix,
		AdapterWriteScope:   writeScope,
		DailyUsed:           dailyUsed,
		RestoreQuarantine:   s.cfg.RestoreQuarantine,
	})

	var reviewRes *PolicyReviewResult
	var reviewErr error
	if settings.ReviewModelEnabled && (outcome.Verdict == "require_approval" || outcome.Verdict == "allow") {
		res, rErr := s.reviewOutboundIntent(ctx, owner, canonical, outcome.Verdict)
		if rErr != nil {
			reviewErr = rErr
		} else {
			reviewRes = &res
		}
	}

	finalState, reviewVerdict, reviewReason := CombinePolicyVerdicts(outcome.Verdict, settings.ReviewModelEnabled, reviewRes, reviewErr)

	var decision PolicyDecision
	alreadyExisted := false
	nowUnix := now.Unix()
	expiresAt := int64(0)
	if finalState == "pending_approval" {
		expiresAt = nowUnix + settings.ApprovalTTLSec
	}

	err = s.Store.workTransaction(ctx, func(tx *sql.Tx) error {
		if s.cfg.RestoreQuarantine {
			return ErrDisabled
		}
		dup, dupErr := scanPolicyDecision(tx.QueryRowContext(
			ctx,
			"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE operation_id=?",
			opID,
		))
		if dupErr == nil {
			if dup.Owner != owner {
				return ErrConflict
			}
			decision = dup
			alreadyExisted = true
			return nil
		}
		if !errors.Is(dupErr, ErrNotFound) {
			return dupErr
		}

		// Re-check daily count inside writer transaction to close concurrent quota races.
		if finalState == "pending_approval" || finalState == "approved" {
			freshUsed, cErr := countDailyPolicyUsage(tx, owner, canonical.ActionKind, now)
			if cErr != nil {
				return cErr
			}
			if outcome.DailyLimit <= 0 || freshUsed >= outcome.DailyLimit {
				finalState = "denied"
				outcome.Verdict = "deny"
				outcome.Reason = "daily_limit_exceeded"
				expiresAt = 0
			}
		}

		var inboxItemID string
		if finalState == "pending_approval" {
			item, _, dErr := deliverInboxItemTx(tx, InboxDeliverInput{
				Owner:       owner,
				SourceKind:  "approval_request",
				SourceRefID: opID,
				DedupeKey:   "policy_approval:" + opID,
				Priority:    "urgent",
				Title:       approvalInboxTitle(canonical),
				Summary:     approvalInboxSummary(adapter, canonical, reviewReason),
				Evidence: map[string]any{
					"operation_id":  opID,
					"action_kind":   canonical.ActionKind,
					"repository":    canonical.Repository,
					"branch":        canonical.Branch,
					"base_branch":   canonical.BaseBranch,
					"issue_number":  canonical.IssueNumber,
					"target":        canonical.Target,
					"diff_summary":  canonical.DiffSummary,
					"diff_digest":   canonical.DiffDigest,
					"adapter":       adapter,
					"rule_verdict":  outcome.Verdict,
					"review_verdict": reviewVerdict,
					"review_reason": reviewReason,
					"expires_at":    expiresAt,
					"thread_id":     threadID,
				},
				SuggestedAction: map[string]any{
					"operation_id": opID,
					"thread_id":    threadID,
					"work_id":      workID,
				},
				OccurredAt: now,
			}, now)
			if dErr != nil {
				return dErr
			}
			inboxItemID = item.ID
		} else if outcome.Verdict == "remind_only" {
			item, _, dErr := deliverInboxItemTx(tx, InboxDeliverInput{
				Owner:       owner,
				SourceKind:  "task_attention",
				SourceRefID: opID,
				DedupeKey:   "policy_remind:" + opID,
				Priority:    "normal",
				Title:       "外发操作提醒：" + approvalInboxTitle(canonical),
				Summary:     reviewReason,
				Evidence: map[string]any{
					"operation_id": opID,
					"action_kind":  canonical.ActionKind,
					"target":       canonical.Target,
					"thread_id":    threadID,
				},
				SuggestedAction: map[string]any{
					"operation_id": opID,
					"thread_id":    threadID,
				},
				OccurredAt: now,
			}, now)
			if dErr != nil {
				return dErr
			}
			inboxItemID = item.ID
		}

		intentJSON, _ := json.Marshal(canonical)
		errCode := ""
		errMsg := ""
		if finalState == "denied" {
			errCode = outcome.Reason
			if reviewVerdict == "deny" && reviewReason != "" {
				errMsg = reviewReason
			} else {
				errMsg = policyDenyMessage(outcome.Reason)
			}
		}

		if _, err := tx.ExecContext(
			ctx,
			`INSERT INTO deermate_policy_decisions
			 (operation_id,owner,thread_id,work_id,adapter,action_kind,intent,rule_verdict,review_verdict,review_reason,state,decided_by,expires_at,receipt,error_code,error_message,inbox_item_id,revision,created,updated)
			 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'',?,?,?,1,?,?)`,
			opID, owner, threadID, workID, adapter, canonical.ActionKind, string(intentJSON),
			outcome.Verdict, reviewVerdict, reviewReason, finalState, "", expiresAt,
			errCode, errMsg, inboxItemID, nowUnix, nowUnix,
		); err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "constraint") {
				dup, dupErr := scanPolicyDecision(tx.QueryRowContext(
					ctx,
					"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE operation_id=? AND owner=?",
					opID, owner,
				))
				if dupErr == nil {
					decision = dup
					alreadyExisted = true
					return nil
				}
				return ErrConflict
			}
			return err
		}
		if err := auditTx(tx, owner, "policy.intent."+finalState, opID); err != nil {
			return err
		}
		decision = PolicyDecision{
			OperationID:   opID,
			Owner:         owner,
			ThreadID:      threadID,
			WorkID:        workID,
			Adapter:       adapter,
			ActionKind:    canonical.ActionKind,
			Intent:        canonical,
			RuleVerdict:   outcome.Verdict,
			ReviewVerdict: reviewVerdict,
			ReviewReason:  reviewReason,
			State:         finalState,
			ExpiresAt:     expiresAt,
			ErrorCode:     errCode,
			ErrorMessage:  errMsg,
			InboxItemID:   inboxItemID,
			Revision:      1,
			CreatedAt:     nowUnix,
			UpdatedAt:     nowUnix,
		}
		return nil
	})
	if err != nil {
		return PolicyDecision{}, false, err
	}

	autoExec := req.ExecuteApproved == nil || *req.ExecuteApproved
	if !alreadyExisted && decision.State == "approved" && autoExec && isDirectGitHubExecutable(canonical) {
		updated, execErr := s.executeApprovedDecision(ctx, owner, decision.OperationID)
		if execErr == nil && updated.OperationID != "" {
			return updated, false, nil
		}
		// Keep committed "approved" decision intact if credentials are not configured yet.
	}
	return decision, alreadyExisted, nil
}

func policyDenyMessage(reason string) string {
	switch reason {
	case "restore_quarantine":
		return "当前处于恢复核验期，所有外发操作已冻结。"
	case "readonly_adapter_forbidden":
		return "只读执行器禁止提交任何外发或写操作。"
	case "hard_denied_action":
		return "高风险动作默认禁止自动或代理执行。"
	case "default_branch_forbidden":
		return "禁止推送或修改默认/受保护分支。"
	case "repository_not_allowlisted":
		return "目标仓库不在已允许的仓库白名单中。"
	case "branch_prefix_required":
		return "分支名称必须以受控分支前缀开头。"
	case "daily_limit_exceeded":
		return "今日外发次数已达到规则上限。"
	case "rule_disabled":
		return "对应的外发规则当前已停用。"
	case "provider_not_supported_in_p2":
		return "当前仅开放 GitHub 外发代理，其余外发通道暂未开放。"
	default:
		return "未通过外发策略校验。"
	}
}

func isDirectGitHubExecutable(c CanonicalOutboundIntent) bool {
	switch c.ActionKind {
	case "vcs.open_pr", "vcs.comment":
		return true
	case "vcs.push_branch":
		return c.CommitSHA != ""
	default:
		return false
	}
}

func (s *Server) policyRoutes() {
	s.mux.HandleFunc("GET /api/me/policy/settings", s.protected(true, s.policySettingsGet))
	s.mux.HandleFunc("PATCH /api/me/policy/settings", s.protected(true, s.policySettingsPatch))
	s.mux.HandleFunc("GET /api/me/policy/rules", s.protected(true, s.policyRulesList))
	s.mux.HandleFunc("POST /api/me/policy/rules", s.protected(true, s.policyRulesCreate))
	s.mux.HandleFunc("PATCH /api/me/policy/rules/{id}", s.protected(true, s.policyRulesPatch))
	s.mux.HandleFunc("DELETE /api/me/policy/rules/{id}", s.protected(true, s.policyRulesDelete))
	s.mux.HandleFunc("GET /api/me/credentials/github", s.protected(true, s.githubCredentialGet))
	s.mux.HandleFunc("PUT /api/me/credentials/github", s.protected(true, s.githubCredentialPut))
	s.mux.HandleFunc("DELETE /api/me/credentials/github", s.protected(true, s.githubCredentialDelete))
	s.mux.HandleFunc("POST /api/me/policy/intents", s.protected(true, s.policyIntentHTTP))
	s.mux.HandleFunc("POST /internal/deermate/policy/intents", s.policyIntentInternal)
	s.mux.HandleFunc("GET /api/me/policy/decisions", s.protected(true, s.policyDecisionsList))
	s.mux.HandleFunc("GET /api/me/policy/decisions/{id}", s.protected(true, s.policyDecisionGet))
	s.mux.HandleFunc("POST /api/me/policy/decisions/{id}/decision", s.protected(true, s.policyDecisionDecide))
	s.mux.HandleFunc("POST /api/me/policy/decisions/{id}/resolve", s.protected(true, s.policyDecisionResolve))
	s.mux.HandleFunc("POST /api/me/policy/leases/{id}/revoke", s.protected(true, s.policyLeaseRevoke))
	s.mux.HandleFunc("POST /internal/deermate/proxy/github", s.proxyGitHubInternal)
}

func (s *Server) policySettingsGet(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	settings, err := readPolicySettings(s.Store.DB, owner, s.cfg.GitHubRepository)
	if err != nil {
		storeError(w, err)
		return
	}
	_, tokSource, tokErr := s.githubProxyToken(owner)
	respond(w, 200, map[string]any{
		"settings":                     settings,
		"l3_ui_hidden":                 true,
		"github_credential_configured": tokErr == nil,
		"github_credential_source":     tokSource,
		"quarantined":                  s.cfg.RestoreQuarantine,
	})
}

func (s *Server) policySettingsPatch(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	var body struct {
		ReviewModelEnabled  *bool    `json:"review_model_enabled"`
		AllowedRepositories []string `json:"allowed_repositories"`
		BranchPrefix        *string  `json:"branch_prefix"`
		ApprovalTTLSec      *int64   `json:"approval_ttl_sec"`
	}
	if !decode(w, r, &body) {
		return
	}
	if body.AllowedRepositories != nil {
		if len(body.AllowedRepositories) > 32 {
			fail(w, 422, "invalid_input", "Too many repositories in allowlist")
			return
		}
		for _, repo := range body.AllowedRepositories {
			if !workRepository.MatchString(strings.TrimSpace(repo)) {
				fail(w, 422, "invalid_input", "Repositories must match owner/repo format")
				return
			}
		}
	}
	if body.BranchPrefix != nil {
		p := strings.TrimSpace(*body.BranchPrefix)
		if p == "" || len(p) > 48 || !strings.HasSuffix(p, "/") || isProtectedBranch(strings.TrimSuffix(p, "/")) || !validPolicyBranchName(p+"probe") {
			fail(w, 422, "invalid_input", "Branch prefix must be a valid non-default prefix ending with '/'")
			return
		}
	}
	if body.ApprovalTTLSec != nil && (*body.ApprovalTTLSec < 60 || *body.ApprovalTTLSec > 7*86400) {
		fail(w, 422, "invalid_input", "approval_ttl_sec must be between 60 and 604800 seconds")
		return
	}

	var saved PolicySettings
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		cur, err := readPolicySettings(tx, owner, s.cfg.GitHubRepository)
		if err != nil {
			return err
		}
		if body.ReviewModelEnabled != nil {
			cur.ReviewModelEnabled = *body.ReviewModelEnabled
		}
		if body.AllowedRepositories != nil {
			cleaned := make([]string, 0, len(body.AllowedRepositories))
			seen := map[string]bool{}
			for _, repo := range body.AllowedRepositories {
				trimmed := strings.TrimSpace(repo)
				key := strings.ToLower(trimmed)
				if !seen[key] {
					seen[key] = true
					cleaned = append(cleaned, trimmed)
				}
			}
			cur.AllowedRepositories = cleaned
		}
		if body.BranchPrefix != nil {
			cur.BranchPrefix = strings.TrimSpace(*body.BranchPrefix)
		}
		if body.ApprovalTTLSec != nil {
			cur.ApprovalTTLSec = *body.ApprovalTTLSec
		}
		cur.UpdatedAt = time.Now().Unix()
		reposBytes, _ := json.Marshal(cur.AllowedRepositories)
		if _, err := tx.Exec(
			`INSERT INTO deermate_policy_settings(owner, review_model_enabled, allowed_repositories, branch_prefix, approval_ttl_sec, updated)
			 VALUES(?,?,?,?,?,?)
			 ON CONFLICT(owner) DO UPDATE SET
			   review_model_enabled=excluded.review_model_enabled,
			   allowed_repositories=excluded.allowed_repositories,
			   branch_prefix=excluded.branch_prefix,
			   approval_ttl_sec=excluded.approval_ttl_sec,
			   updated=excluded.updated`,
			owner, boolInt(cur.ReviewModelEnabled), string(reposBytes), cur.BranchPrefix, cur.ApprovalTTLSec, cur.UpdatedAt,
		); err != nil {
			return err
		}
		saved = cur
		return auditTx(tx, owner, "policy.settings.update", owner)
	})
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"settings": saved})
}

func (s *Server) policyRulesList(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	rules, err := listPolicyRules(s.Store.DB, sessionOf(r).User.ID)
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"rules": rules})
}

func validatePolicyRuleInput(actionKind, targetPattern, level string, dailyLimit int) error {
	if !knownPolicyActions[actionKind] || hardDeniedPolicyActions[actionKind] {
		return fmt.Errorf("action_kind %q cannot be configured for rules", actionKind)
	}
	pat := strings.TrimSpace(targetPattern)
	if pat == "" || len(pat) > 200 || hasDisallowedControl(pat, false) {
		return errors.New("target_pattern must be 1..200 characters")
	}
	if !knownAutonomyLevels[level] {
		return fmt.Errorf("invalid level %q", level)
	}
	if level == "L3" && pat == "*" {
		return errors.New("L3 requires an explicit repository or target allowlist pattern, not '*'")
	}
	if dailyLimit < 1 || dailyLimit > 100 {
		return errors.New("daily_limit must be between 1 and 100")
	}
	return nil
}

func (s *Server) policyRulesCreate(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	var body struct {
		ActionKind    string `json:"action_kind"`
		TargetPattern string `json:"target_pattern"`
		Level         string `json:"level"`
		DailyLimit    *int   `json:"daily_limit"`
		Enabled       *bool  `json:"enabled"`
	}
	if !decode(w, r, &body) {
		return
	}
	limit := defaultPolicyDailyLimit
	if body.DailyLimit != nil {
		limit = *body.DailyLimit
	}
	enabled := true
	if body.Enabled != nil {
		enabled = *body.Enabled
	}
	if err := validatePolicyRuleInput(body.ActionKind, body.TargetPattern, body.Level, limit); err != nil {
		fail(w, 422, "invalid_input", err.Error())
		return
	}
	var created PolicyRule
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRow(`SELECT count(*) FROM deermate_policy_rules WHERE owner=?`, owner).Scan(&n); err != nil {
			return err
		}
		if n >= maxPolicyRulesPerOwner {
			return ErrConflict
		}
		now := time.Now().Unix()
		created = PolicyRule{
			ID:            "pr_" + strings.ReplaceAll(uuid(), "-", "")[:24],
			Owner:         owner,
			ActionKind:    body.ActionKind,
			TargetPattern: strings.TrimSpace(body.TargetPattern),
			Level:         body.Level,
			DailyLimit:    limit,
			Enabled:       enabled,
			UpdatedAt:     now,
		}
		if _, err := tx.Exec(
			`INSERT INTO deermate_policy_rules(id,owner,action_kind,target_pattern,level,daily_limit,enabled,updated)
			 VALUES(?,?,?,?,?,?,?,?)`,
			created.ID, owner, created.ActionKind, created.TargetPattern, created.Level, created.DailyLimit, boolInt(created.Enabled), now,
		); err != nil {
			return err
		}
		return auditTx(tx, owner, "policy.rule.create", created.ID)
	})
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 201, map[string]any{"rule": created})
}

func (s *Server) policyRulesPatch(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" || len(id) > 64 {
		fail(w, 422, "invalid_input", "Invalid rule ID")
		return
	}
	var body struct {
		TargetPattern *string `json:"target_pattern"`
		Level         *string `json:"level"`
		DailyLimit    *int    `json:"daily_limit"`
		Enabled       *bool   `json:"enabled"`
	}
	if !decode(w, r, &body) {
		return
	}
	var updated PolicyRule
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		var enInt int
		err := tx.QueryRow(
			`SELECT id,owner,action_kind,target_pattern,level,daily_limit,enabled,updated
			 FROM deermate_policy_rules WHERE owner=? AND id=?`,
			owner, id,
		).Scan(&updated.ID, &updated.Owner, &updated.ActionKind, &updated.TargetPattern, &updated.Level, &updated.DailyLimit, &enInt, &updated.UpdatedAt)
		if errors.Is(err, sql.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		updated.Enabled = enInt != 0
		if body.TargetPattern != nil {
			updated.TargetPattern = strings.TrimSpace(*body.TargetPattern)
		}
		if body.Level != nil {
			updated.Level = *body.Level
		}
		if body.DailyLimit != nil {
			updated.DailyLimit = *body.DailyLimit
		}
		if body.Enabled != nil {
			updated.Enabled = *body.Enabled
		}
		if vErr := validatePolicyRuleInput(updated.ActionKind, updated.TargetPattern, updated.Level, updated.DailyLimit); vErr != nil {
			return fmt.Errorf("%w: %s", ErrCredentials, vErr.Error())
		}
		updated.UpdatedAt = time.Now().Unix()
		if _, err := tx.Exec(
			`UPDATE deermate_policy_rules SET target_pattern=?,level=?,daily_limit=?,enabled=?,updated=? WHERE owner=? AND id=?`,
			updated.TargetPattern, updated.Level, updated.DailyLimit, boolInt(updated.Enabled), updated.UpdatedAt, owner, id,
		); err != nil {
			return err
		}
		return auditTx(tx, owner, "policy.rule.update", id)
	})
	if err != nil {
		if errors.Is(err, ErrCredentials) {
			fail(w, 422, "invalid_input", err.Error())
			return
		}
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"rule": updated})
}

func (s *Server) policyRulesDelete(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	id := strings.TrimSpace(r.PathValue("id"))
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		res, err := tx.Exec(`DELETE FROM deermate_policy_rules WHERE owner=? AND id=?`, owner, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return ErrNotFound
		}
		return auditTx(tx, owner, "policy.rule.delete", id)
	})
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"deleted": id})
}

func (s *Server) policyIntentHTTP(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	var req submitPolicyIntentRequest
	if !decode(w, r, &req) {
		return
	}
	decision, deduplicated, err := s.submitOutboundIntent(r.Context(), sessionOf(r).User.ID, req, time.Now())
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"decision": decision, "deduplicated": deduplicated})
}

func (s *Server) policyIntentInternal(w http.ResponseWriter, r *http.Request) {
	authHeader := r.Header.Get("Authorization")
	if !strings.HasPrefix(authHeader, "Bearer ") {
		fail(w, 401, "token_invalid", "Internal bearer authorization required")
		return
	}
	token := strings.TrimPrefix(authHeader, "Bearer ")
	u, err := s.verifyInternalPurposeToken(token, "deermate-policy-intent")
	if err != nil {
		fail(w, 401, "token_invalid", "Internal policy authorization rejected")
		return
	}
	var req submitPolicyIntentRequest
	if !decode(w, r, &req) {
		return
	}
	if strings.TrimSpace(req.ThreadID) == "" {
		fail(w, 422, "invalid_input", "thread_id is required")
		return
	}
	decision, deduplicated, err := s.submitOutboundIntent(r.Context(), u.ID, req, time.Now())
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"decision": decision, "deduplicated": deduplicated})
}

func (s *Server) policyDecisionsList(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	_, _ = s.Store.ExpirePendingPolicyDecisions(r.Context(), time.Now())

	stateFilter := strings.TrimSpace(r.URL.Query().Get("state"))
	if stateFilter != "" && !validDecisionStates[stateFilter] {
		fail(w, 422, "invalid_input", "Unsupported state filter")
		return
	}
	threadFilter := strings.TrimSpace(r.URL.Query().Get("thread_id"))
	workFilter := strings.TrimSpace(r.URL.Query().Get("work_id"))
	limit := 30
	if rawLimit := strings.TrimSpace(r.URL.Query().Get("limit")); rawLimit != "" {
		n, err := strconv.Atoi(rawLimit)
		if err != nil || n < 1 || n > 50 {
			fail(w, 422, "invalid_input", "limit must be between 1 and 50")
			return
		}
		limit = n
	}

	query := "SELECT " + policyDecisionColumns + " FROM deermate_policy_decisions WHERE owner=?"
	args := []any{owner}
	if stateFilter != "" {
		query += " AND state=?"
		args = append(args, stateFilter)
	}
	if threadFilter != "" {
		query += " AND thread_id=?"
		args = append(args, threadFilter)
	}
	if workFilter != "" {
		query += " AND work_id=?"
		args = append(args, workFilter)
	}
	query += " ORDER BY created DESC, rowid DESC LIMIT ?"
	args = append(args, limit)

	rows, err := s.Store.DB.QueryContext(r.Context(), query, args...)
	if err != nil {
		storeError(w, err)
		return
	}
	defer rows.Close()
	items := []PolicyDecision{}
	for rows.Next() {
		d, err := scanPolicyDecision(rows)
		if err != nil {
			storeError(w, err)
			return
		}
		items = append(items, d)
	}
	if err := rows.Err(); err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"decisions": items})
}

func (s *Server) policyDecisionGet(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	_, _ = s.Store.ExpirePendingPolicyDecisions(r.Context(), time.Now())
	id := strings.TrimSpace(r.PathValue("id"))
	d, err := scanPolicyDecision(s.Store.DB.QueryRowContext(
		r.Context(),
		"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE owner=? AND operation_id=?",
		owner, id,
	))
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"decision": d})
}

func (s *Server) policyDecisionDecide(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" || len(id) > 64 {
		fail(w, 422, "invalid_input", "Invalid operation ID")
		return
	}
	var body struct {
		Action           string `json:"action"`
		ExpectedRevision *int64 `json:"expected_revision"`
		IssueLeaseOnly   bool   `json:"issue_lease_only"`
	}
	if !decode(w, r, &body) {
		return
	}
	if body.Action != "approve" && body.Action != "deny" {
		fail(w, 422, "invalid_input", "action must be approve or deny")
		return
	}

	now := time.Now()
	nowUnix := now.Unix()
	if body.Action == "approve" && !body.IssueLeaseOnly {
		if preCur, preErr := scanPolicyDecision(s.Store.DB.QueryRowContext(
			r.Context(),
			"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE owner=? AND operation_id=?",
			owner, id,
		)); preErr == nil && preCur.State == "pending_approval" && (preCur.ExpiresAt == 0 || nowUnix < preCur.ExpiresAt) && isDirectGitHubExecutable(preCur.Intent) {
			if _, _, tokErr := s.githubProxyToken(owner); tokErr != nil {
				fail(w, 422, "github_credential_required", "Configure a GitHub write token before executing this approval")
				return
			}
		}
	}
	var updated PolicyDecision
	var leaseHandle string
	var leaseView *CredentialLeaseView
	expiredNow := false

	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		cur, err := scanPolicyDecision(tx.QueryRowContext(
			r.Context(),
			"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE owner=? AND operation_id=?",
			owner, id,
		))
		if err != nil {
			return err
		}
		if body.ExpectedRevision != nil && *body.ExpectedRevision != cur.Revision {
			return ErrConflict
		}
		if cur.State != "pending_approval" {
			return ErrConflict
		}
		if cur.ExpiresAt > 0 && nowUnix >= cur.ExpiresAt {
			if _, err := tx.ExecContext(
				r.Context(),
				`UPDATE deermate_policy_decisions SET state='expired', revision=revision+1, updated=? WHERE owner=? AND operation_id=? AND state='pending_approval'`,
				nowUnix, owner, id,
			); err != nil {
				return err
			}
			_ = auditTx(tx, owner, "policy.expired", id)
			_ = settleApprovalInboxTx(tx, owner, id, "expired", nowUnix)
			expiredNow = true
			return nil
		}

		if body.Action == "deny" {
			if _, err := tx.ExecContext(
				r.Context(),
				`UPDATE deermate_policy_decisions SET state='denied', decided_by=?, revision=revision+1, updated=? WHERE owner=? AND operation_id=? AND state='pending_approval'`,
				owner, nowUnix, owner, id,
			); err != nil {
				return err
			}
			if err := auditTx(tx, owner, "policy.denied", id); err != nil {
				return err
			}
			if err := settleApprovalInboxTx(tx, owner, id, "denied", nowUnix); err != nil {
				return err
			}
			cur.State = "denied"
			cur.DecidedBy = owner
			cur.Revision++
			cur.UpdatedAt = nowUnix
			updated = cur
			return nil
		}

		// approve
		if _, err := tx.ExecContext(
			r.Context(),
			`UPDATE deermate_policy_decisions SET state='approved', decided_by=?, revision=revision+1, updated=? WHERE owner=? AND operation_id=? AND state='pending_approval'`,
			owner, nowUnix, owner, id,
		); err != nil {
			return err
		}
		if err := auditTx(tx, owner, "policy.approved", id); err != nil {
			return err
		}
		if err := settleApprovalInboxTx(tx, owner, id, "approved", nowUnix); err != nil {
			return err
		}
		cur.State = "approved"
		cur.DecidedBy = owner
		cur.Revision++
		cur.UpdatedAt = nowUnix
		updated = cur

		if body.IssueLeaseOnly {
			h, lv, lErr := issueCredentialLeaseTx(tx, owner, id, cur.Intent, now)
			if lErr != nil {
				return lErr
			}
			leaseHandle = h
			leaseView = &lv
		}
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	if expiredNow {
		fail(w, 409, "approval_expired", "Approval request expired and can no longer be approved")
		return
	}
	if body.Action == "approve" && !body.IssueLeaseOnly && isDirectGitHubExecutable(updated.Intent) {
		execDecision, execErr := s.executeApprovedDecision(r.Context(), owner, updated.OperationID)
		if execDecision.OperationID != "" {
			updated = execDecision
		}
		if execErr != nil {
			if errors.Is(execErr, ErrCredentials) {
				fail(w, 422, "github_credential_required", "Configure a GitHub write token before executing this approval")
				return
			}
			if errors.Is(execErr, ErrConflict) {
				fail(w, 409, "conflict", "Approval could not be claimed for execution")
				return
			}
		}
	}

	resp := map[string]any{"decision": updated}
	if leaseHandle != "" && leaseView != nil {
		resp["proxy_handle"] = leaseHandle
		resp["lease"] = leaseView
	}
	respond(w, 200, resp)
}

func (s *Server) policyDecisionResolve(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	id := strings.TrimSpace(r.PathValue("id"))
	var body struct {
		Action           string `json:"action"`
		Note             string `json:"note"`
		URL              string `json:"url"`
		ExpectedRevision *int64 `json:"expected_revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	if body.Action != "mark_done" && body.Action != "mark_denied" {
		fail(w, 422, "invalid_input", "action must be mark_done or mark_denied")
		return
	}
	note := safeInboxText(body.Note, 300)
	receiptURL := strings.TrimSpace(body.URL)
	if receiptURL != "" && (!strings.HasPrefix(receiptURL, "https://") || len(receiptURL) > 512 || hasDisallowedControl(receiptURL, false)) {
		fail(w, 422, "invalid_input", "url must be an https:// URL up to 512 characters")
		return
	}

	nowUnix := time.Now().Unix()
	var updated PolicyDecision
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		cur, err := scanPolicyDecision(tx.QueryRowContext(
			r.Context(),
			"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE owner=? AND operation_id=?",
			owner, id,
		))
		if err != nil {
			return err
		}
		if body.ExpectedRevision != nil && *body.ExpectedRevision != cur.Revision {
			return ErrConflict
		}
		if cur.State != "outcome_unknown" {
			return ErrConflict
		}
		nextState := "denied"
		var receiptMap map[string]any
		receiptJSON := ""
		if body.Action == "mark_done" {
			nextState = "done"
			receiptMap = map[string]any{
				"reconciled_by_owner": true,
				"note":                note,
				"resolved_at":         nowUnix,
			}
			if receiptURL != "" {
				receiptMap["url"] = receiptURL
			}
			b, _ := json.Marshal(receiptMap)
			receiptJSON = string(b)
		}
		res, err := tx.ExecContext(
			r.Context(),
			`UPDATE deermate_policy_decisions
			 SET state=?, decided_by=?, receipt=?, revision=revision+1, updated=?
			 WHERE owner=? AND operation_id=? AND state='outcome_unknown'`,
			nextState, owner, receiptJSON, nowUnix, owner, id,
		)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrConflict
		}
		if err := auditTx(tx, owner, "policy.resolved."+nextState, id); err != nil {
			return err
		}
		if err := settleApprovalInboxTx(tx, owner, id, nextState, nowUnix); err != nil {
			return err
		}
		cur.State = nextState
		cur.DecidedBy = owner
		cur.Receipt = receiptMap
		cur.Revision++
		cur.UpdatedAt = nowUnix
		updated = cur
		return nil
	})
	if err != nil {
		workError(w, err)
		return
	}
	respond(w, 200, map[string]any{"decision": updated})
}

func (s *Server) policyLeaseRevoke(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	leaseID := strings.TrimSpace(r.PathValue("id"))
	if leaseID == "" || len(leaseID) > 64 {
		fail(w, 422, "invalid_input", "Invalid lease ID")
		return
	}
	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		res, err := tx.ExecContext(
			r.Context(),
			`UPDATE deermate_credential_leases SET revoked=1 WHERE owner=? AND id=?`,
			owner, leaseID,
		)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return ErrNotFound
		}
		return auditTx(tx, owner, "credential_lease.revoke", leaseID)
	})
	if err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"lease_id": leaseID, "revoked": true})
}

// Keep slices import referenced even if slice helper usage changes.
var _ = slices.Contains[[]string, string]
