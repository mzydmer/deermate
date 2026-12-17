"use client";

import { AlertTriangle, Check, ExternalLink, ShieldCheck, X } from "lucide-react";
import * as React from "react";

import { adapterDisplayLabel } from "../agents/model";
import { type CopyKey, dmCopy, dmFormat } from "../i18n/copy";
import {
  isLeaseOnlyPush,
  decisionTargetSummary,
  type PolicyDecision,
} from "../policy/model";
import { formatRelativeFire } from "../triggers/schedule";
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  KeyValue,
  ScrollArea,
  Text,
} from "../ui";

const ACTION_KEYS: Record<string, CopyKey> = {
  "vcs.push_branch": "policy.action.vcs.push_branch",
  "vcs.open_pr": "policy.action.vcs.open_pr",
  "vcs.comment": "policy.action.vcs.comment",
  "http.write": "policy.action.http.write",
  "message.send": "policy.action.message.send",
};

const STATE_KEYS: Record<PolicyDecision["state"], CopyKey> = {
  pending_approval: "approval.state.pending_approval",
  approved: "approval.state.approved",
  executing: "approval.state.executing",
  done: "approval.state.done",
  denied: "approval.state.denied",
  expired: "approval.state.expired",
  outcome_unknown: "approval.state.outcome_unknown",
};

const STATE_VARIANTS: Record<
  PolicyDecision["state"],
  "default" | "info" | "success" | "warning" | "danger"
> = {
  pending_approval: "warning",
  approved: "info",
  executing: "info",
  done: "success",
  denied: "default",
  expired: "default",
  outcome_unknown: "danger",
};

const VERDICT_KEYS: Record<string, CopyKey> = {
  allow: "approval.verdict.allow",
  require_approval: "approval.verdict.require_approval",
  deny: "approval.verdict.deny",
};

const VERDICT_VARIANTS: Record<
  string,
  "default" | "info" | "success" | "warning" | "danger"
> = {
  allow: "success",
  require_approval: "warning",
  deny: "danger",
};

