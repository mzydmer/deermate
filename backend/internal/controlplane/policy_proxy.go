package controlplane

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	defaultCredentialLeaseTTL = 10 * time.Minute
	encryptedTokenFilePrefix  = "dmgh1:"
)

type CredentialLeaseView struct {
	ID          string `json:"id"`
	Provider    string `json:"provider"`
	OperationID string `json:"operation_id"`
	Scope       string `json:"scope"`
	ExpiresAt   int64  `json:"expires_at"`
	Revoked     bool   `json:"revoked"`
	UsedAt      int64  `json:"used_at"`
	CreatedAt   int64  `json:"created_at"`
}

type leaseScope struct {
	ActionKind  string   `json:"action_kind"`
	Repository  string   `json:"repository"`
	Methods     []string `json:"methods"`
	Paths       []string `json:"paths"`
	Branch      string   `json:"branch,omitempty"`
	BaseBranch  string   `json:"base_branch,omitempty"`
	CommitSHA   string   `json:"commit_sha,omitempty"`
	IssueNumber int      `json:"issue_number,omitempty"`
	DraftOnly   bool     `json:"draft_only,omitempty"`
}

type proxyGitHubRequest struct {
	ActionKind  string `json:"action_kind"`
	Repository  string `json:"repository"`
	Method      string `json:"method"`
	Path        string `json:"path"`
	Branch      string `json:"branch,omitempty"`
	BaseBranch  string `json:"base_branch,omitempty"`
	CommitSHA   string `json:"commit_sha,omitempty"`
	Force       bool   `json:"force,omitempty"`
	IssueNumber int    `json:"issue_number,omitempty"`
	Title       string `json:"title,omitempty"`
	Body        string `json:"body,omitempty"`
	Draft       *bool  `json:"draft,omitempty"`
}

func (s *Server) githubCredentialKey(owner string) []byte {
	mac := hmac.New(sha256.New, []byte(s.cfg.JWTSecret))
	_, _ = mac.Write([]byte("deermate-github-proxy-v1\x00" + owner))
	return mac.Sum(nil)
}

func (s *Server) encryptedGitHubTokenPath(owner string) string {
	return filepath.Join(s.cfg.GitHubSecretHome, "github-proxy-"+digest(owner)[:16]+".enc")
}

func validGitHubTokenFormat(token string) bool {
	if token == "" || len(token) < 10 || len(token) > 512 {
		return false
	}
	if strings.ContainsAny(token, " \t\r\n\x00") {
		return false
	}
	return true
}

func (s *Server) saveEncryptedGitHubToken(ctx context.Context, owner, token string) error {
	if strings.TrimSpace(s.cfg.GitHubSecretHome) == "" || !validGitHubTokenFormat(token) {
		return ErrCredentials
	}
	if err := os.MkdirAll(s.cfg.GitHubSecretHome, 0700); err != nil {
		return err
	}
	block, err := aes.NewCipher(s.githubCredentialKey(owner))
	if err != nil {
		return err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return err
	}
	aad := []byte("github-proxy-v1:" + owner)
	sealed := gcm.Seal(nonce, nonce, []byte(token), aad)
	encoded := encryptedTokenFilePrefix + base64.StdEncoding.EncodeToString(sealed) + "\n"

	target := s.encryptedGitHubTokenPath(owner)
	tmp := target + ".tmp-" + strings.ReplaceAll(uuid(), "-", "")[:8]
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0600)
	if err != nil {
		return err
	}
	if _, err := f.WriteString(encoded); err != nil {
		f.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := f.Chmod(0600); err != nil {
		f.Close()
		_ = os.Remove(tmp)
		return err
	}
	if err := f.Close(); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	if err := os.Rename(tmp, target); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return s.Store.workTransaction(ctx, func(tx *sql.Tx) error {
		return auditTx(tx, owner, "credential.github.set", "github")
	})
}

