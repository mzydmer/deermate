"use client";

import { KeyRound, Plus, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import * as React from "react";

import { type CopyKey, dmCopy, dmFormat } from "../i18n/copy";
import {
  formatAllowedReposInput,
  parseAllowedReposInput,
  type PolicyActionKind,
  type PolicyLevel,
  type PolicyRule,
  type PolicySettings,
} from "../policy/model";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Field,
  Heading,
  IconButton,
  Input,
  SectionHeader,
  Select,
  Skeleton,
  Switch,
  Text,
  Textarea,
} from "../ui";

const ACTION_OPTIONS: PolicyActionKind[] = [
  "vcs.push_branch",
  "vcs.open_pr",
  "vcs.comment",
  "http.write",
  "message.send",
];

const LEVEL_OPTIONS: PolicyLevel[] = ["L0", "L1", "L2"];

const ACTION_LABELS: Record<PolicyActionKind, CopyKey> = {
  "vcs.push_branch": "policy.action.vcs.push_branch",
  "vcs.open_pr": "policy.action.vcs.open_pr",
  "vcs.comment": "policy.action.vcs.comment",
  "http.write": "policy.action.http.write",
  "message.send": "policy.action.message.send",
};

const LEVEL_LABELS: Record<PolicyLevel, CopyKey> = {
  L0: "policy.level.L0",
  L1: "policy.level.L1",
  L2: "policy.level.L2",
};

