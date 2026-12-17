"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import { useAuth } from "@/core/auth/AuthProvider";

import {
  agentsAPI,
  pickDefaultAdapter,
  type DispatchDecision,
} from "./agents/model";
import { dmCopy } from "./i18n/copy";
import { ApprovalCard, ApprovalDetailDialog } from "./patterns/approval-card";
import {
  ExecutorFallbackNotice,
  ExecutorSwitcherMenu,
} from "./patterns/chat-agent-surfaces";
import {
  decisionNeedsUserAction,
  policyAPI,
  type PolicyDecision,
} from "./policy/model";
import { ErrorBanner } from "./ui";

type ThreadPrefState = {
  preferredAdapter: string;
  preferredDevice: string;
  decision: DispatchDecision | null;
};

const EMPTY_STATE: ThreadPrefState = {
  preferredAdapter: "",
  preferredDevice: "",
  decision: null,
};

const threadStateMap = new Map<string, ThreadPrefState>();
const threadListeners = new Set<() => void>();

function getThreadState(threadId: string): ThreadPrefState {
  return threadStateMap.get(threadId) ?? EMPTY_STATE;
}

function setThreadState(threadId: string, next: ThreadPrefState) {
  threadStateMap.set(threadId, next);
  for (const listener of threadListeners) {
    listener();
  }
}

function useThreadAgentState(threadId: string): ThreadPrefState {
  const [state, setState] = React.useState<ThreadPrefState>(() =>
    getThreadState(threadId),
  );
  React.useEffect(() => {
    setState(getThreadState(threadId));
    const listener = () => setState(getThreadState(threadId));
    threadListeners.add(listener);
    return () => {
      threadListeners.delete(listener);
    };
  }, [threadId]);
  return state;
}

export function ChatComposerExecutorControl({
  threadId,
  zh,
  disabled = false,
}: {
  threadId: string;
  zh: boolean;
  disabled?: boolean;
}) {
  const { user } = useAuth();
  const owner = user?.id ?? "";
  const isAdmin = user?.system_role === "admin";
  const prefState = useThreadAgentState(threadId);

  const adaptersQuery = useQuery({
    queryKey: ["deermate", "agent-adapters", owner],
    queryFn: () => agentsAPI.list(),
    enabled: Boolean(owner && isAdmin),
    staleTime: 60_000,
    retry: false,
  });

  const dispatchMutation = useMutation({
    mutationFn: ({
      adapterId,
      deviceId,
    }: {
      adapterId: string;
      deviceId: string;
    }) =>
      agentsAPI.dispatch({
        thread_id: threadId || "new",
        goal: "switch executor",
        capabilities: ["code.read"],
        prefer: adapterId || undefined,
        current_adapter: adapterId || undefined,
        current_device: deviceId || undefined,
      }),
    onSuccess: (decision, vars) => {
      setThreadState(threadId, {
        preferredAdapter: vars.adapterId,
        preferredDevice: vars.deviceId,
        decision,
      });
    },
  });

  if (!owner || !isAdmin) return null;

  const adapters = adaptersQuery.data?.adapters ?? [];
  const defaultAdapter = pickDefaultAdapter(adapters);

  return (
    <ExecutorSwitcherMenu
      zh={zh}
      adapters={adapters}
      preferredAdapterId={prefState.preferredAdapter}
      preferredDeviceId={prefState.preferredDevice}
      defaultAdapter={defaultAdapter}
      disabled={disabled || dispatchMutation.isPending}
      quarantined={Boolean(adaptersQuery.data?.quarantined)}
      loading={adaptersQuery.isLoading}
      onSelect={(adapterId, deviceId) => {
        if (!adapterId) {
          setThreadState(threadId, {
            preferredAdapter: "",
            preferredDevice: "",
            decision: null,
          });
          return;
        }
        setThreadState(threadId, {
          preferredAdapter: adapterId,
          preferredDevice: deviceId,
          decision: prefState.decision,
        });
        dispatchMutation.mutate({ adapterId, deviceId });
      }}
    />
  );
}

export function ChatThreadGovernanceStrip({
  threadId,
  zh,
}: {
  threadId: string;
  zh: boolean;
}) {
  const { user } = useAuth();
  const owner = user?.id ?? "";
  const isAdmin = user?.system_role === "admin";
  const qc = useQueryClient();
  const prefState = useThreadAgentState(threadId);
  const [inspectTarget, setInspectTarget] =
    React.useState<PolicyDecision | null>(null);
  const [actionError, setActionError] = React.useState("");

  const hasThread = Boolean(threadId && threadId !== "new");
  const decisionsQuery = useQuery({
    queryKey: ["deermate", "policy-decisions", owner, "thread", threadId],
    queryFn: () =>
      policyAPI.listDecisions(owner, { thread_id: threadId, limit: 10 }),
    enabled: Boolean(owner && isAdmin && hasThread),
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const decideMutation = useMutation({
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
    onMutate: () => setActionError(""),
    onSuccess: () => {
      setInspectTarget(null);
      void qc.invalidateQueries({ queryKey: ["deermate", "policy-decisions"] });
      void qc.invalidateQueries({ queryKey: ["deermate", "inbox", owner] });
    },
    onError: () => setActionError(dmCopy(zh, "approval.actionError")),
  });

  const resolveMutation = useMutation({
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
    onMutate: () => setActionError(""),
    onSuccess: () => {
      setInspectTarget(null);
      void qc.invalidateQueries({ queryKey: ["deermate", "policy-decisions"] });
      void qc.invalidateQueries({ queryKey: ["deermate", "inbox", owner] });
    },
    onError: () => setActionError(dmCopy(zh, "approval.actionError")),
  });

  if (!owner || !isAdmin) return null;

  const pendingDecisions = (decisionsQuery.data?.decisions ?? []).filter(
    decisionNeedsUserAction,
  );
  const busyId = decideMutation.isPending
    ? decideMutation.variables?.decision.operation_id ?? null
    : resolveMutation.isPending
      ? resolveMutation.variables?.decision.operation_id ?? null
      : null;

  if (!prefState.decision && pendingDecisions.length === 0 && !actionError) {
    return null;
  }

  return (
    <div data-testid="chat-governance-strip" className="grid gap-2">
      <ExecutorFallbackNotice zh={zh} decision={prefState.decision} />
      {actionError && <ErrorBanner role="alert">{actionError}</ErrorBanner>}
      {pendingDecisions.map((decision) => (
        <ApprovalCard
          key={decision.operation_id}
          zh={zh}
          decision={decision}
          busy={busyId === decision.operation_id}
          onInspect={setInspectTarget}
          onDecide={(d, action, leaseOnly) =>
            decideMutation.mutate({ decision: d, action, leaseOnly })
          }
          onResolve={(d, action) =>
            resolveMutation.mutate({ decision: d, action })
          }
        />
      ))}
      <ApprovalDetailDialog
        zh={zh}
        decision={inspectTarget}
        open={Boolean(inspectTarget)}
        onOpenChange={(next) => {
          if (!next) setInspectTarget(null);
        }}
        busy={busyId !== null && inspectTarget?.operation_id === busyId}
        onDecide={(d, action, leaseOnly) =>
          decideMutation.mutate({ decision: d, action, leaseOnly })
        }
        onResolve={(d, action) =>
          resolveMutation.mutate({ decision: d, action })
        }
      />
    </div>
  );
}