func (s *Server) readEncryptedGitHubTokenFile(owner string) (string, bool, error) {
	p := s.encryptedGitHubTokenPath(owner)
	info, err := os.Lstat(p)
	if err != nil {
		if os.IsNotExist(err) {
			return "", false, nil
		}
		return "", false, ErrCredentials
	}
	if !info.Mode().IsRegular() || info.Size() > 8192 || info.Mode().Perm()&0077 != 0 {
		return "", true, ErrCredentials
	}
	raw, err := os.ReadFile(p)
	if err != nil {
		return "", true, ErrCredentials
	}
	trimmed := strings.TrimSpace(string(raw))
	if !strings.HasPrefix(trimmed, encryptedTokenFilePrefix) {
		return "", true, ErrCredentials
	}
	payload, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(trimmed, encryptedTokenFilePrefix))
	if err != nil {
		return "", true, ErrCredentials
	}
	block, err := aes.NewCipher(s.githubCredentialKey(owner))
	if err != nil {
		return "", true, ErrCredentials
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", true, ErrCredentials
	}
	if len(payload) < gcm.NonceSize()+1 {
		return "", true, ErrCredentials
	}
	nonce, ciphertext := payload[:gcm.NonceSize()], payload[gcm.NonceSize():]
	plaintext, err := gcm.Open(nil, nonce, ciphertext, []byte("github-proxy-v1:"+owner))
	if err != nil {
		return "", true, ErrCredentials
	}
	token := string(plaintext)
	if !validGitHubTokenFormat(token) {
		return "", true, ErrCredentials
	}
	return token, true, nil
}

// githubProxyToken loads the owner's write proxy token strictly into process memory.
// It intentionally never falls back to github-read-token so read and write authorities stay separate.
func (s *Server) githubProxyToken(owner string) (token string, source string, err error) {
	if strings.TrimSpace(s.cfg.GitHubSecretHome) == "" {
		return "", "", ErrCredentials
	}
	encTok, exists, encErr := s.readEncryptedGitHubTokenFile(owner)
	if encErr != nil {
		return "", "", ErrCredentials
	}
	if exists {
		return encTok, "encrypted_store", nil
	}

	p := filepath.Join(s.cfg.GitHubSecretHome, "github-write-token")
	info, statErr := os.Lstat(p)
	if statErr != nil || !info.Mode().IsRegular() || info.Size() > 4096 || info.Mode().Perm()&0077 != 0 {
		return "", "", ErrCredentials
	}
	raw, readErr := os.ReadFile(p)
	if readErr != nil {
		return "", "", ErrCredentials
	}
	tok := strings.TrimSpace(string(raw))
	if !validGitHubTokenFormat(tok) {
		return "", "", ErrCredentials
	}
	return tok, "secret_file", nil
}

func (s *Server) deleteEncryptedGitHubToken(ctx context.Context, owner string) error {
	if strings.TrimSpace(s.cfg.GitHubSecretHome) != "" {
		err := os.Remove(s.encryptedGitHubTokenPath(owner))
		if err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	return s.Store.workTransaction(ctx, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `UPDATE deermate_credential_leases SET revoked=1 WHERE owner=? AND provider='github'`, owner); err != nil {
			return err
		}
		return auditTx(tx, owner, "credential.github.delete", "github")
	})
}

func (s *Server) githubCredentialGet(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	owner := sessionOf(r).User.ID
	_, source, err := s.githubProxyToken(owner)
	respond(w, 200, map[string]any{
		"configured":             err == nil,
		"source":                 source,
		"secret_home_configured": strings.TrimSpace(s.cfg.GitHubSecretHome) != "",
	})
}

func (s *Server) githubCredentialPut(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	if strings.TrimSpace(s.cfg.GitHubSecretHome) == "" {
		fail(w, 422, "github_secret_home_missing", "Configure DEERMATE_GITHUB_SECRET_HOME before storing credentials")
		return
	}
	var body struct {
		Token string `json:"token"`
	}
	if !decode(w, r, &body) {
		return
	}
	if !validGitHubTokenFormat(body.Token) {
		fail(w, 422, "invalid_input", "Token must be 10..512 non-whitespace characters")
		return
	}
	if err := s.saveEncryptedGitHubToken(r.Context(), sessionOf(r).User.ID, body.Token); err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"configured": true, "source": "encrypted_store"})
}

