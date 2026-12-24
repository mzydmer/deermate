"use client";

import {
  AlertTriangle,
  Bell,
  Check,
  ChevronDown,
  Moon,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { dmCopy, dmFormat, type CopyKey } from "../i18n/copy";
import type { AttentionQueueItem } from "../mate/model";
import type { PolicyDecision } from "../policy/model";
import { type ProactiveInboxItem } from "../triggers/model";
import { formatRelativeFire } from "../triggers/schedule";
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ErrorBanner,
  MotionTabs,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Text,
} from "../ui";

import { ApprovalCard, ApprovalDetailDialog } from "./approval-card";

const SOURCE_LABELS: Record<ProactiveInboxItem["source_kind"], CopyKey> = {
  trigger_reminder: "inbox.source.trigger_reminder",
  trigger_run: "inbox.source.trigger_run",
  task_attention: "inbox.source.task_attention",
  verification_result: "inbox.source.verification_result",
  source_change: "inbox.source.source_change",
  approval_request: "inbox.source.approval_request",
  lease_expiring: "inbox.source.lease_expiring",
};

type InboxAction = "read" | "done" | "dismiss" | "snooze_2h" | "snooze_tomorrow";
type InboxTab = "actionable" | "snoozed" | "done";

export function InboxTopBarButton({
  zh,
  unreadCount,
  quietActive,
  onOpen,
}: {
  zh: boolean;
  unreadCount: number;
  quietActive: boolean;
  onOpen: () => void;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      data-testid="topbar-inbox-button"
      aria-label={dmCopy(zh, "inbox.buttonLabel")}
      onClick={onOpen}
      className="relative inline-flex min-h-ds-control-sm items-center gap-1.5 px-2.5"
    >
      {quietActive ? (
        <Moon className="size-4" aria-hidden="true" />
      ) : (
        <Bell className="size-4" aria-hidden="true" />
      )}
      {unreadCount > 0 && (
        <span
          data-testid="topbar-inbox-count"
          className="inline-flex min-w-5 items-center justify-center rounded-ds-full bg-ink px-1.5 py-0.5 text-caption font-medium tabular-nums text-canvas"
        >
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </Button>
  );
}

function threadOf(item: ProactiveInboxItem): string {
  const fromAction = item.suggested_action?.thread_id;
  const fromEvidence = item.evidence?.thread_id;
  if (typeof fromAction === "string" && fromAction) return fromAction;
  if (typeof fromEvidence === "string" && fromEvidence) return fromEvidence;
  return "";
}

function InboxCard({
  zh,
  item,
  tab,
  timezone,
  onClose,
  onAction,
}: {
  zh: boolean;
  item: ProactiveInboxItem;
  tab: InboxTab;
  timezone: string;
  onClose: () => void;
  onAction: (action: InboxAction) => void;
}) {
  const threadId = threadOf(item);
  const isRun = item.source_kind === "trigger_run";
  const Icon = isRun ? Sparkles : Bell;
  const body = item.summary && item.summary !== item.title ? item.summary : "";
  const unread = item.state === "unread";
  return (
    <Card data-testid={`inbox-item-${item.id}`} className="grid gap-2 p-3.5">
      <div className="flex items-center justify-between gap-2 text-caption text-body">
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {unread && (
            <span className="size-1.5 shrink-0 rounded-ds-full bg-link-deep" aria-hidden="true" />
          )}
          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {dmCopy(zh, SOURCE_LABELS[item.source_kind] ?? "inbox.source.trigger_reminder")}
          </span>
          {item.priority === "urgent" && (
            <Badge variant="danger" icon={AlertTriangle}>
              {dmCopy(zh, "inbox.priority.urgent")}
            </Badge>
          )}
          {item.evidence?.draft_ready_for_approval === true && (
            <Badge variant="info">{dmCopy(zh, "triggers.run.draftReady")}</Badge>
          )}
        </span>
        <span className="shrink-0 tabular-nums">
          {formatRelativeFire(item.occurred_at, timezone, zh)}
        </span>
      </div>
      <Text as="p" size="sm" tone="ink" className="font-medium">
        {item.title}
      </Text>
      {body && (
        <Text as="p" size="sm" tone="body" className="line-clamp-4 whitespace-pre-wrap">
          {body}
        </Text>
      )}
      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        {threadId && (
          <Button size="sm" variant="primary" asChild>
            <Link href={`/workspace/chats/${threadId}`} onClick={onClose}>
              {dmCopy(zh, "inbox.act.open")}
            </Link>
          </Button>
        )}
        {item.state !== "done" && (
          <Button size="sm" variant="secondary" onClick={() => onAction("done")}>
            <Check className="size-3.5" aria-hidden="true" />
            {dmCopy(zh, "inbox.act.done")}
          </Button>
        )}
        {tab === "actionable" && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" data-testid={`inbox-snooze-${item.id}`}>
                {dmCopy(zh, "inbox.act.snooze")}
                <ChevronDown className="size-3.5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => onAction("snooze_2h")}>
                {dmCopy(zh, "inbox.act.snooze2h")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction("snooze_tomorrow")}>
                {dmCopy(zh, "inbox.act.snoozeTomorrow")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </Card>
  );
}

export function InboxDrawer({
  zh,
  open,
  onOpenChange,
  tab,
  onTabChange,
  items,
  pendingDecisions = [],
  attentionItems = [],
  quarantined = false,
  decisionBusyId = null,
  decisionError = "",
  unreadCount,
  deferredQuietCount,
  quietModeActive,
  nextQuietReleaseAt = 0,
  timezone,
  loading,
  error,
  onRetry,
  onMarkAllRead,
  onItemAction,
  onDecideApproval,
  onResolveApproval,
}: {
  zh: boolean;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  tab: InboxTab;
  onTabChange: (t: InboxTab) => void;
  items: ProactiveInboxItem[];
  pendingDecisions?: PolicyDecision[];
  attentionItems?: AttentionQueueItem[];
  quarantined?: boolean;
  decisionBusyId?: string | null;
  decisionError?: string;
  unreadCount: number;
  deferredQuietCount: number;
  quietModeActive: boolean;
  nextQuietReleaseAt?: number;
  timezone: string;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onMarkAllRead: () => void;
  onItemAction: (id: string, action: InboxAction) => void;
  onDecideApproval?: (
    decision: PolicyDecision,
    action: "approve" | "deny",
    issueLeaseOnly?: boolean,
  ) => void;
  onResolveApproval?: (
    decision: PolicyDecision,
    action: "mark_done" | "mark_denied",
  ) => void;
}) {
  const [inspectTarget, setInspectTarget] =
    React.useState<PolicyDecision | null>(null);

  const pendingVisible = React.useMemo(
    () => (tab === "actionable" ? pendingDecisions : []),
    [pendingDecisions, tab],
  );
  const mateAttentionVisible = React.useMemo(
    () =>
      tab === "actionable"
        ? attentionItems.filter(
            (q) =>
              q.kind !== "approve" &&
              q.kind !== "lease_expiring" &&
              !(q.kind === "outcome_unknown" && q.policy_decision),
          )
        : [],
    [attentionItems, tab],
  );
  const approvalOpIds = React.useMemo(
    () => new Set(pendingVisible.map((d) => d.operation_id)),
    [pendingVisible],
  );
  const visibleItems = React.useMemo(
    () =>
      tab === "actionable"
        ? items.filter(
            (item) =>
              !(
                item.source_kind === "approval_request" &&
                approvalOpIds.has(item.source_ref_id)
              ),
          )
        : items,
    [approvalOpIds, items, tab],
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        data-testid="proactive-inbox-drawer"
        className="flex w-full max-w-md flex-col gap-4 overflow-y-auto p-5 sm:p-6"
      >
        <SheetHeader className="p-0">
          <div className="flex min-h-ds-control-sm items-center justify-between gap-2 pr-10">
            <SheetTitle>{dmCopy(zh, "inbox.title")}</SheetTitle>
            {unreadCount > 0 && (
              <Button size="sm" variant="ghost" onClick={onMarkAllRead}>
                {dmCopy(zh, "inbox.markAllRead")}
              </Button>
            )}
          </div>
          <SheetDescription className="sr-only">{dmCopy(zh, "inbox.subtitle")}</SheetDescription>
        </SheetHeader>

        <MotionTabs
          label={dmCopy(zh, "inbox.title")}
          value={tab}
          onChange={(v) => onTabChange(v as InboxTab)}
          items={[
            {
              id: "actionable",
              label: unreadCount
                ? `${dmCopy(zh, "inbox.tab.actionable")} ${unreadCount}`
                : dmCopy(zh, "inbox.tab.actionable"),
            },
            { id: "snoozed", label: dmCopy(zh, "inbox.tab.snoozed") },
            { id: "done", label: dmCopy(zh, "inbox.tab.done") },
          ]}
        />

        {error && (
          <ErrorBanner retryLabel={dmCopy(zh, "triggers.action.retry")} onRetry={onRetry}>
            {error}
          </ErrorBanner>
        )}

        {decisionError && <ErrorBanner role="alert">{decisionError}</ErrorBanner>}

        {loading ? (
          <div className="grid gap-3">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : pendingVisible.length === 0 &&
          mateAttentionVisible.length === 0 &&
          visibleItems.length === 0 ? (
          !error && (
            <div className="grid gap-2 rounded-ds-lg border border-dashed border-hairline p-5 text-center">
              <Text as="p" size="sm" tone="ink" className="font-medium">
                {dmCopy(zh, "inbox.empty.title")}
              </Text>
              <Text as="p" size="caption" tone="body">
                {dmCopy(zh, "inbox.empty.desc")}
              </Text>
              <div className="pt-1">
                <Button size="sm" variant="secondary" asChild>
                  <Link href="/workspace/scheduled-tasks" onClick={() => onOpenChange(false)}>
                    {dmCopy(zh, "inbox.empty.cta")}
                  </Link>
                </Button>
              </div>
            </div>
          )
        ) : (
          <div className="grid gap-4">
            {mateAttentionVisible.length > 0 && (
              <section
                data-testid="inbox-mate-attention-section"
                className="grid gap-2.5"
              >
                <Text size="caption" tone="ink" className="font-medium">
                  {dmCopy(zh, "mate.board.col.needsYou")} (
                  {mateAttentionVisible.length})
                </Text>
                {mateAttentionVisible.map((q) => (
                  <Card
                    key={q.id}
                    variant="compact"
                    className="grid gap-1.5 bg-canvas p-3.5"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="warning">
                        {dmCopy(
                          zh,
                          q.kind === "decide"
                            ? "mate.reason.decide"
                            : q.kind === "step_failed"
                              ? "mate.reason.step_failed"
                              : q.kind === "stop_requested"
                                ? "mate.reason.stop_requested"
                                : q.kind === "outcome_unknown"
                                  ? "mate.reason.outcome_unknown"
                                  : "mate.reason.answer",
                        )}
                      </Badge>
                    </div>
                    <Text as="p" size="sm" tone="ink" className="font-medium">
                      {q.item_title ?? q.title}
                    </Text>
                    <Text as="p" size="caption" tone="body">
                      {q.summary}
                    </Text>
                    <div className="pt-1">
                      <Button size="sm" variant="secondary" asChild>
                        <Link href="/workspace" onClick={() => onOpenChange(false)}>
                          {dmCopy(zh, "mate.board.open")}
                        </Link>
                      </Button>
                    </div>
                  </Card>
                ))}
              </section>
            )}
            {pendingVisible.length > 0 && (
              <section
                data-testid="inbox-approvals-section"
                className="grid gap-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <Text size="caption" tone="ink" className="font-medium">
                    {dmCopy(zh, "inbox.group.pendingApproval")} (
                    {pendingVisible.length})
                  </Text>
                </div>
                {pendingVisible.map((decision) => (
                  <ApprovalCard
                    key={decision.operation_id}
                    zh={zh}
                    decision={decision}
                    timezone={timezone}
                    quarantined={quarantined}
                    busy={decisionBusyId === decision.operation_id}
                    onInspect={setInspectTarget}
                    onDecide={onDecideApproval}
                    onResolve={onResolveApproval}
                  />
                ))}
              </section>
            )}

            {visibleItems.length > 0 && (
              <section className="grid gap-2.5">
                {pendingVisible.length > 0 && (
                  <Text size="caption" tone="muted" className="font-medium">
                    {dmCopy(zh, "inbox.group.otherItems")}
                  </Text>
                )}
                {visibleItems.map((item) => (
                  <InboxCard
                    key={item.id}
                    zh={zh}
                    item={item}
                    tab={tab}
                    timezone={timezone}
                    onClose={() => onOpenChange(false)}
                    onAction={(action) => onItemAction(item.id, action)}
                  />
                ))}
              </section>
            )}
          </div>
        )}

        {quietModeActive && (
          <div
            data-testid="inbox-quiet-note"
            className="mt-auto flex items-start gap-2 rounded-ds-md bg-canvas-soft px-3 py-2.5 text-caption text-body"
          >
            <Moon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {dmFormat(zh, "inbox.quietNote", {
                time: nextQuietReleaseAt
                  ? formatRelativeFire(nextQuietReleaseAt, timezone, zh)
                  : "—",
              })}
              {deferredQuietCount > 0 &&
                ` ${dmFormat(zh, "inbox.quietNoteHeld", { count: deferredQuietCount })}`}
            </span>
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
          busy={
            decisionBusyId !== null &&
            inspectTarget?.operation_id === decisionBusyId
          }
          onDecide={onDecideApproval}
          onResolve={onResolveApproval}
        />
      </SheetContent>
    </Sheet>
  );
}
