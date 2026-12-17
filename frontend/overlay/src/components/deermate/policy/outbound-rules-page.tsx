"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import { useAuth } from "@/core/auth/AuthProvider";
import { useI18n } from "@/core/i18n/hooks";

import { dmCopy } from "../i18n/copy";
import { OutboundRulesSurface } from "../patterns/policy-surfaces";

import {
  policyAPI,
  type PolicyActionKind,
  type PolicyLevel,
  type PolicyRule,
} from "./model";

export function OutboundRulesPage() {
  const { user } = useAuth();
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const isAdmin = user?.system_role === "admin";
  const owner = user?.id ?? "";
  const qc = useQueryClient();

  const [saveError, setSaveError] = React.useState("");
  const [savedNotice, setSavedNotice] = React.useState(false);

  const settingsQuery = useQuery({
    queryKey: ["deermate", "policy-settings", owner],
    queryFn: () => policyAPI.getSettings(owner),
    enabled: Boolean(owner && isAdmin),
    staleTime: 15_000,
    retry: false,
  });

  const rulesQuery = useQuery({
    queryKey: ["deermate", "policy-rules", owner],
    queryFn: () => policyAPI.listRules(owner),
    enabled: Boolean(owner && isAdmin),
    staleTime: 15_000,
    retry: false,
  });

  const invalidatePolicy = () => {
    void qc.invalidateQueries({ queryKey: ["deermate", "policy-settings", owner] });
    void qc.invalidateQueries({ queryKey: ["deermate", "policy-rules", owner] });
    void qc.invalidateQueries({ queryKey: ["deermate", "policy-decisions"] });
    void qc.invalidateQueries({ queryKey: ["deermate", "inbox", owner] });
  };

  const settingsMutation = useMutation({
    mutationFn: (patch: {
      review_model_enabled: boolean;
      allowed_repositories: string[];
      branch_prefix: string;
      approval_ttl_sec: number;
    }) => policyAPI.patchSettings(owner, patch),
    onMutate: () => {
      setSaveError("");
      setSavedNotice(false);
    },
    onSuccess: () => {
      setSavedNotice(true);
      invalidatePolicy();
    },
    onError: () => setSaveError(dmCopy(zh, "policy.saveError")),
  });

  const saveTokenMutation = useMutation({
    mutationFn: (token: string) => policyAPI.saveGitHubToken(owner, token),
    onMutate: () => setSaveError(""),
    onSuccess: invalidatePolicy,
    onError: () => setSaveError(dmCopy(zh, "policy.saveError")),
  });

  const clearTokenMutation = useMutation({
    mutationFn: () => policyAPI.deleteGitHubToken(owner),
    onMutate: () => setSaveError(""),
    onSuccess: invalidatePolicy,
    onError: () => setSaveError(dmCopy(zh, "policy.saveError")),
  });

  const addRuleMutation = useMutation({
    mutationFn: (body: {
      action_kind: PolicyActionKind;
      target_pattern: string;
      level: PolicyLevel;
      daily_limit: number;
    }) => policyAPI.createRule(owner, { ...body, enabled: true }),
    onMutate: () => setSaveError(""),
    onSuccess: invalidatePolicy,
    onError: () => setSaveError(dmCopy(zh, "policy.saveError")),
  });

  const toggleRuleMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      policyAPI.patchRule(owner, id, { enabled }),
    onMutate: () => setSaveError(""),
    onSuccess: invalidatePolicy,
    onError: () => setSaveError(dmCopy(zh, "policy.saveError")),
  });

  const deleteRuleMutation = useMutation({
    mutationFn: (id: string) => policyAPI.deleteRule(owner, id),
    onMutate: () => setSaveError(""),
    onSuccess: invalidatePolicy,
    onError: () => setSaveError(dmCopy(zh, "policy.saveError")),
  });

  if (!owner || !isAdmin) return null;

  const busy =
    settingsMutation.isPending ||
    saveTokenMutation.isPending ||
    clearTokenMutation.isPending ||
    addRuleMutation.isPending ||
    toggleRuleMutation.isPending ||
    deleteRuleMutation.isPending;

  const loadError =
    settingsQuery.isError || rulesQuery.isError
      ? dmCopy(zh, "policy.loadError")
      : "";

  return (
    <OutboundRulesSurface
      zh={zh}
      settings={settingsQuery.data?.settings ?? null}
      rules={rulesQuery.data?.rules ?? []}
      githubConfigured={Boolean(settingsQuery.data?.github_credential_configured)}
      githubSource={settingsQuery.data?.github_credential_source ?? ""}
      quarantined={Boolean(settingsQuery.data?.quarantined)}
      loading={settingsQuery.isLoading || rulesQuery.isLoading}
      busy={busy}
      loadError={loadError}
      saveError={saveError}
      savedNotice={savedNotice}
      onRetry={() => {
        void settingsQuery.refetch();
        void rulesQuery.refetch();
      }}
      onSaveSettings={(patch) => settingsMutation.mutate(patch)}
      onSaveGitHubToken={(token) => saveTokenMutation.mutate(token)}
      onClearGitHubToken={() => clearTokenMutation.mutate()}
      onAddRule={(rule) => addRuleMutation.mutate(rule)}
      onToggleRule={(rule: PolicyRule, enabled: boolean) =>
        toggleRuleMutation.mutate({ id: rule.id, enabled })
      }
      onDeleteRule={(id: string) => deleteRuleMutation.mutate(id)}
    />
  );
}
