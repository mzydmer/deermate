"use client";

import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  type LucideIcon,
  MessageSquare,
  Moon,
  PauseCircle,
  Plus,
  Sparkles,
} from "lucide-react";
import * as React from "react";

import { dmCopy, dmFormat, type CopyKey } from "../i18n/copy";
import {
  buildCronFromPreset,
  computeQuickFireAt,
  detectPresetFromCron,
  validateTriggerForm,
  type AutonomyLevel,
  type CreateTriggerPayload,
  type MisfirePolicy,
  type NotificationPrefs,
  type PatchTriggerPayload,
  type RecurringPreset,
  type TriggerKind,
  type TriggerRecord,
  type TriggerRunRecord,
  type TriggerScheduleType,
} from "../triggers/model";
import {
  deriveTitle,
  describeRepeat,
  formatRelativeFire,
  formatTimezoneLabel,
  fromZonedInputValue,
  previewNextFires,
  toZonedInputValue,
} from "../triggers/schedule";
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Disclosure,
  DisclosureTrigger,
  Field,
  Heading,
  Input,
  SegmentedControl,
  Select,
  Switch,
  Text,
  Textarea,
} from "../ui";

type BadgeVariant = "info" | "default" | "success" | "warning" | "danger";

export const STATE_META: Record<
  TriggerRecord["state"],
  { labelKey: CopyKey; variant: BadgeVariant; icon: LucideIcon }
> = {
  active: { labelKey: "triggers.state.active", variant: "info", icon: Clock },
  paused: {
    labelKey: "triggers.state.paused",
    variant: "default",
    icon: PauseCircle,
  },
  completed: {
    labelKey: "triggers.state.completed",
    variant: "default",
    icon: CheckCircle2,
  },
  expired: {
    labelKey: "triggers.state.expired",
    variant: "default",
    icon: Clock,
  },
  error: {
    labelKey: "triggers.state.error",
    variant: "danger",
    icon: AlertTriangle,
  },
};

export const RUN_STATE_META: Record<
  TriggerRunRecord["state"],
  { labelKey: CopyKey; variant: BadgeVariant }
> = {
  succeeded: { labelKey: "triggers.run.succeeded", variant: "success" },
  running: { labelKey: "triggers.run.running", variant: "info" },
  admitted: { labelKey: "triggers.run.admitted", variant: "info" },
  uncertain: { labelKey: "triggers.run.uncertain", variant: "warning" },
  failed: { labelKey: "triggers.run.failed", variant: "danger" },
  skipped_misfire: { labelKey: "triggers.run.skipped_misfire", variant: "default" },
  skipped_running: { labelKey: "triggers.run.skipped_running", variant: "default" },
  skipped_quiet: { labelKey: "triggers.run.skipped_quiet", variant: "default" },
  skipped_budget: { labelKey: "triggers.run.skipped_budget", variant: "warning" },
};

export function kindMeta(kind: TriggerKind): { icon: LucideIcon; labelKey: CopyKey } {
  if (kind === "reminder_only") return { icon: Bell, labelKey: "triggers.kind.reminder" };
  if (kind === "resume_thread")
    return { icon: MessageSquare, labelKey: "triggers.kind.resume" };
  return { icon: Sparkles, labelKey: "triggers.kind.model" };
}

export function TriggerQuarantineBanner({ zh }: { zh: boolean }) {
  return (
    <div
      role="status"
      data-testid="triggers-quarantine-banner"
      className="flex items-start gap-2.5 rounded-ds-md border border-hairline bg-warning-soft px-3.5 py-3 text-body-sm text-warning-deep"
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>{dmCopy(zh, "triggers.quarantine.banner")}</span>
    </div>
  );
}

export type TriggerTemplateDraft = {
  title?: string;
  prompt: string;
  kind: TriggerKind;
  schedule_type: TriggerScheduleType;
  preset?: RecurringPreset;
  hhmm?: string;
  quickFire?: "30m" | "2h" | "tomorrow9";
  fire_at?: number;
  cron_expr?: string;
};