func (s *Server) githubCredentialDelete(w http.ResponseWriter, r *http.Request) {
	if !s.workAccess(w, r) {
		return
	}
	if err := s.deleteEncryptedGitHubToken(r.Context(), sessionOf(r).User.ID); err != nil {
		storeError(w, err)
		return
	}
	respond(w, 200, map[string]any{"configured": false})
}

func buildGitHubLeaseScope(c CanonicalOutboundIntent) (leaseScope, error) {
	if !workRepository.MatchString(c.Repository) {
		return leaseScope{}, fmt.Errorf("%w: invalid repository", ErrCredentials)
	}
	switch c.ActionKind {
	case "vcs.push_branch":
		if !validPolicyBranchName(c.Branch) || isProtectedBranch(c.Branch) {
			return leaseScope{}, fmt.Errorf("%w: invalid branch for push lease", ErrCredentials)
		}
		return leaseScope{
			ActionKind: c.ActionKind,
			Repository: c.Repository,
			Methods:    []string{"POST", "PATCH"},
			Paths: []string{
				"/repos/" + c.Repository + "/git/refs",
				"/repos/" + c.Repository + "/git/refs/heads/" + c.Branch,
			},
			Branch:    c.Branch,
			CommitSHA: c.CommitSHA,
		}, nil
	case "vcs.open_pr":
		if !validPolicyBranchName(c.Branch) || isProtectedBranch(c.Branch) || !validPolicyBranchName(c.BaseBranch) || !c.Draft {
			return leaseScope{}, fmt.Errorf("%w: invalid draft PR lease scope", ErrCredentials)
		}
		return leaseScope{
			ActionKind: c.ActionKind,
			Repository: c.Repository,
			Methods:    []string{"POST"},
			Paths:      []string{"/repos/" + c.Repository + "/pulls"},
			Branch:     c.Branch,
			BaseBranch: c.BaseBranch,
			DraftOnly:  true,
		}, nil
	case "vcs.comment":
		if c.IssueNumber <= 0 {
			return leaseScope{}, fmt.Errorf("%w: invalid issue_number for comment lease", ErrCredentials)
		}
		return leaseScope{
			ActionKind:  c.ActionKind,
			Repository:  c.Repository,
			Methods:     []string{"POST"},
			Paths:       []string{fmt.Sprintf("/repos/%s/issues/%d/comments", c.Repository, c.IssueNumber)},
			IssueNumber: c.IssueNumber,
		}, nil
	default:
		return leaseScope{}, fmt.Errorf("%w: unsupported action for GitHub lease", ErrCredentials)
	}
}

func issueCredentialLeaseTx(tx *sql.Tx, owner, operationID string, c CanonicalOutboundIntent, now time.Time) (string, CredentialLeaseView, error) {
	scope, err := buildGitHubLeaseScope(c)
	if err != nil {
		return "", CredentialLeaseView{}, err
	}
	scopeBytes, err := json.Marshal(scope)
	if err != nil {
		return "", CredentialLeaseView{}, err
	}
	leaseID := "lease_" + strings.ReplaceAll(uuid(), "-", "")[:24]
	handle := "dm_lease_" + opaque()
	nowUnix := now.Unix()
	expiresAt := now.Add(defaultCredentialLeaseTTL).Unix()

	if _, err := tx.Exec(
		`INSERT INTO deermate_credential_leases
		 (id, owner, provider, operation_id, scope, handle_hash, expires, revoked, used_at, created)
		 VALUES(?,?,?,?,?,?,?,0,0,?)`,
		leaseID, owner, "github", operationID, string(scopeBytes), digest(handle), expiresAt, nowUnix,
	); err != nil {
		return "", CredentialLeaseView{}, err
	}
	if err := auditTx(tx, owner, "credential_lease.issue", leaseID); err != nil {
		return "", CredentialLeaseView{}, err
	}
	return handle, CredentialLeaseView{
		ID:          leaseID,
		Provider:    "github",
		OperationID: operationID,
		Scope:       string(scopeBytes),
		ExpiresAt:   expiresAt,
		CreatedAt:   nowUnix,
	}, nil
}