export function OutboundRulesSurface({
  zh,
  settings,
  rules,
  githubConfigured,
  githubSource,
  quarantined,
  loading,
  busy,
  loadError,
  saveError,
  savedNotice,
  onRetry,
  onSaveSettings,
  onSaveGitHubToken,
  onClearGitHubToken,
  onAddRule,
  onToggleRule,
  onDeleteRule,
}: {
  zh: boolean;
  settings: PolicySettings | null;
  rules: PolicyRule[];
  githubConfigured: boolean;
  githubSource: string;
  quarantined: boolean;
  loading: boolean;
  busy: boolean;
  loadError: string;
  saveError: string;
  savedNotice: boolean;
  onRetry: () => void;
  onSaveSettings: (patch: {
    review_model_enabled: boolean;
    allowed_repositories: string[];
    branch_prefix: string;
    approval_ttl_sec: number;
  }) => void;
  onSaveGitHubToken: (token: string) => void;
  onClearGitHubToken: () => void;
  onAddRule: (rule: {
    action_kind: PolicyActionKind;
    target_pattern: string;
    level: PolicyLevel;
    daily_limit: number;
  }) => void;
  onToggleRule: (rule: PolicyRule, enabled: boolean) => void;
  onDeleteRule: (id: string) => void;
}) {
  const [reviewerEnabled, setReviewerEnabled] = React.useState(false);
  const [reposText, setReposText] = React.useState("");
  const [branchPrefix, setBranchPrefix] = React.useState("deermate/");
  const [ttlText, setTtlText] = React.useState("86400");

  const [tokenInput, setTokenInput] = React.useState("");

  const [newAction, setNewAction] =
    React.useState<PolicyActionKind>("vcs.push_branch");
  const [newPattern, setNewPattern] = React.useState("*");
  const [newLevel, setNewLevel] = React.useState<PolicyLevel>("L2");
  const [newLimit, setNewLimit] = React.useState("5");

  React.useEffect(() => {
    if (!settings) return;
    setReviewerEnabled(settings.review_model_enabled);
    setReposText(formatAllowedReposInput(settings.allowed_repositories));
    setBranchPrefix(settings.branch_prefix || "deermate/");
    setTtlText(String(settings.approval_ttl_sec || 86400));
  }, [settings]);

  return (
    <div data-testid="settings-policy-page" className="grid gap-5">
      <SectionHeader
        icon={ShieldCheck}
        title={dmCopy(zh, "policy.title")}
        description={dmCopy(zh, "policy.desc")}
      />

      {quarantined && (
        <div
          data-testid="policy-quarantine-banner"
          className="flex items-start gap-2 rounded-ds-md border border-hairline bg-warning-soft px-3.5 py-2.5 text-body-sm text-warning-deep"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{dmCopy(zh, "policy.quarantine")}</span>
        </div>
      )}

      {saveError && <ErrorBanner role="alert">{saveError}</ErrorBanner>}

      {loading ? (
        <div className="grid gap-3">
          <Skeleton label={dmCopy(zh, "policy.title")} />
          <Skeleton label={dmCopy(zh, "policy.title")} />
        </div>
      ) : loadError ? (
        <ErrorBanner retryLabel={dmCopy(zh, "common.retry")} onRetry={onRetry}>
          {loadError}
        </ErrorBanner>
      ) : (
        <div className="grid gap-4">
          <Card variant="compact" className="grid gap-4 bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Heading level={3}>{dmCopy(zh, "policy.settingsTitle")}</Heading>
              {savedNotice && (
                <Badge variant="success">{dmCopy(zh, "policy.saved")}</Badge>
              )}
            </div>

            <div className="flex items-start justify-between gap-4 rounded-ds-md border border-hairline bg-canvas-soft px-3.5 py-3">
              <div className="grid min-w-0 flex-1 gap-1">
                <Text size="sm" tone="ink" className="font-medium">
                  {dmCopy(zh, "policy.reviewerToggle")}
                </Text>
                <Text as="p" size="caption" tone="body">
                  {dmCopy(zh, "policy.reviewerDesc")}
                </Text>
              </div>
              <Switch
                aria-label={dmCopy(zh, "policy.reviewerToggle")}
                data-testid="policy-reviewer-switch"
                checked={reviewerEnabled}
                disabled={quarantined || busy}
                onCheckedChange={setReviewerEnabled}
              />
            </div>

            <Field
              label={dmCopy(zh, "policy.allowedReposLabel")}
              hint={dmCopy(zh, "policy.allowedReposHint")}
            >
              <Textarea
                data-testid="policy-allowed-repos"
                rows={3}
                value={reposText}
                disabled={quarantined || busy}
                onChange={(e) => setReposText(e.target.value)}
              />
            </Field>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={dmCopy(zh, "policy.branchPrefixLabel")}>
                <Input
                  data-testid="policy-branch-prefix"
                  value={branchPrefix}
                  disabled={quarantined || busy}
                  onChange={(e) => setBranchPrefix(e.target.value)}
                />
              </Field>
              <Field label={dmCopy(zh, "policy.ttlLabel")}>
                <Input
                  data-testid="policy-ttl-input"
                  type="number"
                  min={60}
                  max={604800}
                  value={ttlText}
                  disabled={quarantined || busy}
                  onChange={(e) => setTtlText(e.target.value)}
                />
              </Field>
            </div>

            <div>
              <Button
                variant="primary"
                size="sm"
                data-testid="policy-save-settings"
                loading={busy}
                disabled={quarantined || busy}
                onClick={() =>
                  onSaveSettings({
                    review_model_enabled: reviewerEnabled,
                    allowed_repositories: parseAllowedReposInput(reposText),
                    branch_prefix: branchPrefix.trim() || "deermate/",
                    approval_ttl_sec: Math.max(
                      60,
                      Math.min(604800, Number(ttlText) || 86400),
                    ),
                  })
                }
              >
                {dmCopy(zh, "policy.saveSettings")}
              </Button>
            </div>
          </Card>

          <Card variant="compact" className="grid gap-3 bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="size-4 text-body" aria-hidden="true" />
                <Heading level={3}>{dmCopy(zh, "policy.githubTitle")}</Heading>
              </div>
              <Badge variant={githubConfigured ? "success" : "default"}>
                {dmCopy(
                  zh,
                  githubConfigured
                    ? "policy.githubConfigured"
                    : "policy.githubUnconfigured",
                )}
              </Badge>
            </div>

            {githubConfigured && githubSource && (
              <Text size="caption" tone="muted">
                {dmFormat(zh, "policy.githubSource", { source: githubSource })}
              </Text>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  type="password"
                  autoComplete="new-password"
                  data-testid="policy-github-token-input"
                  aria-label={dmCopy(zh, "policy.githubTitle")}
                  placeholder={dmCopy(zh, "policy.githubPlaceholder")}
                  value={tokenInput}
                  disabled={quarantined || busy}
                  onChange={(e) => setTokenInput(e.target.value)}
                />
              </div>
              <Button
                variant="secondary"
                size="sm"
                data-testid="policy-github-save"
                disabled={quarantined || busy || !tokenInput.trim()}
                onClick={() => {
                  const trimmed = tokenInput.trim();
                  if (!trimmed) return;
                  onSaveGitHubToken(trimmed);
                  setTokenInput("");
                }}
              >
                {dmCopy(zh, "policy.githubSave")}
              </Button>
              <Button
                variant="danger"
                size="sm"
                data-testid="policy-github-clear"
                disabled={busy || !githubConfigured}
                onClick={onClearGitHubToken}
              >
                {dmCopy(zh, "policy.githubClear")}
              </Button>
            </div>
          </Card>

          <Card variant="compact" className="grid gap-4 bg-canvas p-4">
            <div className="grid gap-1">
              <Heading level={3}>{dmCopy(zh, "policy.rulesTitle")}</Heading>
              <Text as="p" size="caption" tone="body">
                {dmCopy(zh, "policy.rulesDesc")}
              </Text>
            </div>

            <div className="grid gap-3 rounded-ds-md border border-hairline bg-canvas-soft p-3.5 sm:grid-cols-2">
              <Field label={dmCopy(zh, "policy.ruleAction")}>
                <Select
                  aria-label={dmCopy(zh, "policy.ruleAction")}
                  data-testid="policy-rule-action-select"
                  value={newAction}
                  disabled={quarantined || busy}
                  onChange={(e) =>
                    setNewAction(e.target.value as PolicyActionKind)
                  }
                >
                  {ACTION_OPTIONS.map((action) => (
                    <option key={action} value={action}>
                      {dmCopy(zh, ACTION_LABELS[action])}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={dmCopy(zh, "policy.rulePattern")}
                hint={dmCopy(zh, "policy.rulePatternHint")}
              >
                <Input
                  data-testid="policy-rule-pattern-input"
                  value={newPattern}
                  disabled={quarantined || busy}
                  onChange={(e) => setNewPattern(e.target.value)}
                />
              </Field>
              <Field label={dmCopy(zh, "policy.ruleLevel")}>
                <Select
                  aria-label={dmCopy(zh, "policy.ruleLevel")}
                  data-testid="policy-rule-level-select"
                  value={newLevel}
                  disabled={quarantined || busy}
                  onChange={(e) => setNewLevel(e.target.value as PolicyLevel)}
                >
                  {LEVEL_OPTIONS.map((level) => (
                    <option key={level} value={level}>
                      {dmCopy(zh, LEVEL_LABELS[level])}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={dmCopy(zh, "policy.ruleLimit")}>
                <Input
                  data-testid="policy-rule-limit-input"
                  type="number"
                  min={1}
                  max={100}
                  value={newLimit}
                  disabled={quarantined || busy}
                  onChange={(e) => setNewLimit(e.target.value)}
                />
              </Field>
              <div className="sm:col-span-2">
                <Button
                  variant="secondary"
                  size="sm"
                  data-testid="policy-rule-add"
                  disabled={quarantined || busy || !newPattern.trim()}
                  onClick={() =>
                    onAddRule({
                      action_kind: newAction,
                      target_pattern: newPattern.trim() || "*",
                      level: newLevel,
                      daily_limit: Math.max(
                        1,
                        Math.min(100, Number(newLimit) || 5),
                      ),
                    })
                  }
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  {dmCopy(zh, "policy.ruleAdd")}
                </Button>
              </div>
            </div>

            {rules.length === 0 ? (
              <Text as="p" size="caption" tone="muted">
                {dmCopy(zh, "policy.ruleEmpty")}
              </Text>
            ) : (
              <ul className="grid gap-2">
                {rules.map((rule) => (
                  <li
                    key={rule.id}
                    data-testid={`policy-rule-row-${rule.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-ds-md border border-hairline px-3.5 py-2.5"
                  >
                    <div className="grid min-w-0 flex-1 gap-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="default">
                          {dmCopy(zh, ACTION_LABELS[rule.action_kind])}
                        </Badge>
                        <Badge variant={rule.level === "L2" ? "info" : "default"}>
                          {rule.level}
                        </Badge>
                        <Text size="caption" tone="muted" className="tabular-nums">
                          {rule.daily_limit}/d
                        </Text>
                      </div>
                      <Text size="caption" mono tone="ink" className="truncate">
                        {rule.target_pattern}
                      </Text>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        aria-label={`${dmCopy(zh, ACTION_LABELS[rule.action_kind])} ${rule.target_pattern}`}
                        checked={rule.enabled}
                        disabled={quarantined || busy}
                        onCheckedChange={(next) => onToggleRule(rule, next)}
                      />
                      <IconButton
                        variant="ghost"
                        size="sm"
                        label={dmCopy(zh, "policy.ruleDelete")}
                        icon={<Trash2 className="size-3.5" />}
                        disabled={quarantined || busy}
                        onClick={() => onDeleteRule(rule.id)}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