export function TriggerEmptyState({
  zh,
  quarantined,
  onPrefillTemplate,
}: {
  zh: boolean;
  quarantined: boolean;
  onPrefillTemplate: (draft: TriggerTemplateDraft) => void;
}) {
  const templates: {
    id: string;
    titleKey: CopyKey;
    descKey: CopyKey;
    draft: TriggerTemplateDraft;
  }[] = [
    {
      id: "morning",
      titleKey: "triggers.empty.tpl1.title",
      descKey: "triggers.empty.tpl1.desc",
      draft: {
        title: dmCopy(zh, "triggers.empty.tpl1.title"),
        prompt: dmCopy(zh, "triggers.empty.tpl1.prompt"),
        kind: "new_chat_check",
        schedule_type: "cron",
        preset: "weekdays",
        hhmm: "09:00",
      },
    },
    {
      id: "weekly",
      titleKey: "triggers.empty.tpl2.title",
      descKey: "triggers.empty.tpl2.desc",
      draft: {
        title: dmCopy(zh, "triggers.empty.tpl2.title"),
        prompt: dmCopy(zh, "triggers.empty.tpl2.prompt"),
        kind: "new_chat_check",
        schedule_type: "cron",
        preset: "weekly_fri",
        hhmm: "17:00",
      },
    },
    {
      id: "ping",
      titleKey: "triggers.empty.tpl3.title",
      descKey: "triggers.empty.tpl3.desc",
      draft: {
        title: dmCopy(zh, "triggers.empty.tpl3.title"),
        prompt: dmCopy(zh, "triggers.empty.tpl3.prompt"),
        kind: "reminder_only",
        schedule_type: "one_off",
        quickFire: "2h",
      },
    },
  ];

  return (
    <Card data-testid="triggers-empty-state" className="grid gap-4 p-5 sm:p-6">
      <div className="space-y-1">
        <Heading level={2}>{dmCopy(zh, "triggers.empty.title")}</Heading>
        <Text as="p" size="sm" tone="body">
          {dmCopy(zh, "triggers.empty.desc")}
        </Text>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {templates.map((tpl) => {
          const meta = kindMeta(tpl.draft.kind);
          return (
            <Button
              key={tpl.id}
              variant="secondary"
              disabled={quarantined}
              data-testid={`trigger-template-${tpl.id}`}
              onClick={() => onPrefillTemplate(tpl.draft)}
              className="h-auto flex-col items-start gap-1.5 whitespace-normal rounded-ds-lg p-4 text-left"
            >
              <span className="inline-flex items-center gap-1.5 text-caption font-normal text-body">
                <meta.icon className="size-3.5" aria-hidden="true" />
                {dmCopy(zh, meta.labelKey)}
              </span>
              <span className="text-body-sm font-medium text-ink">
                {dmCopy(zh, tpl.titleKey)}
              </span>
              <span className="text-caption font-normal text-body">
                {dmCopy(zh, tpl.descKey)}
              </span>
            </Button>
          );
        })}
      </div>
    </Card>
  );
}

type RepeatChoice = "once" | RecurringPreset;

function repeatFromCron(cron: string): { repeat: RepeatChoice; hhmm: string } {
  const d = detectPresetFromCron(cron);
  return { repeat: d.preset, hhmm: d.hhmm };
}

/** "下次提醒：明天 09:00，之后每个工作日" — shared by composer and dialog. */
export function previewSentence(
  zh: boolean,
  spec: { schedule_type: TriggerScheduleType; fire_at?: number; cron_expr?: string },
  tz: string,
  fallback?: number[],
): { text: string; past: boolean } | null {
  const fires = previewNextFires(spec, tz);
  const next = fires[0] ?? fallback?.[0];
  if (!next) {
    if (spec.schedule_type === "one_off")
      return { text: dmCopy(zh, "triggers.preview.past"), past: true };
    return null;
  }
  let text = dmFormat(zh, "triggers.preview.next", {
    when: formatRelativeFire(next, tz, zh),
  });
  if (spec.schedule_type === "cron" && spec.cron_expr) {
    text += dmFormat(zh, "triggers.preview.then", {
      repeat: describeRepeat(spec.cron_expr, zh),
    });
  }
  return { text, past: false };
}