func verifyGitHubProxyRequest(scope leaseScope, req proxyGitHubRequest) error {
	if req.ActionKind != scope.ActionKind {
		return errors.New("action_kind does not match lease")
	}
	repo := strings.TrimSpace(req.Repository)
	if !strings.EqualFold(repo, scope.Repository) || repo != scope.Repository {
		return errors.New("repository does not match lease")
	}
	method := strings.ToUpper(strings.TrimSpace(req.Method))
	methodAllowed := false
	for _, m := range scope.Methods {
		if method == m {
			methodAllowed = true
			break
		}
	}
	if !methodAllowed {
		return errors.New("method not permitted by lease")
	}
	rawPath := strings.TrimSpace(req.Path)
	if rawPath == "" || strings.ContainsAny(rawPath, "?#\\ \t\r\n\x00") || strings.Contains(strings.ToLower(rawPath), "%2f") || strings.Contains(rawPath, "..") {
		return errors.New("invalid proxy request path")
	}

	switch scope.ActionKind {
	case "vcs.push_branch":
		branch := stripRefsHeads(req.Branch)
		if branch != scope.Branch || isProtectedBranch(branch) || req.Force {
			return errors.New("branch or force flag violates lease")
		}
		sha := strings.ToLower(strings.TrimSpace(req.CommitSHA))
		if !policyCommitSHAPattern.MatchString(sha) {
			return errors.New("commit_sha must be 40 hex characters")
		}
		if scope.CommitSHA != "" && sha != scope.CommitSHA {
			return errors.New("commit_sha does not match bound intent")
		}
		expectedPost := "/repos/" + scope.Repository + "/git/refs"
		expectedPatch := "/repos/" + scope.Repository + "/git/refs/heads/" + scope.Branch
		if !((method == "POST" && rawPath == expectedPost) || (method == "PATCH" && rawPath == expectedPatch)) {
			return errors.New("push endpoint does not match lease scope")
		}
	case "vcs.open_pr":
		if method != "POST" || rawPath != "/repos/"+scope.Repository+"/pulls" {
			return errors.New("PR endpoint does not match lease scope")
		}
		if stripRefsHeads(req.Branch) != scope.Branch || isProtectedBranch(req.Branch) || stripRefsHeads(req.BaseBranch) != scope.BaseBranch {
			return errors.New("PR branch or base_branch does not match lease")
		}
		if req.Draft == nil || !*req.Draft {
			return errors.New("P2 proxy permits draft pull requests only")
		}
	case "vcs.comment":
		expectedPath := fmt.Sprintf("/repos/%s/issues/%d/comments", scope.Repository, scope.IssueNumber)
		if method != "POST" || rawPath != expectedPath || req.IssueNumber != scope.IssueNumber {
			return errors.New("comment endpoint or issue number does not match lease")
		}
		if strings.TrimSpace(req.Body) == "" {
			return errors.New("comment body must not be empty")
		}
	default:
		return errors.New("unsupported action scope")
	}
	return nil
}

