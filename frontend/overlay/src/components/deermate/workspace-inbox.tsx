"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import { useAuth } from "@/core/auth/AuthProvider";

import { dmCopy } from "./i18n/copy";
import { mateAPI } from "./mate/model";
import { InboxDrawer, InboxTopBarButton } from "./patterns/inbox-surfaces";
import { formatMateCountTitle } from "./patterns/mate-detail-drawer";
import {
  decisionNeedsUserAction,
  policyAPI,
  type PolicyDecision,
} from "./policy/model";
import { triggersAPI } from "./triggers/model";

export function WorkspaceInboxControl({ zh }: { zh: boolean }) {
  const { user } = useAuth();
  const owner = user?.id ?? "";
  const isAdmin = user?.system_role === "admin";
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<"actionable" | "snoozed" | "done">(
    "actionable",
  );
  const [decisionError, setDecisionError] = React.useState("");

  function invalidateUnifiedQueues() {
    void qc.invalidateQueries({ queryKey: ["deermate", "attention-queue", owner] });
    void qc.invalidateQueries({ queryKey: ["deermate", "items", owner] });
    void qc.invalidateQueries({ queryKey: ["deermate", "inbox", owner] });
    void qc.invalidateQueries({ queryKey: ["deermate", "policy-decisions"] });
    void qc.invalidateQueries({ queryKey: ["workspace-snapshot", owner] });
  }

  const inboxQuery = useQuery({
    queryKey: ["deermate", "inbox", owner, tab],
    queryFn: () => triggersAPI.inboxList(owner, tab),
    enabled: Boolean(owner),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
  });

  const attentionQuery = useQuery({
    queryKey: ["deermate", "attention-queue", owner],
    queryFn: () => mateAPI.listAttentionQueue(owner),
    enabled: Boolean(owner),
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
  });

  const prefsQuery = useQuery({
    queryKey: ["deermate", "notification-prefs", owner],
    queryFn: () => triggersAPI.getNotificationPrefs(owner),
    enabled: Boolean(owner && open),
    staleTime: 30_000,
    retry: false,
  });

  const policySettingsQuery = useQuery({
    queryKey: ["deermate", "policy-settings", owner],
    queryFn: () => policyAPI.getSettings(owner),
    enabled: Boolean(owner && open && isAdmin),
    staleTime: 60_000,
    retry: false,
  });

  const decisionsQuery = useQuery({
    queryKey: ["deermate", "policy-decisions", owner, "inbox"],
    queryFn: () => policyAPI.listDecisions(owner, { limit: 30 }),
    enabled: Boolean(owner && open && isAdmin),
    staleTime: 15_000,
    retry: false,
  });

  const actionMutation = useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: string;
      action: "read" | "done" | "dismiss" | "snooze_2h" | "snooze_tomorrow";
    }) => triggersAPI.inboxAction(owner, id, action),
    onSuccess: invalidateUnifiedQueues,
  });

  const decideApprovalMutation = useMutation({
    mutationFn: ({
      decision,
      action,
      leaseOnly,
    }: {
      decision: PolicyDecision;
      action: "approve" | "deny";
      leaseOnly?: boolean;
    }) =>
      policyAPI.decide(owner, decision.operation_id, {
        action,
        expected_revision: decision.revision,
        issue_lease_only: leaseOnly,
      }),
    onMutate: () => setDecisionError(""),
    onSuccess: invalidateUnifiedQueues,
    onError: () => setDecisionError(dmCopy(zh, "approval.actionError")),
  });

  const resolveApprovalMutation = useMutation({
    mutationFn: ({
      decision,
      action,
    }: {
      decision: PolicyDecision;
      action: "mark_done" | "mark_denied";
    }) =>
      policyAPI.resolve(owner, decision.operation_id, {
        action,
        expected_revision: decision.revision,
      }),
    onMutate: () => setDecisionError(""),
    onSuccess: invalidateUnifiedQueues,
    onError: () => setDecisionError(dmCopy(zh, "approval.actionError")),
  });

  const markAllMutation = useMutation({
    mutationFn: () => triggersAPI.inboxMarkAllRead(owner),
    onSuccess: invalidateUnifiedQueues,
  });

  const badgeCount = Math.max(
    attentionQuery.data?.count ?? 0,
    inboxQuery.data?.unread_count ?? 0,
  );

  React.useEffect(() => {
    if (typeof document === "undefined") return;
    const base = "DeerMate";
    document.title = formatMateCountTitle(attentionQuery.data?.count ?? 0, base);
    return () => {
      document.title = base;
    };
  }, [attentionQuery.data?.count]);

  if (!owner) return null;

  const data = inboxQuery.data;
  const pendingDecisions = (decisionsQuery.data?.decisions ?? []).filter(
    decisionNeedsUserAction,
  );
  const decisionBusyId = decideApprovalMutation.isPending
    ? decideApprovalMutation.variables?.decision.operation_id ?? null
    : resolveApprovalMutation.isPending
      ? resolveApprovalMutation.variables?.decision.operation_id ?? null
      : null;

  return (
    <>
      <InboxTopBarButton
        zh={zh}
        unreadCount={badgeCount}
        quietActive={Boolean(
          Boolean(data?.quiet_mode_active) || Boolean(attentionQuery.data?.quiet_mode_active),
        )}
        onOpen={() => setOpen(true)}
      />
      <InboxDrawer
        zh={zh}
        open={open}
        onOpenChange={setOpen}
        tab={tab}
        onTabChange={setTab}
        items={data?.items ?? []}
        pendingDecisions={pendingDecisions}
        attentionItems={attentionQuery.data?.items ?? []}
        quarantined={Boolean(
          Boolean(policySettingsQuery.data?.quarantined) ||
            Boolean(attentionQuery.data?.quarantined),
        )}
        decisionBusyId={decisionBusyId}
        decisionError={decisionError}
        unreadCount={badgeCount}
        deferredQuietCount={data?.deferred_quiet_count ?? 0}
        quietModeActive={Boolean(
          Boolean(data?.quiet_mode_active) || Boolean(attentionQuery.data?.quiet_mode_active),
        )}
        nextQuietReleaseAt={
          (data?.next_quiet_release_at && data.next_quiet_release_at > 0
            ? data.next_quiet_release_at
            : attentionQuery.data?.next_quiet_release_at) ?? 0
        }
        timezone={
          prefsQuery.data?.timezone ?? attentionQuery.data?.timezone ?? "UTC"
        }
        loading={inboxQuery.isLoading}
        error={
          inboxQuery.isError
            ? inboxQuery.error?.message || dmCopy(zh, "inbox.loadError")
            : ""
        }
        onRetry={() => {
          void inboxQuery.refetch();
          void attentionQuery.refetch();
          if (isAdmin) void decisionsQuery.refetch();
        }}
        onMarkAllRead={() => markAllMutation.mutate()}
        onItemAction={(id, action) => actionMutation.mutate({ id, action })}
        onDecideApproval={(decision, action, leaseOnly) =>
          decideApprovalMutation.mutate({ decision, action, leaseOnly })
        }
        onResolveApproval={(decision, action) =>
          resolveApprovalMutation.mutate({ decision, action })
        }
      />
    </>
  );
}
