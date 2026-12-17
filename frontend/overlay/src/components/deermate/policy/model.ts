import { workspaceAPI } from "../workspace-api";

export type PolicyActionKind =
  | "vcs.push_branch"
  | "vcs.open_pr"
  | "vcs.comment"
  | "http.write"
  | "message.send";

export type PolicyLevel = "L0" | "L1" | "L2";

export type PolicyReviewVerdict = "allow" | "require_approval" | "deny";

export type PolicyDecisionState =
  | "pending_approval"
  | "approved"
  | "denied"
  | "expired"
  | "executing"
  | "done"
  | "outcome_unknown";

export type PolicySettings = {
  review_model_enabled: boolean;
  allowed_repositories: string[];
  branch_prefix: string;
  approval_ttl_sec: number;
  updated_at: number;
};

export type PolicySettingsResponse = {
  settings: PolicySettings;
  l3_ui_hidden: boolean;
  github_credential_configured: boolean;
  github_credential_source: string;
  quarantined?: boolean;
};

export type PolicyRule = {
  id: string;
  action_kind: PolicyActionKind;
  target_pattern: string;
  level: PolicyLevel;
  daily_limit: number;
  enabled: boolean;
  created_at: number;
  updated_at: number;
};

export type CanonicalOutboundIntent = {
  action_kind: string;
  repository?: string;
  branch?: string;
  base_branch?: string;
  commit_sha?: string;
  issue_number?: number;
  title?: string;
  body?: string;
  draft?: boolean;
  target_url?: string;
  method?: string;
  path?: string;
  diff_summary?: string;
  diff_digest?: string;
};

export type PolicyDecisionReceipt = {
  status?: string;
  url?: string;
  number?: number;
  comment_id?: number;
  branch?: string;
  commit_sha?: string;
  lease_id?: string;
  note?: string;
  recorded_at?: number;
};

export type PolicyDecision = {
  operation_id: string;
  thread_id?: string;
  work_id?: string;
  adapter?: string;
  action_kind: PolicyActionKind | string;
  intent: CanonicalOutboundIntent;
  rule_verdict: string;
  review_verdict?: PolicyReviewVerdict | string;
  review_reason?: string;
  state: PolicyDecisionState;
  decided_by?: string;
  expires_at: number;
  receipt?: PolicyDecisionReceipt | null;
  error_code?: string;
  error_message?: string;
  inbox_item_id?: string;
  revision: number;
  created_at: number;
  updated_at: number;
};

export function parseAllowedReposInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\s,;]+/)) {
    const clean = part.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function formatAllowedReposInput(repos: string[]): string {
  return repos.join("\n");
}

export function decisionNeedsUserAction(d: PolicyDecision): boolean {
  return d.state === "pending_approval" || d.state === "outcome_unknown";
}

export function isLeaseOnlyPush(d: PolicyDecision): boolean {
  return d.action_kind === "vcs.push_branch" && !d.intent.commit_sha;
}

export function decisionTargetSummary(d: PolicyDecision): string {
  const intent = d.intent;
  if (intent.repository) {
    if (intent.issue_number) {
      return `${intent.repository} #${intent.issue_number}`;
    }
    if (intent.branch && intent.base_branch) {
      return `${intent.repository} · ${intent.branch} -> ${intent.base_branch}`;
    }
    if (intent.branch) {
      return `${intent.repository} · ${intent.branch}`;
    }
    return intent.repository;
  }
  if (intent.target_url) {
    return intent.method
      ? `${intent.method} ${intent.target_url}`
      : intent.target_url;
  }
  return intent.path && intent.path.length > 0 ? intent.path : d.action_kind;
}

export const policyAPI = {
  getSettings: (owner: string) =>
    workspaceAPI<PolicySettingsResponse>(owner, "policy/settings"),
  patchSettings: (
    owner: string,
    patch: {
      review_model_enabled?: boolean;
      allowed_repositories?: string[];
      branch_prefix?: string;
      approval_ttl_sec?: number;
    },
  ) =>
    workspaceAPI<{ settings: PolicySettings }>(owner, "policy/settings", {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  listRules: (owner: string) =>
    workspaceAPI<{ rules: PolicyRule[] }>(owner, "policy/rules"),
  createRule: (
    owner: string,
    body: {
      action_kind: PolicyActionKind;
      target_pattern: string;
      level: PolicyLevel;
      daily_limit: number;
      enabled?: boolean;
    },
  ) =>
    workspaceAPI<{ rule: PolicyRule }>(owner, "policy/rules", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  patchRule: (
    owner: string,
    id: string,
    body: {
      level?: PolicyLevel;
      daily_limit?: number;
      enabled?: boolean;
    },
  ) =>
    workspaceAPI<{ rule: PolicyRule }>(
      owner,
      `policy/rules/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),
  deleteRule: (owner: string, id: string) =>
    workspaceAPI<{ deleted: boolean }>(
      owner,
      `policy/rules/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),
  saveGitHubToken: (owner: string, token: string) =>
    workspaceAPI<{ configured: boolean; source: string }>(
      owner,
      "credentials/github",
      {
        method: "PUT",
        body: JSON.stringify({ token }),
      },
    ),
  deleteGitHubToken: (owner: string) =>
    workspaceAPI<{ configured: boolean }>(owner, "credentials/github", {
      method: "DELETE",
    }),
  listDecisions: (
    owner: string,
    params?: {
      state?: string;
      thread_id?: string;
      work_id?: string;
      limit?: number;
    },
  ) => {
    const q = new URLSearchParams();
    if (params?.state) q.set("state", params.state);
    if (params?.thread_id) q.set("thread_id", params.thread_id);
    if (params?.work_id) q.set("work_id", params.work_id);
    if (params?.limit) q.set("limit", String(params.limit));
    const qs = q.toString();
    return workspaceAPI<{ decisions: PolicyDecision[] }>(
      owner,
      `policy/decisions${qs ? `?${qs}` : ""}`,
    );
  },
  decide: (
    owner: string,
    opId: string,
    body: {
      action: "approve" | "deny";
      expected_revision?: number;
      issue_lease_only?: boolean;
    },
  ) =>
    workspaceAPI<{ decision: PolicyDecision; executed?: boolean }>(
      owner,
      `policy/decisions/${encodeURIComponent(opId)}/decision`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  resolve: (
    owner: string,
    opId: string,
    body: {
      action: "mark_done" | "mark_denied";
      note?: string;
      url?: string;
      expected_revision?: number;
    },
  ) =>
    workspaceAPI<{ decision: PolicyDecision }>(
      owner,
      `policy/decisions/${encodeURIComponent(opId)}/resolve`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
};