func buildDirectProxyRequest(c CanonicalOutboundIntent) (proxyGitHubRequest, error) {
	switch c.ActionKind {
	case "vcs.push_branch":
		if !policyCommitSHAPattern.MatchString(c.CommitSHA) {
			return proxyGitHubRequest{}, ErrCredentials
		}
		return proxyGitHubRequest{
			ActionKind: c.ActionKind,
			Repository: c.Repository,
			Method:     "POST",
			Path:       "/repos/" + c.Repository + "/git/refs",
			Branch:     c.Branch,
			CommitSHA:  c.CommitSHA,
		}, nil
	case "vcs.open_pr":
		draft := true
		return proxyGitHubRequest{
			ActionKind: c.ActionKind,
			Repository: c.Repository,
			Method:     "POST",
			Path:       "/repos/" + c.Repository + "/pulls",
			Branch:     c.Branch,
			BaseBranch: c.BaseBranch,
			Title:      c.Title,
			Body:       c.Body,
			Draft:      &draft,
		}, nil
	case "vcs.comment":
		return proxyGitHubRequest{
			ActionKind:  c.ActionKind,
			Repository:  c.Repository,
			Method:      "POST",
			Path:        fmt.Sprintf("/repos/%s/issues/%d/comments", c.Repository, c.IssueNumber),
			IssueNumber: c.IssueNumber,
			Body:        c.Body,
		}, nil
	default:
		return proxyGitHubRequest{}, ErrCredentials
	}
}

func buildGitHubUpstreamPayload(req proxyGitHubRequest, fallbackTitle, fallbackBody string) ([]byte, error) {
	method := strings.ToUpper(strings.TrimSpace(req.Method))
	switch req.ActionKind {
	case "vcs.push_branch":
		sha := strings.ToLower(strings.TrimSpace(req.CommitSHA))
		if method == "PATCH" {
			return json.Marshal(map[string]any{"sha": sha, "force": false})
		}
		return json.Marshal(map[string]any{"ref": "refs/heads/" + stripRefsHeads(req.Branch), "sha": sha})
	case "vcs.open_pr":
		title := strings.TrimSpace(req.Title)
		if title == "" {
			title = fallbackTitle
		}
		body := strings.TrimSpace(req.Body)
		if body == "" {
			body = fallbackBody
		}
		return json.Marshal(map[string]any{
			"title": title,
			"body":  body,
			"head":  stripRefsHeads(req.Branch),
			"base":  stripRefsHeads(req.BaseBranch),
			"draft": true,
		})
	case "vcs.comment":
		body := strings.TrimSpace(req.Body)
		if body == "" {
			body = fallbackBody
		}
		return json.Marshal(map[string]any{"body": body})
	default:
		return nil, ErrCredentials
	}
}

func (s *Server) sendGitHubProxyHTTP(ctx context.Context, token, method, path string, payload []byte) (int, []byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, "https://api.github.com"+path, bytes.NewReader(payload))
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	req.Header.Set("User-Agent", "DeerMate/policy-proxy-v1")
	req.Header.Set("Authorization", "Bearer "+token)

	transport := s.githubTransport
	if transport == nil {
		transport = &http.Transport{Proxy: nil, DisableKeepAlives: true}
	}
	client := &http.Client{
		Timeout:   20 * time.Second,
		Transport: transport,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()
	raw, readErr := io.ReadAll(io.LimitReader(resp.Body, 256<<10))
	if readErr != nil {
		return resp.StatusCode, nil, readErr
	}
	return resp.StatusCode, raw, nil
}

func sanitizeGitHubReceipt(status int, raw []byte) map[string]any {
	receipt := map[string]any{
		"provider":    "github",
		"status":      status,
		"recorded_at": time.Now().Unix(),
	}
	var parsed map[string]any
	if json.Unmarshal(raw, &parsed) != nil {
		return receipt
	}
	for _, numKey := range []string{"id", "number"} {
		if v, ok := parsed[numKey].(float64); ok && v > 0 {
			receipt[numKey] = int64(v)
		}
	}
	if b, ok := parsed["draft"].(bool); ok {
		receipt["draft"] = b
	}
	if ref, ok := parsed["ref"].(string); ok && len(ref) <= 200 && !hasDisallowedControl(ref, false) {
		receipt["ref"] = ref
	}
	for _, urlKey := range []string{"html_url", "url"} {
		if u, ok := parsed[urlKey].(string); ok && strings.HasPrefix(u, "https://") && len(u) <= 512 && !hasDisallowedControl(u, false) {
			receipt[urlKey] = u
		}
	}
	if sha, ok := parsed["sha"].(string); ok && policyCommitSHAPattern.MatchString(sha) {
		receipt["sha"] = strings.ToLower(sha)
	} else if obj, ok := parsed["object"].(map[string]any); ok {
		if sha, ok := obj["sha"].(string); ok && policyCommitSHAPattern.MatchString(sha) {
			receipt["sha"] = strings.ToLower(sha)
		}
	}
	return receipt
}