export function ApprovalCard({
  zh,
  decision,
  timezone = "UTC",
  quarantined = false,
  busy = false,
  onInspect,
  onDecide,
  onResolve,
}: {
  zh: boolean;
  decision: PolicyDecision;
  timezone?: string;
  quarantined?: boolean;
  busy?: boolean;
  onInspect?: (d: PolicyDecision) => void;
  onDecide?: (
    d: PolicyDecision,
    action: "approve" | "deny",
    issueLeaseOnly?: boolean,
  ) => void;
  onResolve?: (
    d: PolicyDecision,
    action: "mark_done" | "mark_denied",
  ) => void;
}) {
  const actionKey = ACTION_KEYS[decision.action_kind];
  const actionLabel = actionKey
    ? dmCopy(zh, actionKey)
    : decision.action_kind;
  const leaseOnly = isLeaseOnlyPush(decision);
  const verdictKey = decision.review_verdict
    ? VERDICT_KEYS[decision.review_verdict]
    : undefined;
  const target = decisionTargetSummary(decision);

  return (
    <Card
      variant="compact"
      data-testid={`approval-card-${decision.operation_id}`}
      className="grid gap-2.5 bg-canvas p-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={STATE_VARIANTS[decision.state]}>
            {dmCopy(zh, STATE_KEYS[decision.state])}
          </Badge>
          <Badge variant="default" icon={ShieldCheck}>
            {actionLabel}
          </Badge>
          {verdictKey && (
            <Badge
              variant={VERDICT_VARIANTS[decision.review_verdict ?? ""] ?? "default"}
            >
              {dmCopy(zh, verdictKey)}
            </Badge>
          )}
        </div>
        {decision.expires_at > 0 && decision.state === "pending_approval" && (
          <Text size="caption" tone="muted" className="tabular-nums">
            {dmFormat(zh, "approval.expires", {
              time: formatRelativeFire(decision.expires_at, timezone, zh),
            })}
          </Text>
        )}
      </div>

      <div className="grid gap-1">
        <Text as="p" size="sm" tone="ink" className="font-medium break-all">
          {target}
        </Text>
        {decision.intent.title && (
          <Text as="p" size="caption" tone="body" className="line-clamp-2">
            {decision.intent.title}
          </Text>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {decision.adapter && (
            <Text size="caption" tone="muted">
              {dmFormat(zh, "approval.adapter", {
                adapter: adapterDisplayLabel(decision.adapter),
              })}
            </Text>
          )}
          {decision.review_reason && (
            <Text size="caption" tone="muted" className="truncate">
              {decision.review_reason}
            </Text>
          )}
        </div>
      </div>

      {decision.state === "outcome_unknown" && (
        <div
          data-testid={`approval-unknown-${decision.operation_id}`}
          className="flex items-start gap-2 rounded-ds-md border border-hairline bg-warning-soft px-3 py-2 text-caption text-warning-deep"
        >
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>{dmCopy(zh, "approval.outcomeUnknownHint")}</span>
        </div>
      )}

      {decision.error_message && decision.state !== "pending_approval" && (
        <Text as="p" size="caption" tone="danger">
          {decision.error_message}
        </Text>
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {decision.state === "pending_approval" && onDecide && (
          <>
            <Button
              size="sm"
              variant="primary"
              data-testid={`approval-approve-${decision.operation_id}`}
              loading={busy}
              disabled={quarantined || busy}
              onClick={() => onDecide(decision, "approve", leaseOnly)}
            >
              <Check className="size-3.5" aria-hidden="true" />
              {dmCopy(
                zh,
                leaseOnly
                  ? "approval.approveLeaseOnly"
                  : "approval.approveOnce",
              )}
            </Button>
            <Button
              size="sm"
              variant="danger"
              data-testid={`approval-deny-${decision.operation_id}`}
              disabled={quarantined || busy}
              onClick={() => onDecide(decision, "deny")}
            >
              <X className="size-3.5" aria-hidden="true" />
              {dmCopy(zh, "approval.deny")}
            </Button>
          </>
        )}

        {decision.state === "outcome_unknown" && onResolve && (
          <>
            <Button
              size="sm"
              variant="secondary"
              data-testid={`approval-mark-done-${decision.operation_id}`}
              loading={busy}
              disabled={quarantined || busy}
              onClick={() => onResolve(decision, "mark_done")}
            >
              {dmCopy(zh, "approval.markDone")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              data-testid={`approval-mark-denied-${decision.operation_id}`}
              disabled={quarantined || busy}
              onClick={() => onResolve(decision, "mark_denied")}
            >
              {dmCopy(zh, "approval.markDenied")}
            </Button>
          </>
        )}

        {onInspect && (
          <Button
            size="sm"
            variant="ghost"
            data-testid={`approval-inspect-${decision.operation_id}`}
            onClick={() => onInspect(decision)}
          >
            {dmCopy(zh, "approval.inspect")}
          </Button>
        )}

        {decision.state === "done" && decision.receipt?.url && (
          <Button size="sm" variant="ghost" asChild>
            <a
              href={decision.receipt.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              {dmCopy(zh, "approval.receiptLink")}
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          </Button>
        )}
      </div>
    </Card>
  );
}

export function ApprovalDetailDialog({
  zh,
  decision,
  open,
  onOpenChange,
  quarantined = false,
  busy = false,
  onDecide,
  onResolve,
}: {
  zh: boolean;
  decision: PolicyDecision | null;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  quarantined?: boolean;
  busy?: boolean;
  onDecide?: (
    d: PolicyDecision,
    action: "approve" | "deny",
    issueLeaseOnly?: boolean,
  ) => void;
  onResolve?: (
    d: PolicyDecision,
    action: "mark_done" | "mark_denied",
  ) => void;
}) {
  if (!decision) return null;
  const leaseOnly = isLeaseOnlyPush(decision);
  const verdictKey = decision.review_verdict
    ? VERDICT_KEYS[decision.review_verdict]
    : undefined;
  const intent = decision.intent;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="approval-detail-dialog"
        className="sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>{dmCopy(zh, "approval.detailTitle")}</DialogTitle>
          <DialogDescription>{decisionTargetSummary(decision)}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={STATE_VARIANTS[decision.state]}>
              {dmCopy(zh, STATE_KEYS[decision.state])}
            </Badge>
            {verdictKey && (
              <Badge
                variant={
                  VERDICT_VARIANTS[decision.review_verdict ?? ""] ?? "default"
                }
              >
                {dmCopy(zh, verdictKey)}
              </Badge>
            )}
          </div>

          {intent.repository && (
            <KeyValue
              label={dmCopy(zh, "approval.repo")}
              value={intent.repository}
              mono
            />
          )}
          {intent.branch && (
            <KeyValue
              label={dmCopy(zh, "approval.branch")}
              value={intent.branch}
              mono
            />
          )}
          {intent.base_branch && (
            <KeyValue
              label={dmCopy(zh, "approval.baseBranch")}
              value={intent.base_branch}
              mono
            />
          )}
          {intent.commit_sha && (
            <KeyValue
              label={dmCopy(zh, "approval.commitSha")}
              value={intent.commit_sha}
              mono
              copy
            />
          )}
          {Boolean(intent.issue_number) && (
            <KeyValue
              label={dmCopy(zh, "approval.issueNumber")}
              value={`#${intent.issue_number}`}
              mono
            />
          )}
          {intent.diff_digest && (
            <KeyValue
              label={dmCopy(zh, "approval.diffDigest")}
              value={intent.diff_digest}
              mono
            />
          )}
          {decision.review_reason && (
            <KeyValue
              label={dmCopy(zh, "approval.reviewReason")}
              value={decision.review_reason}
            />
          )}

          {(Boolean(intent.diff_summary) || Boolean(intent.body)) && (
            <div className="grid gap-1.5">
              <Text size="caption" tone="body" className="font-medium">
                {dmCopy(zh, "approval.diffSummary")}
              </Text>
              <ScrollArea className="max-h-48 rounded-ds-md border border-hairline bg-canvas-soft p-3">
                <pre className="whitespace-pre-wrap break-words font-mono text-caption text-ink">
                  {[intent.diff_summary, intent.body]
                    .filter(Boolean)
                    .join("\n\n")}
                </pre>
              </ScrollArea>
            </div>
          )}

          {decision.state === "outcome_unknown" && (
            <div className="rounded-ds-md border border-hairline bg-warning-soft px-3 py-2 text-caption text-warning-deep">
              {dmCopy(zh, "approval.outcomeUnknownHint")}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          {decision.state === "pending_approval" && onDecide && (
            <>
              <Button
                variant="danger"
                size="sm"
                disabled={quarantined || busy}
                onClick={() => onDecide(decision, "deny")}
              >
                {dmCopy(zh, "approval.deny")}
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={busy}
                disabled={quarantined || busy}
                onClick={() => onDecide(decision, "approve", leaseOnly)}
              >
                {dmCopy(
                  zh,
                  leaseOnly
                    ? "approval.approveLeaseOnly"
                    : "approval.approveOnce",
                )}
              </Button>
            </>
          )}
          {decision.state === "outcome_unknown" && onResolve && (
            <>
              <Button
                variant="ghost"
                size="sm"
                disabled={quarantined || busy}
                onClick={() => onResolve(decision, "mark_denied")}
              >
                {dmCopy(zh, "approval.markDenied")}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                loading={busy}
                disabled={quarantined || busy}
                onClick={() => onResolve(decision, "mark_done")}
              >
                {dmCopy(zh, "approval.markDone")}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
