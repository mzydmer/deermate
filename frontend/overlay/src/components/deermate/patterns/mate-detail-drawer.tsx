"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  LoaderCircle,
  Square,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { dmCopy, dmFormat } from "../i18n/copy";
import {
  shouldShowExecutor,
  type DelegationDecision,
  type DelegationItem,
  type DelegationStep,
} from "../mate/model";
import type { PolicyDecision } from "../policy/model";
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
  ScrollArea,
  SegmentedControl,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  StatusBadge,
  Text,
} from "../ui";

import { ApprovalCard } from "./approval-card";

function stepIcon(state: DelegationStep["state"]) {
  switch (state) {
    case "completed":
      return <CheckCircle2 className="size-4 shrink-0 text-link-deep" aria-hidden="true" />;
    case "running":
      return (
        <LoaderCircle
          className="size-4 shrink-0 text-link-deep motion-safe:animate-spin"
          aria-hidden="true"
        />
      );
    case "failed":
    case "outcome_unknown":
      return <XCircle className="size-4 shrink-0 text-error-deep" aria-hidden="true" />;
    case "cancel_requested":
      return <AlertTriangle className="size-4 shrink-0 text-warning-deep" aria-hidden="true" />;
    default:
      return <Circle className="size-4 shrink-0 text-body" aria-hidden="true" />;
  }
}

