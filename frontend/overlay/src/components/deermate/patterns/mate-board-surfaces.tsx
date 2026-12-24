"use client";

import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  Search,
  Sparkles,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { type CopyKey, dmCopy, dmFormat } from "../i18n/copy";
import {
  formatDeadlineText,
  mapItemToBoardColumn,
  stepProgressClass,
  type AttentionQueueItem,
  type DelegationItem,
  type MateItemState,
  type MateTemplate,
} from "../mate/model";
import type { PolicyDecision } from "../policy/model";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Heading,
  Input,
  InputGroup,
  Kbd,
  SegmentedControl,
  Skeleton,
  StatusBadge,
  Text,
  Textarea,
} from "../ui";
import { cn } from "../ui/utils";

const REASON_LABEL_KEYS: Record<AttentionQueueItem["kind"], CopyKey> = {
  decide: "mate.reason.decide",
  approve: "mate.reason.approve",
  answer: "mate.reason.answer",
  outcome_unknown: "mate.reason.outcome_unknown",
  step_failed: "mate.reason.step_failed",
  stop_requested: "mate.reason.stop_requested",
  lease_expiring: "mate.reason.lease_expiring",
};

const REASON_VARIANTS: Record<
  AttentionQueueItem["kind"],
  "default" | "info" | "success" | "warning" | "danger"
> = {
  decide: "warning",
  approve: "warning",
  answer: "info",
  outcome_unknown: "danger",
  step_failed: "danger",
  stop_requested: "warning",
  lease_expiring: "warning",
};

export type PendingUndoState = {
  id: string;
  label: string;
  remainingSec: number;
  kind: "approve" | "reject" | "adopt";
};

export function MateUndoBar({
  zh,
  pending,
  onUndo,
}: {
  zh: boolean;
  pending: PendingUndoState | null;
  onUndo: () => void;
}) {
  if (!pending) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="mate-undo-bar"
      className="fixed right-4 bottom-4 left-4 z-50 mx-auto flex max-w-lg flex-wrap items-center justify-between gap-3 rounded-ds-lg border border-hairline-strong bg-ink px-4 py-3 text-canvas shadow-ds-level-3"
    >
      <Text size="sm" className="min-w-0 flex-1 text-canvas">
        {pending.label}
      </Text>
      <Button
        size="sm"
        variant="secondary"
        data-testid="mate-undo-button"
        onClick={onUndo}
        className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
      >
        <Undo2 className="size-3.5" aria-hidden="true" />
        {dmCopy(zh, "mate.board.undo")}
      </Button>
    </div>
  );
}

export function MateComposer({
  zh,
  value,
  onChange,
  onSubmit,
  submitting,
  disabled,
  inputRef,
}: {
  zh: boolean;
  value: string;
  onChange: (v: string) => void;
  onSubmit: (templateHint?: MateTemplate) => void;
  submitting: boolean;
  disabled: boolean;
  inputRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const canSend = value.trim().length > 0 && !submitting && !disabled;

  function applyTemplate(tpl: MateTemplate) {
    const key: CopyKey =
      tpl === "code_change"
        ? "mate.template.code_change.prefill"
        : "mate.template.decision.prefill";
    onChange(dmCopy(zh, key));
    inputRef?.current?.focus();
  }

  return (
    <section
      data-testid="mate-composer"
      className="grid gap-3 rounded-ds-lg border border-control-border bg-canvas p-4 shadow-ds-level-2"
    >
      <Textarea
        ref={inputRef}
        data-testid="message-input"
        aria-label={dmCopy(zh, "mate.composer.label")}
        placeholder={dmCopy(zh, "mate.composer.placeholder")}
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (canSend) onSubmit();
          }
        }}
        className="max-h-48 min-h-14 border-0 bg-transparent p-1 focus-visible:outline-0"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            type="button"
            disabled={disabled}
            data-testid="mate-template-decision"
            onClick={() => applyTemplate("decision")}
            className="max-[600px]:min-h-ds-touch"
          >
            {dmCopy(zh, "mate.template.decision")}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            type="button"
            disabled={disabled}
            data-testid="mate-template-code"
            onClick={() => applyTemplate("code_change")}
            className="max-[600px]:min-h-ds-touch"
          >
            {dmCopy(zh, "mate.template.code_change")}
          </Button>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-2 text-caption text-body min-[600px]:inline-flex">
            <span className="inline-flex items-center gap-1">
              <Kbd>/</Kbd>
              {dmCopy(zh, "mate.composer.hint.focus")}
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>Enter</Kbd>
              {dmCopy(zh, "mate.composer.hint.submit")}
            </span>
            <span className="inline-flex items-center gap-1">
              <Kbd>⇧↵</Kbd>
              {dmCopy(zh, "mate.composer.hint.newline")}
            </span>
          </span>
          <Button
            variant="primary"
            size="sm"
            type="button"
            data-testid="mate-composer-submit"
            loading={submitting}
            disabled={!canSend}
            onClick={() => onSubmit()}
            className="max-[600px]:min-h-ds-touch max-[600px]:px-4"
          >
            {submitting
              ? dmCopy(zh, "mate.composer.submitting")
              : dmCopy(zh, "mate.composer.submit")}
          </Button>
        </div>
      </div>
    </section>
  );
}