export function TriggerFormDialog({
  zh,
  open,
  onOpenChange,
  timezone,
  modelLimit = 20,
  editing,
  initialDraft,
  busy,
  error,
  onSubmitCreate,
  onSubmitPatch,
}: {
  zh: boolean;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  timezone: string;
  modelLimit?: number;
  editing: TriggerRecord | null;
  initialDraft: TriggerTemplateDraft | null;
  busy: boolean;
  error: string;
  onSubmitCreate: (payload: CreateTriggerPayload) => void;
  onSubmitPatch: (id: string, payload: PatchTriggerPayload) => void;
}) {
  const tz = timezone || "UTC";
  const [title, setTitle] = React.useState("");
  const [prompt, setPrompt] = React.useState("");
  const [kind, setKind] = React.useState<TriggerKind>("new_chat_check");
  const [repeat, setRepeat] = React.useState<RepeatChoice>("once");
  const [fireLocal, setFireLocal] = React.useState("");
  const [hhmm, setHhmm] = React.useState("09:00");
  const [customCron, setCustomCron] = React.useState("0 9 * * 1-5");
  const [misfire, setMisfire] = React.useState<MisfirePolicy>("skip");
  const [autonomy, setAutonomy] = React.useState<AutonomyLevel>("L1");
  const [localErr, setLocalErr] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setLocalErr("");
    const tomorrow9 = toZonedInputValue(computeQuickFireAt("tomorrow9"), tz);
    if (editing) {
      setTitle(editing.title);
      setPrompt(editing.prompt);
      setKind(editing.kind);
      if (editing.schedule_type === "one_off") {
        setRepeat("once");
        setFireLocal(editing.fire_at ? toZonedInputValue(editing.fire_at, tz) : tomorrow9);
      } else {
        const r = repeatFromCron(editing.cron_expr);
        setRepeat(r.repeat);
        setHhmm(r.hhmm);
        setFireLocal(tomorrow9);
      }
      setCustomCron(editing.cron_expr || "0 9 * * 1-5");
      setMisfire(editing.misfire_policy);
      setAutonomy(editing.autonomy_level);
      return;
    }
    const d = initialDraft;
    setTitle(d?.title ?? "");
    setPrompt(d?.prompt ?? "");
    setKind(d?.kind ?? "new_chat_check");
    setMisfire("skip");
    setAutonomy("L1");
    if (d?.schedule_type === "cron") {
      const cron =
        d.cron_expr ?? buildCronFromPreset(d.preset ?? "weekdays", d.hhmm ?? "09:00", "");
      const r = repeatFromCron(cron);
      setRepeat(r.repeat);
      setHhmm(r.repeat === "custom" ? d.hhmm ?? "09:00" : r.hhmm);
      setCustomCron(cron);
      setFireLocal(tomorrow9);
      return;
    }
    setRepeat("once");
    setHhmm("09:00");
    setCustomCron("0 9 * * 1-5");
    setFireLocal(
      d?.fire_at
        ? toZonedInputValue(d.fire_at, tz)
        : d?.quickFire
          ? toZonedInputValue(computeQuickFireAt(d.quickFire), tz)
          : tomorrow9,
    );
  }, [open, editing, initialDraft, tz]);

  const scheduleType: TriggerScheduleType = repeat === "once" ? "one_off" : "cron";
  const cronExpr =
    scheduleType === "cron"
      ? buildCronFromPreset(repeat as RecurringPreset, hhmm, customCron)
      : undefined;
  const fireAt = scheduleType === "one_off" ? fromZonedInputValue(fireLocal, tz) : undefined;
  const preview = previewSentence(
    zh,
    { schedule_type: scheduleType, fire_at: fireAt, cron_expr: cronExpr },
    tz,
    editing && editing.cron_expr === cronExpr ? editing.upcoming_preview : undefined,
  );
  const reminderOnly = kind === "reminder_only";
  const derived = deriveTitle(prompt);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const finalTitle = title.trim() || derived;
    const msg = validateTriggerForm(
      {
        title: finalTitle,
        schedule_type: scheduleType,
        fire_at: fireAt ?? 0,
        cron_expr: cronExpr,
      },
      zh,
    );
    if (msg) {
      setLocalErr(msg);
      return;
    }
    setLocalErr("");
    const base = {
      title: finalTitle,
      prompt: prompt.trim() || finalTitle,
      kind,
      timezone: tz,
      misfire_policy: misfire,
      autonomy_level: autonomy,
    };
    if (editing) {
      onSubmitPatch(editing.id, {
        ...base,
        fire_at: scheduleType === "one_off" ? fireAt : undefined,
        cron_expr: scheduleType === "cron" ? cronExpr : undefined,
        expected_revision: editing.revision,
      });
      return;
    }
    onSubmitCreate({
      ...base,
      schedule_type: scheduleType,
      fire_at: scheduleType === "one_off" ? fireAt : undefined,
      cron_expr: scheduleType === "cron" ? cronExpr : undefined,
    });
  };

  const repeatOptions: { value: RepeatChoice; key: CopyKey }[] = [
    { value: "once", key: "triggers.form.repeatOnce" },
    { value: "daily", key: "triggers.form.presetDaily" },
    { value: "weekdays", key: "triggers.form.presetWeekdays" },
    { value: "weekly_fri", key: "triggers.form.presetWeekly" },
    { value: "custom", key: "triggers.form.presetCustom" },
  ];
  // Editing cannot switch between one-time and recurring (server contract).
  const allowedRepeat = editing
    ? repeatOptions.filter((o) =>
        editing.schedule_type === "one_off" ? o.value === "once" : o.value !== "once",
      )
    : repeatOptions;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {dmCopy(zh, editing ? "triggers.form.editTitle" : "triggers.form.createTitle")}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {dmCopy(zh, "triggers.page.subtitle")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSave} className="grid gap-4">
          <Field
            label={dmCopy(
              zh,
              reminderOnly ? "triggers.form.promptLabelReminder" : "triggers.form.promptLabel",
            )}
          >
            <Textarea
              data-testid="trigger-form-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder={dmCopy(
                zh,
                reminderOnly
                  ? "triggers.form.promptPlaceholderReminder"
                  : "triggers.form.promptPlaceholder",
              )}
              rows={3}
              maxLength={2000}
            />
          </Field>

          <div className="grid gap-1.5">
            <Text size="sm" tone="ink" className="font-medium">
              {dmCopy(zh, "triggers.form.modeLabel")}
            </Text>
            <SegmentedControl
              label={dmCopy(zh, "triggers.form.modeLabel")}
              value={reminderOnly ? "reminder_only" : "new_chat_check"}
              onChange={(v) => setKind(v as TriggerKind)}
              items={[
                { value: "new_chat_check", label: dmCopy(zh, "triggers.form.modeModel") },
                { value: "reminder_only", label: dmCopy(zh, "triggers.form.modeReminder") },
              ]}
            />
            <Text size="caption" tone="body">
              {reminderOnly
                ? dmCopy(zh, "triggers.form.modeReminderHint")
                : dmFormat(zh, "triggers.form.modeModelHint", { limit: modelLimit })}
            </Text>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={dmCopy(zh, "triggers.form.repeatLabel")}>
              <Select
                value={repeat}
                disabled={allowedRepeat.length === 1}
                onChange={(e) => setRepeat(e.target.value as RepeatChoice)}
              >
                {allowedRepeat.map((o) => (
                  <option key={o.value} value={o.value}>
                    {dmCopy(zh, o.key)}
                  </option>
                ))}
              </Select>
            </Field>
            {repeat === "once" ? (
              <Field label={dmFormat(zh, "triggers.form.timeLabel", { tz })}>
                <Input
                  type="datetime-local"
                  value={fireLocal}
                  onChange={(e) => setFireLocal(e.target.value)}
                  required
                />
              </Field>
            ) : repeat === "custom" ? (
              <Field label={dmCopy(zh, "triggers.form.cronLabel")}>
                <Input
                  value={customCron}
                  onChange={(e) => setCustomCron(e.target.value)}
                  placeholder={dmCopy(zh, "triggers.form.cronPlaceholder")}
                  required
                />
              </Field>
            ) : (
              <Field label={dmFormat(zh, "triggers.form.timeLabel", { tz })}>
                <Input
                  type="time"
                  value={hhmm}
                  onChange={(e) => setHhmm(e.target.value)}
                  required
                />
              </Field>
            )}
          </div>

          {repeat === "once" && (
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["30m", "triggers.form.quick30m"],
                  ["2h", "triggers.form.quick2h"],
                  ["tomorrow9", "triggers.form.quickTomorrow9"],
                ] as const
              ).map(([code, key]) => (
                <Button
                  key={code}
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setFireLocal(toZonedInputValue(computeQuickFireAt(code), tz))}
                >
                  {dmCopy(zh, key)}
                </Button>
              ))}
            </div>
          )}

          {preview && (
            <div
              data-testid="trigger-form-preview"
              className={
                preview.past
                  ? "rounded-ds-md border border-hairline bg-warning-soft px-3 py-2 text-body-sm text-warning-deep"
                  : "rounded-ds-md border border-hairline bg-canvas-soft px-3 py-2 text-body-sm text-ink"
              }
            >
              {preview.text}
            </div>
          )}

          <Disclosure>
            <DisclosureTrigger>{dmCopy(zh, "triggers.form.advanced")}</DisclosureTrigger>
            <Field label={dmCopy(zh, "triggers.form.titleLabel")}>
              <Input
                data-testid="trigger-form-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={derived || dmCopy(zh, "triggers.form.titlePlaceholder")}
                maxLength={120}
              />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={dmCopy(zh, "triggers.form.misfireLabel")}>
                <Select
                  value={misfire}
                  onChange={(e) => setMisfire(e.target.value as MisfirePolicy)}
                >
                  <option value="skip">{dmCopy(zh, "triggers.form.misfireSkip")}</option>
                  <option value="catch_up_once">
                    {dmCopy(zh, "triggers.form.misfireCatchUp")}
                  </option>
                </Select>
              </Field>
              <Field label={dmCopy(zh, "triggers.form.autonomyLabel")}>
                <Select
                  value={autonomy}
                  onChange={(e) => setAutonomy(e.target.value as AutonomyLevel)}
                >
                  <option value="L1">{dmCopy(zh, "triggers.form.autonomyL1")}</option>
                  <option value="L2">{dmCopy(zh, "triggers.form.autonomyL2")}</option>
                  <option value="L0">{dmCopy(zh, "triggers.form.autonomyL0")}</option>
                </Select>
              </Field>
            </div>
          </Disclosure>

          {(localErr || error) && (
            <Text size="sm" tone="danger" role="alert">
              {localErr || error}
            </Text>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => onOpenChange(false)}
            >
              {dmCopy(zh, "triggers.form.cancel")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={busy}
              data-testid="trigger-form-submit"
            >
              {busy ? (
                dmCopy(zh, "triggers.form.creating")
              ) : editing ? (
                dmCopy(zh, "triggers.form.save")
              ) : (
                <>
                  <Plus className="size-4" aria-hidden="true" />
                  {dmCopy(zh, "triggers.form.submitCreate")}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function QuietHoursDialog({
  zh,
  open,
  onOpenChange,
  prefs,
  timezone,
  busy,
  onSave,
}: {
  zh: boolean;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  prefs: NotificationPrefs | null;
  timezone: string;
  busy: boolean;
  onSave: (payload: Partial<NotificationPrefs> & { expected_revision?: number }) => void;
}) {
  const [enabled, setEnabled] = React.useState(false);
  const [start, setStart] = React.useState("22:30");
  const [end, setEnd] = React.useState("08:00");
  const [urgent, setUrgent] = React.useState(true);
  const [cap, setCap] = React.useState(12);

  React.useEffect(() => {
    if (!open || !prefs) return;
    setEnabled(prefs.quiet_hours_enabled);
    setStart(prefs.quiet_start_local || "22:30");
    setEnd(prefs.quiet_end_local || "08:00");
    setUrgent(prefs.allow_urgent_during_quiet);
    setCap(prefs.daily_proactive_cap || 12);
  }, [open, prefs]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Moon className="size-4" aria-hidden="true" />
            {dmCopy(zh, "triggers.quiet.title")}
          </DialogTitle>
          <DialogDescription>{dmCopy(zh, "triggers.quiet.desc")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="flex items-center justify-between gap-3 rounded-ds-md border border-hairline bg-canvas-soft px-3.5 py-2.5">
            <Text size="sm" tone="ink">
              {dmCopy(zh, "triggers.quiet.enable")}
            </Text>
            <Switch
              aria-label={dmCopy(zh, "triggers.quiet.enable")}
              checked={enabled}
              onCheckedChange={setEnabled}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={dmCopy(zh, "triggers.quiet.start")}>
              <Input type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label={dmCopy(zh, "triggers.quiet.end")}>
              <Input type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
          <Text size="caption" tone="body">
            {formatTimezoneLabel(timezone)}
          </Text>
          <div className="flex items-center justify-between gap-3 rounded-ds-md border border-hairline bg-canvas-soft px-3.5 py-2.5">
            <Text size="sm" tone="ink">
              {dmCopy(zh, "triggers.quiet.urgent")}
            </Text>
            <Switch
              aria-label={dmCopy(zh, "triggers.quiet.urgent")}
              checked={urgent}
              onCheckedChange={setUrgent}
            />
          </div>
          <Field label={dmCopy(zh, "triggers.quiet.cap")}>
            <Select value={String(cap)} onChange={(e) => setCap(Number(e.target.value))}>
              {[5, 10, 12, 20, 30, 50].map((v) => (
                <option key={v} value={String(v)}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {dmCopy(zh, "triggers.form.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={() =>
              onSave({
                quiet_hours_enabled: enabled,
                quiet_start_local: start,
                quiet_end_local: end,
                allow_urgent_during_quiet: urgent,
                daily_proactive_cap: cap,
                expected_revision: prefs?.revision,
              })
            }
          >
            {dmCopy(zh, "triggers.form.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