export function MateDetailDrawer({
  zh,
  item,
  open,
  canMutate,
  busy,
  linkedPolicyDecision = null,
  decisionCardSlot,
  deliverableSlot,
  onOpenChange,
  onStop,
  onRecoverStep,
  onApprovePolicy,
  onRejectPolicy,
  onInspectPolicy,
}: {
  zh: boolean;
  item: DelegationItem | null;
  open: boolean;
  canMutate: boolean;
  busy: boolean;
  linkedPolicyDecision?: PolicyDecision | null;
  decisionCardSlot?: (dec: DelegationDecision) => React.ReactNode;
  deliverableSlot?: React.ReactNode;
  onOpenChange: (open: boolean) => void;
  onStop: (itemId: string) => void;
  onRecoverStep: (
    itemId: string,
    stepId: string,
    action:
      | "wait_device"
      | "fallback_research"
      | "skip_step"
      | "reconcile_done"
      | "reconcile_retry",
  ) => void;
  onApprovePolicy?: (decision: PolicyDecision) => void;
  onRejectPolicy?: (decision: PolicyDecision) => void;
  onInspectPolicy?: (decision: PolicyDecision) => void;
}) {
  const [viewMode, setViewMode] = React.useState<"item" | "process">("item");
  const [reconcileStep, setReconcileStep] =
    React.useState<DelegationStep | null>(null);

  React.useEffect(() => {
    if (open) setViewMode("item");
  }, [open, item?.id]);

  const pendingDecision = item?.decisions.find((d) => d.state === "pending");
  const failedStep = item?.steps.find((s) => s.state === "failed");
  const unknownStep = item?.steps.find((s) => s.state === "outcome_unknown");
  const isStopping =
    Boolean(item?.stop_requested_at && !item?.stop_confirmed_at) ||
    item?.needs_reason === "stop_requested";
  const canStop =
    Boolean(item) &&
    canMutate &&
    !item?.quarantined &&
    !isStopping &&
    (item?.item_state === "running" || item?.item_state === "preparing") &&
    item?.brief_status === "admitted";

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          data-testid="mate-detail-drawer"
          className="flex w-full max-w-xl flex-col gap-4 overflow-y-auto p-5 sm:p-6"
        >
          {!item ? (
            <div className="py-12 text-center">
              <Text tone="body">{dmCopy(zh, "mate.drawer.emptyItem")}</Text>
            </div>
          ) : (
            <>
              <SheetHeader className="gap-2 p-0 pr-8 text-left">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge domain="mate" status={item.item_state} />
                  <Text size="caption" tone="body">
                    {dmCopy(
                      zh,
                      item.template === "code_change"
                        ? "mate.template.code_change"
                        : "mate.template.decision",
                    )}
                  </Text>
                  {item.brief.read_only && (
                    <Badge variant="default">
                      {dmCopy(zh, "mate.split.access.read_only")}
                    </Badge>
                  )}
                </div>
                <SheetTitle>{item.title}</SheetTitle>
                <SheetDescription className="sr-only">
                  {item.goal}
                </SheetDescription>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <SegmentedControl
                    label={dmCopy(zh, "mate.drawer.tab.item")}
                    value={viewMode}
                    onChange={(v) => setViewMode(v as "item" | "process")}
                    items={[
                      {
                        value: "item",
                        label: dmCopy(zh, "mate.drawer.tab.item"),
                      },
                      {
                        value: "process",
                        label: dmCopy(zh, "mate.drawer.tab.process"),
                      },
                    ]}
                  />
                  {canStop && (
                    <Button
                      variant="secondary"
                      size="sm"
                      type="button"
                      disabled={busy}
                      data-testid="mate-drawer-stop"
                      onClick={() => onStop(item.id)}
                      className="max-[600px]:min-h-ds-touch"
                    >
                      <Square className="size-3.5" aria-hidden="true" />
                      {dmCopy(zh, "mate.drawer.stop")}
                    </Button>
                  )}
                </div>
              </SheetHeader>

              {viewMode === "item" ? (
                <div className="grid gap-4">
                  {/* Single-shot stop requested banner (NO resend button) */}
                  {isStopping && (
                    <Card
                      variant="compact"
                      data-testid="mate-drawer-stopping-banner"
                      className="grid gap-2 border-hairline bg-warning-soft text-warning-deep"
                    >
                      <Text size="sm" tone="ink" className="font-medium">
                        {dmCopy(zh, "mate.drawer.stoppingTitle")}
                      </Text>
                      <Text size="caption" tone="body">
                        {dmCopy(zh, "mate.drawer.stoppingBody")}
                      </Text>
                      <div>
                        <Button variant="secondary" size="sm" asChild>
                          <Link href="/admin/agents">
                            {dmCopy(zh, "mate.drawer.checkDevice")}
                          </Link>
                        </Button>
                      </div>
                    </Card>
                  )}

                  {/* Decision action card slot (Slice 3 populates full deadline/quiet controls) */}
                  {pendingDecision && decisionCardSlot?.(pendingDecision)}

                  {/* Linked outbound approval card (no keyboard shortcut; 5s undo wired by parent) */}
                  {linkedPolicyDecision?.state === "pending_approval" && (
                      <ApprovalCard
                        zh={zh}
                        decision={linkedPolicyDecision}
                        quarantined={item.quarantined || !canMutate}
                        busy={busy}
                        onInspect={onInspectPolicy}
                        onDecide={(_d, action) => {
                          if (action === "approve")
                            onApprovePolicy?.(linkedPolicyDecision);
                          else onRejectPolicy?.(linkedPolicyDecision);
                        }}
                      />
                    )}

                  {/* Outcome unknown reconciliation (never auto-retries) */}
                  {unknownStep && (
                    <Card
                      variant="compact"
                      data-testid="mate-drawer-unknown-card"
                      className="grid gap-2.5 border-hairline bg-warning-soft"
                    >
                      <Text size="sm" tone="ink" className="font-medium">
                        {dmCopy(zh, "mate.drawer.unknownTitle")}
                      </Text>
                      <Text size="caption" tone="body">
                        {dmCopy(zh, "mate.drawer.unknownBody")}
                      </Text>
                      <div>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busy || item.quarantined || !canMutate}
                          data-testid="mate-drawer-reconcile-btn"
                          onClick={() => setReconcileStep(unknownStep)}
                          className="max-[600px]:min-h-ds-touch"
                        >
                          {dmCopy(zh, "mate.board.reconcile")}
                        </Button>
                      </div>
                    </Card>
                  )}

                  {/* Step failed card with ONLY Go-admitted options */}
                  {failedStep && (
                    <Card
                      variant="compact"
                      data-testid="mate-drawer-failed-card"
                      className="grid gap-2.5 border-hairline bg-error-soft"
                    >
                      <Text size="sm" tone="ink" className="font-medium">
                        {dmCopy(zh, "mate.drawer.failTitle")}
                      </Text>
                      <Text size="caption" tone="body">
                        {failedStep.error_message ?? failedStep.title}
                      </Text>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busy || item.quarantined || !canMutate}
                          onClick={() =>
                            onRecoverStep(item.id, failedStep.id, "wait_device")
                          }
                          className="max-[600px]:min-h-ds-touch"
                        >
                          {dmCopy(zh, "mate.drawer.failWait")}
                        </Button>
                        {failedStep.access_mode === "read_only" && (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busy || item.quarantined || !canMutate}
                            onClick={() =>
                              onRecoverStep(
                                item.id,
                                failedStep.id,
                                "fallback_research",
                              )
                            }
                            className="max-[600px]:min-h-ds-touch"
                          >
                            {dmCopy(zh, "mate.drawer.failResearch")}
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy || item.quarantined || !canMutate}
                          onClick={() =>
                            onRecoverStep(item.id, failedStep.id, "skip_step")
                          }
                          className="max-[600px]:min-h-ds-touch"
                        >
                          {dmCopy(zh, "mate.drawer.failSkip")}
                        </Button>
                      </div>
                      {failedStep.access_mode === "read_only" && (
                        <Text size="caption" tone="body">
                          {dmCopy(zh, "mate.drawer.failResearchHint")}
                        </Text>
                      )}
                    </Card>
                  )}

                  {/* Deliverable slot (Slice 3 renders decision / code templates) */}
                  {deliverableSlot}

                  {/* Sequential step timeline (no "同时进行" wording) */}
                  <section className="grid gap-2.5">
                    <Text size="caption" tone="ink" className="font-medium">
                      {dmCopy(zh, "mate.drawer.stepsTitle")}
                    </Text>
                    <ol className="grid gap-2.5">
                      {item.steps.map((st) => {
                        const showExec = shouldShowExecutor(item, st, "item");
                        return (
                          <li
                            key={st.id}
                            data-testid={`mate-step-row-${st.seq}`}
                            className="flex items-start gap-2.5 rounded-ds-md border border-hairline bg-canvas p-3"
                          >
                            <div className="pt-0.5">{stepIcon(st.state)}</div>
                            <div className="grid min-w-0 flex-1 gap-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <Text tone="ink" className="font-medium">
                                  {st.seq}. {st.title}
                                </Text>
                                <Badge variant="default">
                                  {dmCopy(
                                    zh,
                                    st.access_mode === "outbound"
                                      ? "mate.split.access.outbound"
                                      : st.access_mode === "write_worktree"
                                        ? "mate.split.access.write_worktree"
                                        : "mate.split.access.read_only",
                                  )}
                                </Badge>
                              </div>
                              {st.summary && (
                                <Text size="caption" tone="body">
                                  {st.summary}
                                </Text>
                              )}
                              {showExec && (st.adapter_id ?? st.device_name) && (
                                <div
                                  data-testid={`mate-step-executor-${st.seq}`}
                                  className="flex flex-wrap items-center gap-1.5 pt-0.5"
                                >
                                  <Badge variant="default">
                                    {[st.adapter_id, st.device_name]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </Badge>
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                    <Text size="caption" tone="body">
                      {dmCopy(zh, "mate.drawer.processHint")}
                    </Text>
                  </section>
                </div>
              ) : (
                /* Process / audit view: ALWAYS reveals executor, device, work ID, logs */
                <div
                  data-testid="mate-drawer-process-view"
                  className="grid gap-3"
                >
                  {item.steps.map((st) => (
                    <Card key={st.id} variant="compact" className="grid gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Text tone="ink" className="font-medium">
                          {st.seq}. {st.title}
                        </Text>
                        <Badge variant="default">{st.state}</Badge>
                      </div>
                      <div className="grid gap-1 text-caption text-body sm:grid-cols-2">
                        <span>
                          {dmCopy(zh, "mate.drawer.executorLabel")}:{" "}
                          {st.adapter_id ?? "—"}
                        </span>
                        <span>
                          {dmCopy(zh, "mate.drawer.deviceLabel")}:{" "}
                          {st.device_name ?? st.device_id ?? "—"}
                        </span>
                        {st.project_id && (
                          <span>
                            {dmCopy(zh, "mate.drawer.projectLabel")}:{" "}
                            {st.project_id}
                          </span>
                        )}
                        {st.work_id && (
                          <span>
                            {dmCopy(zh, "mate.drawer.workIdLabel")}:{" "}
                            {st.work_id}
                          </span>
                        )}
                      </div>
                      <div className="grid gap-1 pt-1">
                        <Text size="caption" tone="ink">
                          {dmCopy(zh, "mate.drawer.logsTitle")}
                        </Text>
                        {st.logs && st.logs.length > 0 ? (
                          <ScrollArea className="max-h-36 rounded-ds-md border border-hairline bg-canvas-soft p-2.5">
                            <pre className="whitespace-pre-wrap break-words font-mono text-code text-body">
                              {st.logs.join("\n")}
                            </pre>
                          </ScrollArea>
                        ) : (
                          <Text size="caption" tone="body">
                            {dmCopy(zh, "mate.drawer.noLogs")}
                          </Text>
                        )}
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>

      <Dialog
        open={Boolean(reconcileStep)}
        onOpenChange={(next) => {
          if (!next) setReconcileStep(null);
        }}
      >
        <DialogContent data-testid="mate-reconcile-dialog">
          <DialogHeader>
            <DialogTitle>{dmCopy(zh, "mate.drawer.unknownTitle")}</DialogTitle>
            <DialogDescription>
              {dmCopy(zh, "mate.drawer.unknownBody")}
              {reconcileStep ? ` (${reconcileStep.title})` : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-wrap gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setReconcileStep(null)}
            >
              {dmCopy(zh, "mate.drawer.unknownCancel")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              data-testid="mate-reconcile-retry"
              onClick={() => {
                if (item && reconcileStep) {
                  onRecoverStep(item.id, reconcileStep.id, "reconcile_retry");
                }
                setReconcileStep(null);
              }}
            >
              {dmCopy(zh, "mate.drawer.unknownRetry")}
            </Button>
            <Button
              variant="primary"
              size="sm"
              data-testid="mate-reconcile-done"
              onClick={() => {
                if (item && reconcileStep) {
                  onRecoverStep(item.id, reconcileStep.id, "reconcile_done");
                }
                setReconcileStep(null);
              }}
            >
              {dmCopy(zh, "mate.drawer.unknownDone")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function formatMateCountTitle(count: number, baseTitle: string): string {
  return count > 0 ? `(${count}) ${baseTitle}` : baseTitle;
}

export { dmFormat };