func (s *Server) settleProxyExecution(ctx context.Context, owner, operationID string, status int, rawBody []byte, callErr error) (PolicyDecision, error) {
	nowUnix := time.Now().Unix()
	var finalDecision PolicyDecision

	err := s.Store.workTransaction(ctx, func(tx *sql.Tx) error {
		cur, err := scanPolicyDecision(tx.QueryRowContext(
			ctx,
			"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE owner=? AND operation_id=?",
			owner, operationID,
		))
		if err != nil {
			return err
		}
		if cur.State != "executing" {
			return ErrConflict
		}

		var nextState, auditAction, receiptJSON, errCode, errMsg string
		var receiptMap map[string]any

		switch {
		case callErr != nil || status >= 500 || status == 0:
			nextState = "outcome_unknown"
			auditAction = "policy.outcome_unknown"
			errCode = "upstream_uncertain"
			errMsg = "上游调用超时或连接中断，状态尚未确认；系统不会自动重放，请查看并手动核对结果。"
		case status >= 200 && status < 300:
			nextState = "done"
			auditAction = "policy.executed"
			receiptMap = sanitizeGitHubReceipt(status, rawBody)
			b, _ := json.Marshal(receiptMap)
			receiptJSON = string(b)
		default:
			nextState = "denied"
			auditAction = "policy.upstream_rejected"
			errCode = fmt.Sprintf("upstream_http_%d", status)
			errMsg = fmt.Sprintf("上游服务拒绝执行（HTTP %d）。", status)
		}

		res, err := tx.ExecContext(
			ctx,
			`UPDATE deermate_policy_decisions
			 SET state=?, receipt=?, error_code=?, error_message=?, revision=revision+1, updated=?
			 WHERE owner=? AND operation_id=? AND state='executing'`,
			nextState, receiptJSON, errCode, errMsg, nowUnix, owner, operationID,
		)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrConflict
		}
		if err := auditTx(tx, owner, auditAction, operationID); err != nil {
			return err
		}
		if err := settleApprovalInboxTx(tx, owner, operationID, nextState, nowUnix); err != nil {
			return err
		}
		cur.State = nextState
		cur.Receipt = receiptMap
		cur.ErrorCode = errCode
		cur.ErrorMessage = errMsg
		cur.Revision++
		cur.UpdatedAt = nowUnix
		finalDecision = cur
		return nil
	})
	return finalDecision, err
}

