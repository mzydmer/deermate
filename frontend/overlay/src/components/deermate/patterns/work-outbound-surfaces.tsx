"use client";

import * as React from "react";

import { dmCopy } from "../i18n/copy";
import type { PolicyDecision } from "../policy/model";
import { ErrorBanner, Skeleton, Text } from "../ui";

import { ApprovalCard, ApprovalDetailDialog } from "./approval-card";

export function WorkOutboundListSurface({
  zh,
  decisions,
  loading,
  error,
  quarantined = false,
  busyId = null,
  actionError = "",
  onRetry,
  onDecide,
  onResolve,
}: {
  zh: boolean;
  decisions: PolicyDecision[];
  loading: boolean;
  error: string;
  quarantined?: boolean;
  busyId?: string | null;
  actionError?: string;
  onRetry: () => void;
  onDecide: (
    d: PolicyDecision,
    action: "approve" | "deny",
    issueLeaseOnly?: boolean,
  ) => void;
  onResolve: (
    d: PolicyDecision,
    action: "mark_done" | "mark_denied",
  ) => void;
}) {
  const [inspectTarget, setInspectTarget] =
    React.useState<PolicyDecision | null>(null);

  return (
    <section
      data-testid="work-outbound-section"
      className="grid gap-2.5 border-t border-hairline pt-4"
    >
      <Text size="caption" tone="body" className="font-medium">
        {dmCopy(zh, "work.outbound.title")}
      </Text>

      {actionError && <ErrorBanner role="alert">{actionError}</ErrorBanner>}

      {loading ? (
        <Skeleton label={dmCopy(zh, "work.outbound.loading")} />
      ) : error ? (
        <ErrorBanner retryLabel={dmCopy(zh, "common.retry")} onRetry={onRetry}>
          {error}
        </ErrorBanner>
      ) : decisions.length === 0 ? (
        <Text as="p" size="caption" tone="muted">
          {dmCopy(zh, "work.outbound.empty")}
        </Text>
      ) : (
        <div className="grid gap-2.5">
          {decisions.map((decision) => (
            <ApprovalCard
              key={decision.operation_id}
              zh={zh}
              decision={decision}
              quarantined={quarantined}
              busy={busyId === decision.operation_id}
              onInspect={setInspectTarget}
              onDecide={onDecide}
              onResolve={onResolve}
            />
          ))}
        </div>
      )}

      <ApprovalDetailDialog
        zh={zh}
        decision={inspectTarget}
        open={Boolean(inspectTarget)}
        onOpenChange={(next) => {
          if (!next) setInspectTarget(null);
        }}
        quarantined={quarantined}
        busy={busyId !== null && inspectTarget?.operation_id === busyId}
        onDecide={onDecide}
        onResolve={onResolve}
      />
    </section>
  );
}
