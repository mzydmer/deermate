"use client";

import { Plus, Trash2 } from "lucide-react";
import * as React from "react";

import { dmCopy, dmFormat } from "../i18n/copy";
import type {
  BriefStepPatchInput,
  DelegationItem,
  MateStepAccessMode,
} from "../mate/model";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Disclosure,
  DisclosureTrigger,
  ErrorBanner,
  Heading,
  Input,
  Kbd,
  Text,
  Textarea,
} from "../ui";

function accessBadgeVariant(mode: MateStepAccessMode) {
  if (mode === "outbound") return "warning" as const;
  if (mode === "write_worktree") return "info" as const;
  return "default" as const;
}

function accessLabelKey(mode: MateStepAccessMode) {
  if (mode === "outbound") return "mate.split.access.outbound" as const;
  if (mode === "write_worktree") return "mate.split.access.write_worktree" as const;
  return "mate.split.access.read_only" as const;
}

export function MateSplitDelegation({
  zh,
  item,
  open,
  busy,
  error,
  onOpenChange,
  onSaveBrief,
  onConfirm,
  onAbandon,
}: {
  zh: boolean;
  item: DelegationItem | null;
  open: boolean;
  busy: boolean;
  error: string;
  onOpenChange: (open: boolean) => void;
  onSaveBrief: (patch: {
    goal?: string;
    deliverable_desc?: string;
    permission_summary?: string;
    when_to_ask?: string;
    assumptions?: string[];
    explicit_executor?: string;
    apply_defaults?: boolean;
    answers?: Record<string, string>;
    steps?: BriefStepPatchInput[];
  }) => void;
  onConfirm: () => void;
  onAbandon: () => void;
}) {
  const [goal, setGoal] = React.useState("");
  const [deliverable, setDeliverable] = React.useState("");
  const [note, setNote] = React.useState("");
  const [steps, setSteps] = React.useState<BriefStepPatchInput[]>([]);
  const [explicitExecutor, setExplicitExecutor] = React.useState("");

  React.useEffect(() => {
    if (!item) return;
    setGoal(item.goal);
    setDeliverable(item.brief.deliverable_desc);
    setExplicitExecutor(item.brief.explicit_executor ?? "");
    setSteps(
      item.steps.map((s) => ({
        id: s.id,
        title: s.title,
        kind: s.kind,
        access_mode: s.access_mode,
        estimated_calls: s.estimated_calls,
        adapter_id: s.adapter_id,
        device_id: s.device_id,
        device_name: s.device_name,
        project_id: s.project_id,
        grant_id: s.grant_id,
        wait_for_device: s.wait_for_device,
      })),
    );
  }, [item]);

  if (!item) return null;

  function commitSteps(next: BriefStepPatchInput[]) {
    setSteps(next);
    onSaveBrief({ steps: next });
  }

  function handleSendNote() {
    const trimmed = note.trim();
    if (!trimmed) return;
    const nextGoal = `${goal}\n${trimmed}`.trim();
    setGoal(nextGoal);
    setNote("");
    onSaveBrief({
      goal: nextGoal,
      assumptions: [...(item?.brief.assumptions ?? []), trimmed],
    });
  }

  const admissionError = item.brief.admission_error ?? error;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="mate-split-delegation"
        className="max-h-[92dvh] max-w-5xl overflow-y-auto p-0"
      >
        <div className="grid min-w-0 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.15fr)]">
          {/* Left: Conversation / supplemental context */}
          <div className="flex min-w-0 flex-col justify-between gap-4 border-b border-hairline bg-canvas-soft p-5 lg:border-r lg:border-b-0">
            <div className="grid gap-4">
              <DialogHeader className="p-0 text-left">
                <div className="flex items-center gap-2">
                  <DialogTitle>{dmCopy(zh, "mate.split.title")}</DialogTitle>
                  <Text size="caption" tone="body">
                    · {dmCopy(zh, "mate.split.subtitle")}
                  </Text>
                </div>
                <DialogDescription className="sr-only">
                  {dmCopy(zh, "mate.split.briefEditHint")}
                </DialogDescription>
              </DialogHeader>

              <div className="rounded-ds-lg bg-canvas-soft-2 p-3.5 text-body-sm text-ink">
                <p className="whitespace-pre-wrap break-words">{item.goal}</p>
              </div>
              <div className="rounded-ds-lg border border-hairline bg-canvas p-3.5 text-body-sm text-body">
                <p>{dmCopy(zh, "mate.split.mateIntro")}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <Input
                data-testid="mate-split-note-input"
                aria-label={dmCopy(zh, "mate.split.notePlaceholder")}
                placeholder={dmCopy(zh, "mate.split.notePlaceholder")}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleSendNote();
                  }
                }}
              />
              <Button
                variant="secondary"
                size="sm"
                type="button"
                disabled={busy || !note.trim()}
                onClick={handleSendNote}
                className="shrink-0 max-[600px]:min-h-ds-touch"
              >
                {dmCopy(zh, "mate.split.noteSend")}
              </Button>
            </div>
          </div>

          {/* Right: Editable Brief ("Mate 打算这样做") */}
          <div className="grid min-w-0 content-start gap-4 bg-canvas p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="default">
                  {dmCopy(zh, "mate.split.briefHeader")}
                </Badge>
                <Badge variant="info">
                  {dmCopy(
                    zh,
                    item.template === "code_change"
                      ? "mate.template.code_change"
                      : "mate.template.decision",
                  )}
                </Badge>
              </div>
              <Text size="caption" tone="body">
                {dmCopy(zh, "mate.split.briefEditHint")}
              </Text>
            </div>

            <Card variant="compact" className="grid gap-4 bg-canvas">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Heading level={3}>{dmCopy(zh, "mate.split.cardTitle")}</Heading>
                <Badge variant="success">
                  {dmCopy(zh, "mate.split.readyBadge")}
                </Badge>
              </div>

              {admissionError && (
                <ErrorBanner data-testid="mate-split-admission-error">
                  {dmCopy(zh, "mate.split.admissionFailed")}
                  {admissionError}
                </ErrorBanner>
              )}

              {/* Follow-up questions (max 3, all with defaults) */}
              {item.brief.questions.length > 0 && (
                <div
                  data-testid="mate-split-questions"
                  className="grid gap-3 rounded-ds-md border border-hairline bg-canvas-soft p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Text size="caption" tone="ink" className="font-medium">
                      {dmFormat(zh, "mate.split.questionsTitle", {
                        count: item.brief.questions.length,
                      })}
                    </Text>
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      disabled={busy}
                      onClick={() => onSaveBrief({ apply_defaults: true })}
                      className="max-[600px]:min-h-ds-touch"
                    >
                      {dmCopy(zh, "mate.split.applyDefaults")}
                    </Button>
                  </div>
                  {item.brief.questions.map((q, qi) => {
                    const selected = q.answer_key ?? q.default_key;
                    return (
                      <div key={q.id} className="grid gap-1.5">
                        <Text size="caption" tone="body">
                          {qi + 1}. {q.prompt}
                        </Text>
                        <div className="flex flex-wrap gap-1.5">
                          {q.options.map((opt) => {
                            const isSelected = selected === opt.key;
                            const isDefault = opt.key === q.default_key;
                            return (
                              <Button
                                key={opt.key}
                                size="sm"
                                type="button"
                                variant={isSelected ? "primary" : "secondary"}
                                aria-pressed={isSelected}
                                disabled={busy}
                                onClick={() =>
                                  onSaveBrief({ answers: { [q.id]: opt.key } })
                                }
                                className="max-[600px]:min-h-ds-touch"
                              >
                                {opt.label}
                                {isDefault &&
                                  ` (${dmCopy(zh, "mate.split.defaultTag")})`}
                              </Button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Editable Brief fields */}
              <div className="grid gap-3">
                <div className="grid gap-1 sm:grid-cols-[72px_minmax(0,1fr)] sm:items-center sm:gap-3">
                  <Text size="caption" tone="body">
                    {dmCopy(zh, "mate.split.field.goal")}
                  </Text>
                  <Textarea
                    data-testid="mate-brief-goal"
                    rows={2}
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    onBlur={() => {
                      if (goal.trim() && goal !== item.goal) {
                        onSaveBrief({ goal: goal.trim() });
                      }
                    }}
                  />
                </div>
                <div className="grid gap-1 sm:grid-cols-[72px_minmax(0,1fr)] sm:items-center sm:gap-3">
                  <Text size="caption" tone="body">
                    {dmCopy(zh, "mate.split.field.deliverable")}
                  </Text>
                  <Input
                    data-testid="mate-brief-deliverable"
                    value={deliverable}
                    onChange={(e) => setDeliverable(e.target.value)}
                    onBlur={() => {
                      if (deliverable !== item.brief.deliverable_desc) {
                        onSaveBrief({ deliverable_desc: deliverable.trim() });
                      }
                    }}
                  />
                </div>

                {/* Editable sequential steps */}
                <div className="grid gap-2 sm:grid-cols-[72px_minmax(0,1fr)] sm:items-start sm:gap-3">
                  <Text size="caption" tone="body" className="pt-2">
                    {dmCopy(zh, "mate.split.field.steps")}
                  </Text>
                  <div className="grid gap-2">
                    {steps.map((st, idx) => (
                      <div
                        key={st.id ?? idx}
                        className="flex flex-wrap items-center gap-2 rounded-ds-md border border-hairline bg-canvas-soft p-2"
                      >
                        <Text
                          size="caption"
                          tone="body"
                          className="w-5 shrink-0 text-center tabular-nums"
                        >
                          {idx + 1}
                        </Text>
                        <Input
                          aria-label={`${dmCopy(zh, "mate.split.field.steps")} ${idx + 1}`}
                          data-testid={`mate-brief-step-title-${idx}`}
                          value={st.title}
                          onChange={(e) => {
                            const next = [...steps];
                            next[idx] = { ...st, title: e.target.value };
                            setSteps(next);
                          }}
                          onBlur={() => {
                            if (st.title.trim()) commitSteps(steps);
                          }}
                          className="min-w-36 flex-1"
                        />
                        <Badge variant={accessBadgeVariant(st.access_mode)}>
                          {dmCopy(zh, accessLabelKey(st.access_mode))}
                        </Badge>
                        {steps.length > 1 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            type="button"
                            aria-label={dmCopy(zh, "mate.split.removeStep")}
                            data-testid={`mate-brief-step-remove-${idx}`}
                            onClick={() =>
                              commitSteps(steps.filter((_, i) => i !== idx))
                            }
                            className="max-[600px]:min-h-ds-touch max-[600px]:min-w-ds-touch"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    ))}
                    {steps.length < 8 && (
                      <div>
                        <Button
                          variant="ghost"
                          size="sm"
                          type="button"
                          data-testid="mate-brief-add-step"
                          onClick={() =>
                            commitSteps([
                              ...steps,
                              {
                                title: dmCopy(zh, "mate.split.newStepDefault"),
                                kind: "research",
                                access_mode: "read_only",
                                estimated_calls: 1,
                              },
                            ])
                          }
                          className="max-[600px]:min-h-ds-touch"
                        >
                          <Plus className="size-3.5" aria-hidden="true" />
                          {dmCopy(zh, "mate.split.addStep")}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid gap-1 sm:grid-cols-[72px_minmax(0,1fr)] sm:gap-3">
                  <Text size="caption" tone="body">
                    {dmCopy(zh, "mate.split.field.permissions")}
                  </Text>
                  <Text size="caption" tone="ink">
                    {item.brief.permission_summary}
                  </Text>
                </div>
                <div className="grid gap-1 sm:grid-cols-[72px_minmax(0,1fr)] sm:gap-3">
                  <Text size="caption" tone="body">
                    {dmCopy(zh, "mate.split.field.estimate")}
                  </Text>
                  <Text size="caption" tone="ink" className="tabular-nums">
                    {dmFormat(zh, "mate.split.estimateText", {
                      minutes: item.brief.estimated_minutes,
                      calls: item.brief.estimated_calls,
                    })}
                  </Text>
                </div>
                <div className="grid gap-1 sm:grid-cols-[72px_minmax(0,1fr)] sm:gap-3">
                  <Text size="caption" tone="body">
                    {dmCopy(zh, "mate.split.field.whenToAsk")}
                  </Text>
                  <Text size="caption" tone="ink">
                    {item.brief.when_to_ask}
                  </Text>
                </div>
                {item.brief.assumptions.length > 0 && (
                  <div className="grid gap-1 sm:grid-cols-[72px_minmax(0,1fr)] sm:gap-3">
                    <Text size="caption" tone="body">
                      {dmCopy(zh, "mate.split.field.assumptions")}
                    </Text>
                    <Text size="caption" tone="body">
                      {item.brief.assumptions.join(" · ")}
                    </Text>
                  </div>
                )}
              </div>

              {/* FR-DL-11: Executors & devices collapsed by default */}
              <Disclosure data-testid="mate-split-more-executors">
                <DisclosureTrigger>
                  {dmCopy(zh, "mate.split.moreExecutors")}
                </DisclosureTrigger>
                <div className="grid gap-2.5 pt-2">
                  <Input
                    aria-label={dmCopy(zh, "mate.split.moreExecutors")}
                    placeholder={dmCopy(zh, "mate.split.executorDefault")}
                    value={explicitExecutor}
                    onChange={(e) => setExplicitExecutor(e.target.value)}
                    onBlur={() =>
                      onSaveBrief({ explicit_executor: explicitExecutor.trim() })
                    }
                  />
                  {steps.map((st, idx) => (
                    <div
                      key={st.id ?? idx}
                      className="flex flex-wrap items-center justify-between gap-2 text-caption text-body"
                    >
                      <span>
                        {idx + 1}. {st.title} ·{" "}
                        {st.adapter_id ?? dmCopy(zh, "mate.split.executorDefault")}
                        {st.device_name ? ` (${st.device_name})` : ""}
                      </span>
                      <label className="inline-flex items-center gap-1.5">
                        <Checkbox
                          checked={Boolean(st.wait_for_device)}
                          onChange={(e) => {
                            const next = [...steps];
                            next[idx] = {
                              ...st,
                              wait_for_device: e.target.checked,
                            };
                            commitSteps(next);
                          }}
                        />
                        <span>{dmCopy(zh, "mate.split.waitForDevice")}</span>
                      </label>
                    </div>
                  ))}
                </div>
              </Disclosure>

              {/* Footer actions */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    type="button"
                    data-testid="mate-split-confirm"
                    loading={busy}
                    disabled={busy || item.quarantined}
                    onClick={onConfirm}
                    className="max-[600px]:min-h-ds-touch"
                  >
                    {dmCopy(zh, "mate.split.confirm")}
                    <Kbd className="ml-1.5 max-[600px]:hidden">⌘↵</Kbd>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    type="button"
                    data-testid="mate-split-abandon"
                    disabled={busy}
                    onClick={onAbandon}
                    className="max-[600px]:min-h-ds-touch"
                  >
                    {dmCopy(zh, "mate.split.abandon")}
                  </Button>
                </div>
                <Text size="caption" tone="body">
                  {dmCopy(zh, "mate.split.confirmCaption")}
                </Text>
              </div>
            </Card>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