func (s *Server) executeApprovedDecision(ctx context.Context, owner, operationID string) (PolicyDecision, error) {
	if s.cfg.RestoreQuarantine {
		return PolicyDecision{}, ErrDisabled
	}
	decision, err := scanPolicyDecision(s.Store.DB.QueryRowContext(
		ctx,
		"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE owner=? AND operation_id=?",
		owner, operationID,
	))
	if err != nil {
		return PolicyDecision{}, err
	}
	if decision.State != "approved" {
		return decision, ErrConflict
	}
	proxyReq, err := buildDirectProxyRequest(decision.Intent)
	if err != nil {
		return decision, err
	}
	payload, err := buildGitHubUpstreamPayload(proxyReq, decision.Intent.Title, decision.Intent.Body)
	if err != nil {
		return decision, err
	}

	token, _, err := s.githubProxyToken(owner)
	if err != nil {
		return decision, ErrCredentials
	}

	now := time.Now()
	nowUnix := now.Unix()
	err = s.Store.workTransaction(ctx, func(tx *sql.Tx) error {
		cur, err := scanPolicyDecision(tx.QueryRowContext(
			ctx,
			"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE owner=? AND operation_id=?",
			owner, operationID,
		))
		if err != nil {
			return err
		}
		if cur.State != "approved" {
			return ErrConflict
		}
		_, lv, lErr := issueCredentialLeaseTx(tx, owner, operationID, cur.Intent, now)
		if lErr != nil {
			return lErr
		}
		if _, err := tx.ExecContext(
			ctx,
			`UPDATE deermate_credential_leases SET used_at=? WHERE owner=? AND id=?`,
			nowUnix, owner, lv.ID,
		); err != nil {
			return err
		}
		res, err := tx.ExecContext(
			ctx,
			`UPDATE deermate_policy_decisions SET state='executing', revision=revision+1, updated=? WHERE owner=? AND operation_id=? AND state='approved'`,
			nowUnix, owner, operationID,
		)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n != 1 {
			return ErrConflict
		}
		return auditTx(tx, owner, "credential_proxy.execute", operationID)
	})
	if err != nil {
		return PolicyDecision{}, err
	}

	status, rawBody, callErr := s.sendGitHubProxyHTTP(ctx, token, strings.ToUpper(proxyReq.Method), proxyReq.Path, payload)
	return s.settleProxyExecution(ctx, owner, operationID, status, rawBody, callErr)
}