export function MateLiveBoard({
  zh,
  timezone,
  items,
  endedCount,
  attentionQueue,
  loading,
  itemsError,
  queueError,
  quarantined,
  canMutate,
  focusedCardId,
  announcement,
  onRetry,
  onOpenItem,
  onOpenPolicyInspect,
  onQuickPickOption,
  onQueueApprove,
  onQueueReject,
  onQuickRecover,
  onAdoptItem,
  onOpenEnvironmentSettings,
  onOpenModelSettings,
  modelsCount,
}: {
  zh: boolean;
  timezone: string;
  items: DelegationItem[];
  endedCount: number;
  attentionQueue: AttentionQueueItem[];
  loading: boolean;
  itemsError: string;
  queueError: string;
  quarantined: boolean;
  canMutate: boolean;
  focusedCardId: string | null;
  announcement: string;
  onRetry: () => void;
  onOpenItem: (itemId: string) => void;
  onOpenPolicyInspect: (decision: PolicyDecision) => void;
  onQuickPickOption: (q: AttentionQueueItem, key: string) => void;
  onQueueApprove: (decision: PolicyDecision) => void;
  onQueueReject: (decision: PolicyDecision) => void;
  onQuickRecover: (
    q: AttentionQueueItem,
    action: "wait_device" | "fallback_research" | "skip_step",
  ) => void;
  onAdoptItem: (itemId: string) => void;
  onOpenEnvironmentSettings: () => void;
  onOpenModelSettings: () => void;
  modelsCount: number;
}) {
  const activeItems = items.filter(
    (it) => mapItemToBoardColumn(it) === "active",
  );
  const deliveredItems = items.filter(
    (it) => mapItemToBoardColumn(it) === "delivered",
  );

  const hasAny =
    attentionQueue.length > 0 ||
    activeItems.length > 0 ||
    deliveredItems.length > 0 ||
    endedCount > 0;

  return (
    <div className="grid gap-4">
      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>

      {quarantined && (
        <ErrorBanner data-testid="mate-quarantine-banner">
          {dmCopy(zh, "mate.board.quarantined")}
        </ErrorBanner>
      )}
      {!canMutate && !quarantined && (
        <div
          role="status"
          className="rounded-ds-md border border-hairline bg-canvas-soft-2 px-4 py-2.5 text-body-sm text-body"
        >
          {dmCopy(zh, "mate.board.memberReadOnly")}
        </div>
      )}

      {itemsError && (
        <ErrorBanner onRetry={onRetry} retryLabel={dmCopy(zh, "common.retry")}>
          {itemsError}
        </ErrorBanner>
      )}

      {!itemsError && queueError && (
        <ErrorBanner
          data-testid="mate-partial-queue-error"
          onRetry={onRetry}
          retryLabel={dmCopy(zh, "common.retry")}
        >
          {dmCopy(zh, "mate.board.partialQueueError")}
        </ErrorBanner>
      )}

      {loading ? (
        <div
          data-testid="mate-board-loading"
          className="grid gap-4 lg:grid-cols-3"
        >
          {[0, 1, 2].map((col) => (
            <Card key={col} variant="compact" className="grid gap-3">
              <Skeleton
                label={dmCopy(zh, "mate.board.loading")}
                className="h-5 w-24"
              />
              <Skeleton
                label={dmCopy(zh, "mate.board.loading")}
                className="h-24 w-full"
              />
              <Skeleton
                label={dmCopy(zh, "mate.board.loading")}
                className="h-20 w-full"
              />
            </Card>
          ))}
        </div>
      ) : !itemsError && !hasAny ? (
        <Card
          data-testid="mate-board-empty"
          className="grid gap-4 bg-canvas p-6"
        >
          <div className="flex items-start gap-3">
            <span className="flex size-ds-icon-block shrink-0 items-center justify-center rounded-ds-md border border-hairline bg-canvas-soft-2">
              <Sparkles className="size-5 text-ink" aria-hidden="true" />
            </span>
            <div className="grid gap-1">
              <Heading level={2}>{dmCopy(zh, "mate.composer.label")}</Heading>
              <Text as="p" size="sm" tone="body">
                {dmCopy(zh, "mate.board.empty")}
              </Text>
            </div>
          </div>
          {canMutate && (
            <div className="flex flex-wrap items-center gap-2">
              {modelsCount === 0 && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={onOpenModelSettings}
                  className="max-[600px]:min-h-ds-touch"
                >
                  {dmCopy(zh, "mate.board.empty.configureModel")}
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={onOpenEnvironmentSettings}
                className="max-[600px]:min-h-ds-touch"
              >
                {dmCopy(zh, "mate.board.empty.connectEnv")}
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <div
          data-testid="mate-live-board"
          className="grid min-w-0 gap-4 lg:grid-cols-3"
        >
          {/* Column 1: 需要你 */}
          <section
            data-testid="mate-col-needs-you"
            className="grid min-w-0 content-start gap-3 rounded-ds-lg border border-hairline bg-canvas-soft-2 p-3"
          >
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <Heading level={3}>
                  {dmCopy(zh, "mate.board.col.needsYou")}
                </Heading>
                <Badge
                  variant={attentionQueue.length > 0 ? "warning" : "default"}
                >
                  {attentionQueue.length}
                </Badge>
              </div>
              <Text size="caption" tone="body">
                {dmCopy(zh, "mate.board.col.needsYouSub")}
              </Text>
            </div>
            {attentionQueue.length === 0 ? (
              <Card variant="compact" className="border-dashed bg-canvas">
                <Text size="caption" tone="body">
                  {dmCopy(zh, "mate.board.empty.allClear")}
                </Text>
              </Card>
            ) : (
              attentionQueue.map((q) => {
                const isFocused = focusedCardId === (q.item_id ?? q.id);
                const deadline =
                  q.allow_default_continue && q.deadline_at
                    ? formatDeadlineText(q.deadline_at, timezone, zh)
                    : null;
                return (
                  <Card
                    key={q.id}
                    variant="compact"
                    data-testid={`mate-queue-card-${q.kind}`}
                    className={cn(
                      "grid min-w-0 gap-2.5 bg-canvas transition-colors",
                      isFocused && "border-ink",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          variant={REASON_VARIANTS[q.kind]}
                          icon={
                            q.kind === "step_failed" ||
                            q.kind === "outcome_unknown"
                              ? AlertTriangle
                              : Clock3
                          }
                        >
                          {dmCopy(zh, REASON_LABEL_KEYS[q.kind])}
                        </Badge>
                        {q.template && (
                          <Text size="caption" tone="body">
                            {dmCopy(
                              zh,
                              q.template === "code_change"
                                ? "mate.template.code_change"
                                : "mate.template.decision",
                            )}
                          </Text>
                        )}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => {
                        if (q.item_id) onOpenItem(q.item_id);
                        else if (q.policy_decision)
                          onOpenPolicyInspect(q.policy_decision);
                      }}
                      className="h-auto min-h-0 justify-start px-0 text-left font-medium text-ink hover:bg-transparent max-[600px]:min-h-ds-touch"
                    >
                      <span className="line-clamp-2 break-words">
                        {q.item_title ?? q.title}
                      </span>
                    </Button>
                    <Text as="p" size="caption" tone="body">
                      {q.summary}
                    </Text>
                    {q.consequence && (
                      <Text as="p" size="caption" tone="body">
                        {q.quiet_paused
                          ? dmCopy(zh, "mate.drawer.quietPaused")
                          : deadline
                            ? dmFormat(zh, "mate.drawer.defaultLine", {
                                clock: deadline.clockText,
                                key: q.recommended_key ?? "A",
                                remaining: deadline.remainingText,
                              })
                            : q.consequence}
                      </Text>
                    )}

                    {/* Inline actions */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {q.kind === "decide" &&
                        q.options?.slice(0, 2).map((opt, idx) => (
                          <Button
                            key={opt.key}
                            size="sm"
                            variant={
                              opt.recommended || idx === 0
                                ? "primary"
                                : "secondary"
                            }
                            disabled={quarantined || !canMutate}
                            onClick={() => onQuickPickOption(q, opt.key)}
                            className="max-[600px]:min-h-ds-touch"
                          >
                            {idx === 0
                              ? dmFormat(zh, "mate.board.pickOption", {
                                  key: opt.key,
                                  label: opt.label,
                                })
                              : dmFormat(zh, "mate.board.pickShort", {
                                  key: opt.key,
                                })}
                          </Button>
                        ))}
                      {q.kind === "approve" && q.policy_decision && (
                        <>
                          <Button
                            size="sm"
                            variant="primary"
                            data-testid={`mate-queue-approve-${q.policy_decision.operation_id}`}
                            disabled={quarantined || !canMutate}
                            onClick={() => onQueueApprove(q.policy_decision!)}
                            className="max-[600px]:min-h-ds-touch"
                          >
                            {dmCopy(zh, "mate.board.approve")}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              onOpenPolicyInspect(q.policy_decision!)
                            }
                            className="max-[600px]:min-h-ds-touch"
                          >
                            {dmCopy(zh, "mate.board.inspectDiff")}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={quarantined || !canMutate}
                            onClick={() => onQueueReject(q.policy_decision!)}
                            className="max-[600px]:min-h-ds-touch"
                          >
                            {dmCopy(zh, "mate.board.reject")}
                          </Button>
                        </>
                      )}
                      {q.kind === "outcome_unknown" && (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            if (q.item_id) onOpenItem(q.item_id);
                            else if (q.policy_decision)
                              onOpenPolicyInspect(q.policy_decision);
                          }}
                          className="max-[600px]:min-h-ds-touch"
                        >
                          {dmCopy(zh, "mate.board.reconcile")}
                        </Button>
                      )}
                      {q.kind === "step_failed" && (
                        <>
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={quarantined || !canMutate}
                            onClick={() => onQuickRecover(q, "wait_device")}
                            className="max-[600px]:min-h-ds-touch"
                          >
                            {dmCopy(zh, "mate.drawer.failWait")}
                          </Button>
                          {q.access_mode === "read_only" && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={quarantined || !canMutate}
                              onClick={() =>
                                onQuickRecover(q, "fallback_research")
                              }
                              className="max-[600px]:min-h-ds-touch"
                            >
                              {dmCopy(zh, "mate.drawer.failResearch")}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={quarantined || !canMutate}
                            onClick={() => onQuickRecover(q, "skip_step")}
                            className="max-[600px]:min-h-ds-touch"
                          >
                            {dmCopy(zh, "mate.drawer.failSkip")}
                          </Button>
                        </>
                      )}
                      {(q.kind === "stop_requested" ||
                        q.kind === "answer") &&
                        q.item_id && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => onOpenItem(q.item_id!)}
                            className="max-[600px]:min-h-ds-touch"
                          >
                            {dmCopy(zh, "mate.board.open")}
                          </Button>
                        )}
                      {q.kind === "lease_expiring" && (
                        <Button
                          size="sm"
                          variant="secondary"
                          asChild
                          className="max-[600px]:min-h-ds-touch"
                        >
                          <Link href="/admin/agents">
                            {dmCopy(zh, "mate.drawer.checkDevice")}
                          </Link>
                        </Button>
                      )}
                    </div>
                  </Card>
                );
              })
            )}
          </section>

          {/* Column 2: 进行中 */}
          <section
            data-testid="mate-col-active"
            className="grid min-w-0 content-start gap-3 rounded-ds-lg border border-hairline bg-canvas-soft-2 p-3"
          >
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <LoaderCircle
                  className="size-3.5 text-link-deep motion-safe:animate-spin"
                  aria-hidden="true"
                />
                <Heading level={3}>
                  {dmCopy(zh, "mate.board.col.active")}
                </Heading>
                <Badge>{activeItems.length}</Badge>
              </div>
            </div>
            {activeItems.length === 0 ? (
              <Card variant="compact" className="border-dashed bg-canvas">
                <Text size="caption" tone="body">
                  {dmCopy(zh, "mate.board.empty.noActive")}
                </Text>
              </Card>
            ) : (
              activeItems.map((it) => {
                const isFocused = focusedCardId === it.id;
                const activeIdx = it.steps.findIndex(
                  (s) => s.state === "running" || s.state === "queued",
                );
                const curStep = activeIdx >= 0 ? it.steps[activeIdx] : it.steps[0];
                const barWidth = stepProgressClass(it.steps);
                return (
                  <Card
                    key={it.id}
                    variant="compact"
                    data-testid={`mate-item-card-${it.id}`}
                    className={cn(
                      "grid min-w-0 gap-2.5 bg-canvas transition-colors",
                      isFocused && "border-ink",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <StatusBadge domain="mate" status={it.item_state} />
                      <Text size="caption" tone="body">
                        {dmCopy(
                          zh,
                          it.template === "code_change"
                            ? "mate.template.code_change"
                            : "mate.template.decision",
                        )}
                      </Text>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => onOpenItem(it.id)}
                      className="h-auto min-h-0 justify-start px-0 text-left font-medium text-ink hover:bg-transparent max-[600px]:min-h-ds-touch"
                    >
                      <span className="line-clamp-2 break-words">{it.title}</span>
                    </Button>
                    {curStep && (
                      <Text as="p" size="caption" tone="body">
                        {curStep.wait_for_device
                          ? dmCopy(zh, "mate.board.stepQueued")
                          : dmFormat(zh, "mate.board.stepProgress", {
                              current: Math.max(1, activeIdx + 1),
                              total: Math.max(1, it.steps.length),
                              title: curStep.title,
                            })}
                      </Text>
                    )}
                    <div className="h-1.5 w-full overflow-hidden rounded-ds-full bg-canvas-soft-2">
                      <div
                        className={cn(
                          "h-full rounded-ds-full bg-link-deep transition-[width]",
                          barWidth,
                        )}
                      />
                    </div>
                  </Card>
                );
              })
            )}
          </section>

          {/* Column 3: 已交付 */}
          <section
            data-testid="mate-col-delivered"
            className="grid min-w-0 content-start gap-3 rounded-ds-lg border border-hairline bg-canvas-soft-2 p-3"
          >
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <Heading level={3}>
                  {dmCopy(zh, "mate.board.col.delivered")}
                </Heading>
                <Badge variant={deliveredItems.length > 0 ? "success" : "default"}>
                  {deliveredItems.length}
                </Badge>
              </div>
              <Text size="caption" tone="body">
                {dmCopy(zh, "mate.board.col.deliveredSub")}
              </Text>
            </div>
            {deliveredItems.length === 0 ? (
              <Card variant="compact" className="border-dashed bg-canvas">
                <Text size="caption" tone="body">
                  {dmCopy(zh, "mate.board.empty.noDelivered")}
                </Text>
              </Card>
            ) : (
              deliveredItems.map((it) => {
                const isFocused = focusedCardId === it.id;
                return (
                  <Card
                    key={it.id}
                    variant="compact"
                    data-testid={`mate-item-card-${it.id}`}
                    className={cn(
                      "grid min-w-0 gap-2.5 bg-canvas transition-colors",
                      isFocused && "border-ink",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <StatusBadge domain="mate" status="delivered" />
                      {it.delivery.defaulted_without_confirmation && (
                        <Badge variant="warning">
                          {dmFormat(zh, "mate.deliver.defaultBanner", {
                            choice: it.delivery.defaulted_choice ?? "A",
                          })}
                        </Badge>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => onOpenItem(it.id)}
                      className="h-auto min-h-0 justify-start px-0 text-left font-medium text-ink hover:bg-transparent max-[600px]:min-h-ds-touch"
                    >
                      <span className="line-clamp-2 break-words">{it.title}</span>
                    </Button>
                    {(it.delivery.conclusion ?? it.delivery.summary) && (
                      <Text
                        as="p"
                        size="caption"
                        tone="body"
                        className="line-clamp-2"
                      >
                        {it.delivery.conclusion ?? it.delivery.summary}
                      </Text>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={quarantined || !canMutate}
                        onClick={() => onAdoptItem(it.id)}
                        className="max-[600px]:min-h-ds-touch"
                      >
                        <Check className="size-3.5" aria-hidden="true" />
                        {dmCopy(zh, "mate.board.adopt")}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onOpenItem(it.id)}
                        className="max-[600px]:min-h-ds-touch"
                      >
                        {dmCopy(zh, "mate.board.open")}
                      </Button>
                    </div>
                  </Card>
                );
              })
            )}
            <div className="flex items-center justify-end px-1 pt-1">
              <Button variant="ghost" size="sm" asChild>
                <Link href="/workspace/work" data-testid="mate-ended-link">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  {dmFormat(zh, "mate.board.endedLink", { count: endedCount })}
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export function MateHomeFrame({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main
      data-testid="mate-home-page"
      className="mx-auto grid w-full max-w-6xl min-w-0 gap-5 p-4 sm:p-6 lg:p-8"
    >
      {children}
    </main>
  );
}

export function MateHomeHeader({
  greeting,
  summary,
  actions,
}: {
  greeting: React.ReactNode;
  summary: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <section
      data-testid="assistant-greeting"
      className="flex flex-wrap items-end justify-between gap-3"
    >
      <div className="grid min-w-0 gap-1">
        {greeting}
        <Text as="p" size="sm" tone="body">
          {summary}
        </Text>
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </section>
  );
}

export function MateWorkItemsSection({
  zh,
  items,
  loading,
  error,
  onRetry,
  onOpenItem,
}: {
  zh: boolean;
  items: DelegationItem[];
  loading: boolean;
  error: string;
  onRetry: () => void;
  onOpenItem: (item: DelegationItem) => void;
}) {
  const [filter, setFilter] = React.useState<"all" | MateItemState>("all");
  const [search, setSearch] = React.useState("");

  const visible = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (filter === "running") {
        if (it.item_state !== "running" && it.item_state !== "preparing") {
          return false;
        }
      } else if (filter !== "all" && it.item_state !== filter) {
        return false;
      }
      if (q && !it.title.toLowerCase().includes(q) && !it.goal.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [filter, items, search]);

  return (
    <Card
      as="section"
      data-testid="mate-work-items-section"
      className="grid min-w-0 grid-cols-1 gap-4"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <Heading level={2}>{dmCopy(zh, "mate.work.itemsTitle")}</Heading>
        <SegmentedControl
          label={dmCopy(zh, "mate.work.itemsTitle")}
          value={filter}
          onChange={(v) => setFilter(v as "all" | MateItemState)}
          items={[
            {
              value: "all",
              label: dmCopy(zh, "mate.work.filterAll"),
              count: items.length,
            },
            {
              value: "needs_you",
              label: dmCopy(zh, "mate.board.col.needsYou"),
              count: items.filter((i) => i.item_state === "needs_you").length,
            },
            {
              value: "running",
              label: dmCopy(zh, "mate.board.col.active"),
              count: items.filter(
                (i) => i.item_state === "running" || i.item_state === "preparing",
              ).length,
            },
            {
              value: "delivered",
              label: dmCopy(zh, "mate.board.col.delivered"),
              count: items.filter((i) => i.item_state === "delivered").length,
            },
            {
              value: "ended",
              label: dmCopy(zh, "workspace-work.ended.c0e3f9"),
              count: items.filter((i) => i.item_state === "ended").length,
            },
          ]}
        />
      </div>
      <InputGroup prefix={<Search className="size-4" aria-hidden="true" />}>
        <Input
          aria-label={dmCopy(zh, "common.search")}
          placeholder={dmCopy(zh, "common.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </InputGroup>
      {loading && <Skeleton label={dmCopy(zh, "mate.board.loading")} />}
      {error && (
        <ErrorBanner onRetry={onRetry} retryLabel={dmCopy(zh, "common.retry")}>
          {error}
        </ErrorBanner>
      )}
      {!loading && !error && visible.length === 0 && (
        <Text as="p" size="sm" tone="body">
          {dmCopy(zh, "mate.work.itemsEmpty")}
        </Text>
      )}
      {!loading && visible.length > 0 && (
        <ul className="grid gap-2">
          {visible.map((it) => (
            <li key={it.id}>
              <Card
                variant="compact"
                className="flex flex-wrap items-center justify-between gap-3 bg-canvas"
              >
                <div className="grid min-w-0 flex-1 gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Heading level={3} className="min-w-0 truncate">
                      {it.title}
                    </Heading>
                    <StatusBadge domain="mate" status={it.item_state} />
                  </div>
                  <Text size="caption" tone="body" className="truncate">
                    {it.goal}
                  </Text>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onOpenItem(it)}
                  className="max-[600px]:min-h-ds-touch"
                >
                  {dmCopy(zh, "mate.board.open")}
                </Button>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