func (s *Server) proxyGitHubInternal(w http.ResponseWriter, r *http.Request) {
	if s.cfg.RestoreQuarantine {
		fail(w, http.StatusServiceUnavailable, "restore_quarantine", "Restored state is under operator review; proxy execution is paused")
		return
	}
	authHeader := r.Header.Get("Authorization")
	if !strings.HasPrefix(authHeader, "Bearer ") {
		fail(w, 401, "invalid_lease", "Bearer proxy handle required")
		return
	}
	handle := strings.TrimSpace(strings.TrimPrefix(authHeader, "Bearer "))
	if !strings.HasPrefix(handle, "dm_lease_") || len(handle) < 20 {
		fail(w, 401, "invalid_lease", "Invalid proxy lease handle")
		return
	}
	var req proxyGitHubRequest
	if !decode(w, r, &req) {
		return
	}

	now := time.Now()
	nowUnix := now.Unix()
	handleHash := digest(handle)

	var leaseID, leaseOwner, operationID, scopeRaw string
	var expiresAt int64
	var revokedInt int
	var usedAt int64
	var boundDecision PolicyDecision
	var scope leaseScope

	errStatus := 0
	errCode := ""
	errMsg := ""

	err := s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		rowErr := tx.QueryRowContext(
			r.Context(),
			`SELECT id, owner, operation_id, scope, expires, revoked, used_at
			 FROM deermate_credential_leases WHERE handle_hash=?`,
			handleHash,
		).Scan(&leaseID, &leaseOwner, &operationID, &scopeRaw, &expiresAt, &revokedInt, &usedAt)
		if errors.Is(rowErr, sql.ErrNoRows) {
			errStatus, errCode, errMsg = 401, "invalid_lease", "Unknown proxy lease handle"
			return nil
		}
		if rowErr != nil {
			return rowErr
		}
		if revokedInt != 0 {
			errStatus, errCode, errMsg = 403, "lease_revoked", "Proxy lease has been revoked"
			return nil
		}
		if expiresAt <= nowUnix {
			errStatus, errCode, errMsg = 403, "lease_expired", "Proxy lease has expired"
			return nil
		}
		if usedAt != 0 {
			errStatus, errCode, errMsg = 409, "lease_already_used", "Single-use proxy lease has already been consumed"
			return nil
		}
		if json.Unmarshal([]byte(scopeRaw), &scope) != nil {
			errStatus, errCode, errMsg = 403, "proxy_scope_mismatch", "Malformed lease scope"
			return nil
		}
		d, dErr := scanPolicyDecision(tx.QueryRowContext(
			r.Context(),
			"SELECT "+policyDecisionColumns+" FROM deermate_policy_decisions WHERE owner=? AND operation_id=?",
			leaseOwner, operationID,
		))
		if dErr != nil {
			errStatus, errCode, errMsg = 409, "decision_not_approved", "Bound policy decision not found"
			return nil
		}
		if d.State != "approved" {
			errStatus, errCode, errMsg = 409, "decision_not_approved", "Bound policy decision is not approved for execution"
			return nil
		}
		boundDecision = d

		if scopeErr := verifyGitHubProxyRequest(scope, req); scopeErr != nil {
			if _, revErr := tx.ExecContext(r.Context(), `UPDATE deermate_credential_leases SET revoked=1 WHERE id=?`, leaseID); revErr != nil {
				return revErr
			}
			_ = auditTx(tx, leaseOwner, "credential_proxy.scope_mismatch", leaseID)
			errStatus, errCode, errMsg = 403, "proxy_scope_mismatch", scopeErr.Error()
			return nil
		}
		return nil
	})
	if err != nil {
		storeError(w, err)
		return
	}
	if errStatus != 0 {
		fail(w, errStatus, errCode, errMsg)
		return
	}

	payload, err := buildGitHubUpstreamPayload(req, boundDecision.Intent.Title, boundDecision.Intent.Body)
	if err != nil {
		fail(w, 422, "invalid_input", "Cannot construct proxy upstream payload")
		return
	}

	token, _, err := s.githubProxyToken(leaseOwner)
	if err != nil {
		fail(w, 422, "github_credential_required", "Configure a GitHub write token before executing proxy requests")
		return
	}

	claimConflict := false
	err = s.Store.workTransaction(r.Context(), func(tx *sql.Tx) error {
		res1, err := tx.ExecContext(
			r.Context(),
			`UPDATE deermate_credential_leases SET used_at=? WHERE id=? AND used_at=0 AND revoked=0 AND expires>?`,
			nowUnix, leaseID, nowUnix,
		)
		if err != nil {
			return err
		}
		if n, _ := res1.RowsAffected(); n != 1 {
			claimConflict = true
			return nil
		}
		res2, err := tx.ExecContext(
			r.Context(),
			`UPDATE deermate_policy_decisions SET state='executing', revision=revision+1, updated=? WHERE owner=? AND operation_id=? AND state='approved'`,
			nowUnix, leaseOwner, operationID,
		)
		if err != nil {
			return err
		}
		if n, _ := res2.RowsAffected(); n != 1 {
			claimConflict = true
			return ErrConflict
		}
		return auditTx(tx, leaseOwner, "credential_proxy.execute", operationID)
	})
	if err != nil && !errors.Is(err, ErrConflict) {
		storeError(w, err)
		return
	}
	if claimConflict || errors.Is(err, ErrConflict) {
		fail(w, 409, "conflict", "Lease or decision state changed before execution")
		return
	}

	status, rawBody, callErr := s.sendGitHubProxyHTTP(r.Context(), token, strings.ToUpper(strings.TrimSpace(req.Method)), strings.TrimSpace(req.Path), payload)
	finalDecision, settleErr := s.settleProxyExecution(r.Context(), leaseOwner, operationID, status, rawBody, callErr)
	if settleErr != nil {
		storeError(w, settleErr)
		return
	}

	switch finalDecision.State {
	case "done":
		respond(w, 200, map[string]any{"decision": finalDecision, "receipt": finalDecision.Receipt})
	case "outcome_unknown":
		respond(w, 502, map[string]any{
			"detail":   map[string]string{"code": "upstream_uncertain", "message": finalDecision.ErrorMessage},
			"decision": finalDecision,
		})
	default:
		respond(w, 422, map[string]any{
			"detail":   map[string]string{"code": finalDecision.ErrorCode, "message": finalDecision.ErrorMessage},
			"decision": finalDecision,
		})
	}
}
