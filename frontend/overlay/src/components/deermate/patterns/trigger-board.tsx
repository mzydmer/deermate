"use client";

import {
  AlertTriangle,
  Check,
  Clock,
  Globe,
  MoreHorizontal,
  Pencil,
  Play,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { dmCopy, dmFormat, type CopyKey } from "../i18n/copy";
import {
  formatScheduleSummary,
  type CreateTriggerPayload,
  type TriggerKind,
  type TriggerRecord,
  type TriggerRunRecord,
} from "../triggers/model";
import {
  describeRepeat,
  formatClock,
  formatDayLabel,
  formatFullFire,
  formatRelativeFire,
  formatTimezoneLabel,
  parseQuickSentence,
  type TimelineBucket,
  type TimelineGroups,
} from "../triggers/schedule";
import {
  Badge,
  Button,
  Card,
  Disclosure,
  DisclosureTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Heading,
  Input,
  Skeleton,
  Switch,
  Text,
  ErrorBanner,
} from "../ui";
import { cn } from "../ui/utils";

import {
  RUN_STATE_META,
  STATE_META,
  kindMeta,
  previewSentence,
  type TriggerTemplateDraft,
} from "./trigger-surfaces";

function KindLabel({ zh, kind }: { zh: boolean; kind: TriggerKind }) {
  const meta = kindMeta(kind);
  return (
    <span className="inline-flex items-center gap-1">
      <meta.icon className="size-3.5 shrink-0" aria-hidden="true" />
      {dmCopy(zh, meta.labelKey)}
    </span>
  );
}

function repeatShort(trigger: TriggerRecord, zh: boolean): string {
  if (trigger.schedule_type === "one_off") return dmCopy(zh, "triggers.form.repeatOnce");
  return describeRepeat(trigger.cron_expr, zh);
}

/* ------------------------------------------------------------------ */
/* One-sentence composer                                               */
/* ------------------------------------------------------------------ */

export function TriggerQuickComposer({
  zh,
  timezone,
  disabled,
  onCreate,
  onManual,
}: {
  zh: boolean;
  timezone: string;
  disabled: boolean;
  onCreate: (payload: CreateTriggerPayload) => Promise<unknown>;
  onManual: (draft: TriggerTemplateDraft | null) => void;
}) {
  const tz = timezone || "UTC";
  const [text, setText] = React.useState("");
  const [kindOverride, setKindOverride] = React.useState<TriggerKind | null>(null);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);

  const parsed = React.useMemo(() => parseQuickSentence(text, tz), [text, tz]);
  const kind = kindOverride ?? parsed?.kind ?? "new_chat_check";
  const preview = parsed
    ? previewSentence(
        zh,
        {
          schedule_type: parsed.schedule_type,
          fire_at: parsed.fire_at,
          cron_expr: parsed.cron_expr,
        },
        tz,
      )
    : null;
  const canCreate = Boolean(parsed) && !preview?.past && !disabled && !pending;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!parsed) {
      if (text.trim()) onManual({ prompt: text.trim(), kind, schedule_type: "one_off" });
      return;
    }
    if (!canCreate) return;
    setPending(true);
    setError("");
    try {
      await onCreate({
        title: parsed.title,
        prompt: parsed.prompt,
        kind,
        schedule_type: parsed.schedule_type,
        fire_at: parsed.fire_at,
        cron_expr: parsed.cron_expr,
        timezone: tz,
      });
      setText("");
      setKindOverride(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  };

  const openManual = () => {
    if (!text.trim()) return onManual(null);
    if (!parsed) return onManual({ prompt: text.trim(), kind, schedule_type: "one_off" });
    onManual({
      prompt: parsed.prompt,
      kind,
      schedule_type: parsed.schedule_type,
      fire_at: parsed.fire_at,
      cron_expr: parsed.cron_expr,
      hhmm: parsed.hhmm,
    });
  };

  const whenLabel = parsed
    ? parsed.schedule_type === "one_off"
      ? formatRelativeFire(parsed.fire_at ?? 0, tz, zh)
      : formatScheduleSummary(
          { schedule_type: "cron", cron_expr: parsed.cron_expr ?? "", fire_at: 0 },
          zh,
        )
    : "";
  const examples: CopyKey[] = [
    "triggers.composer.ex1",
    "triggers.composer.ex2",
    "triggers.composer.ex3",
  ];

  return (
    <Card data-testid="trigger-composer" className="grid gap-3 p-4">
      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
        <Input
          ref={inputRef}
          data-testid="trigger-composer-input"
          value={text}
          disabled={disabled}
          onChange={(e) => {
            setText(e.target.value);
            setError("");
            if (!e.target.value.trim()) setKindOverride(null);
          }}
          aria-label={dmCopy(zh, "triggers.composer.label")}
          placeholder={dmCopy(zh, "triggers.composer.placeholder")}
          maxLength={300}
          className="min-w-0 flex-1"
        />
        <div className="flex shrink-0 gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={disabled}
            data-testid="trigger-composer-manual"
            onClick={openManual}
            className="flex-1 sm:flex-none"
          >
            {dmCopy(zh, "triggers.composer.manual")}
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={pending}
            disabled={!canCreate}
            data-testid="trigger-composer-create"
            className="flex-1 sm:flex-none"
          >
            {dmCopy(zh, "triggers.composer.create")}
          </Button>
        </div>
      </form>

      {parsed ? (
        <div className="grid gap-2" data-testid="trigger-composer-preview">
          <div className="flex flex-wrap items-center gap-1.5 text-caption text-body">
            <span className="inline-flex min-h-ds-control-sm items-center gap-1.5 rounded-ds-md border border-hairline bg-canvas-soft px-2.5 text-ink">
              <Clock className="size-3.5" aria-hidden="true" />
              {whenLabel}
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              title={dmCopy(zh, "triggers.composer.switchMode")}
              data-testid="trigger-composer-mode"
              onClick={() =>
                setKindOverride(kind === "reminder_only" ? "new_chat_check" : "reminder_only")
              }
            >
              <KindLabel zh={zh} kind={kind} />
            </Button>
            <span className="inline-flex min-h-ds-control-sm items-center gap-1.5 px-1">
              <Globe className="size-3.5" aria-hidden="true" />
              {formatTimezoneLabel(tz)}
            </span>
          </div>
          {preview && (
            <Text
              as="p"
              size="sm"
              tone={preview.past ? "danger" : "body"}
              aria-live="polite"
            >
              {preview.text}
              {!preview.past && (
                <span className="text-ink">{` · ${parsed.title}`}</span>
              )}
            </Text>
          )}
        </div>
      ) : text.trim() ? (
        <Text as="p" size="sm" tone="body" aria-live="polite">
          {dmCopy(zh, "triggers.composer.unparsed")}
        </Text>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          <Text size="caption" tone="body">
            {dmCopy(zh, "triggers.composer.examples")}
          </Text>
          {examples.map((key) => (
            <Button
              key={key}
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => {
                setText(dmCopy(zh, key));
                inputRef.current?.focus();
              }}
            >
              {dmCopy(zh, key)}
            </Button>
          ))}
        </div>
      )}
      {error && (
        <Text as="p" size="sm" tone="danger" role="alert">
          {error}
        </Text>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Timeline                                                            */
/* ------------------------------------------------------------------ */

const BUCKET_KEYS: Record<TimelineBucket, CopyKey> = {
  today: "triggers.bucket.today",
  tomorrow: "triggers.bucket.tomorrow",
  week: "triggers.bucket.week",
  later: "triggers.bucket.later",
};

function TimelineRow({
  zh,
  trigger,
  bucket,
  selected,
  busy,
  quarantined,
  onSelect,
  onToggle,
}: {
  zh: boolean;
  trigger: TriggerRecord;
  bucket: TimelineBucket | "inactive";
  selected: boolean;
  busy: boolean;
  quarantined: boolean;
  onSelect: () => void;
  onToggle: (next: "active" | "paused") => void;
}) {
  const tz = trigger.timezone;
  const active = trigger.state === "active";
  const canToggle = trigger.state === "active" || trigger.state === "paused";
  const showDay = bucket === "week" || bucket === "later";
  const stateMeta = STATE_META[trigger.state];
  return (
    <li
      className={cn(
        "flex items-center gap-2 rounded-ds-md pr-2",
        selected ? "bg-canvas-soft-2" : "",
      )}
    >
      <Button
        variant="ghost"
        data-testid={`trigger-row-${trigger.id}`}
        aria-current={selected ? "true" : undefined}
        onClick={onSelect}
        className="h-auto min-h-ds-control-lg min-w-0 flex-1 justify-start gap-3 whitespace-normal rounded-ds-md px-2 py-2 text-left font-normal"
      >
        <span className="w-14 shrink-0">
          {active && trigger.next_fire_at ? (
            <>
              <span
                className="block text-h3 font-semibold tabular-nums text-ink"
                title={formatFullFire(trigger.next_fire_at, tz)}
              >
                {formatClock(trigger.next_fire_at, tz)}
              </span>
              {showDay && (
                <span className="block text-caption text-body">
                  {formatDayLabel(trigger.next_fire_at, tz, zh)}
                </span>
              )}
            </>
          ) : (
            <Badge variant={stateMeta.variant}>{dmCopy(zh, stateMeta.labelKey)}</Badge>
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body-sm font-medium text-ink">
            {trigger.title}
          </span>
          <span className="flex flex-wrap items-center gap-x-1.5 text-caption text-body">
            <KindLabel zh={zh} kind={trigger.kind} />
            <span aria-hidden="true">·</span>
            <span>{repeatShort(trigger, zh)}</span>
          </span>
        </span>
      </Button>
      {canToggle && (
        <Switch
          aria-label={trigger.title}
          checked={active}
          disabled={busy || (quarantined && !active)}
          onCheckedChange={(checked) => onToggle(checked ? "active" : "paused")}
        />
      )}
    </li>
  );
}

export function TriggerTimeline({
  zh,
  groups,
  selectedId,
  busy,
  quarantined,
  onSelect,
  onToggle,
  onReenable,
}: {
  zh: boolean;
  groups: TimelineGroups;
  selectedId: string | null;
  busy: boolean;
  quarantined: boolean;
  onSelect: (t: TriggerRecord) => void;
  onToggle: (t: TriggerRecord, next: "active" | "paused") => void;
  onReenable: (t: TriggerRecord) => void;
}) {
  return (
    <div className="grid gap-3" data-testid="trigger-timeline">
      {groups.errors.map((t) => (
        <div
          key={t.id}
          role="alert"
          data-testid={`trigger-error-${t.id}`}
          className="grid gap-2 rounded-ds-md border border-hairline bg-warning-soft px-3.5 py-3 text-body-sm text-warning-deep"
        >
          <span className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{dmFormat(zh, "triggers.error.banner", { title: t.title })}</span>
          </span>
          <span className="flex flex-wrap gap-1.5 pl-6">
            <Button size="sm" variant="secondary" onClick={() => onSelect(t)}>
              {dmCopy(zh, "triggers.action.seeWhy")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || quarantined}
              onClick={() => onReenable(t)}
            >
              {dmCopy(zh, "triggers.action.reenable")}
            </Button>
          </span>
        </div>
      ))}

      <Card className="grid gap-1 p-2">
        <h2 className="sr-only">{dmCopy(zh, "triggers.timeline.label")}</h2>
        {groups.groups.map((g) => (
          <section key={g.bucket} className="grid gap-0.5">
            <Text
              as="p"
              size="caption"
              tone="body"
              className="px-2 pb-0.5 pt-2 font-medium"
            >
              {dmCopy(zh, BUCKET_KEYS[g.bucket])}
            </Text>
            <ul className="grid gap-0.5">
              {g.items.map((t) => (
                <TimelineRow
                  key={t.id}
                  zh={zh}
                  trigger={t}
                  bucket={g.bucket}
                  selected={selectedId === t.id}
                  busy={busy}
                  quarantined={quarantined}
                  onSelect={() => onSelect(t)}
                  onToggle={(next) => onToggle(t, next)}
                />
              ))}
            </ul>
          </section>
        ))}

        {groups.inactive.length > 0 && (
          <Disclosure
            defaultOpen={groups.groups.length === 0}
            className="border-t border-hairline px-2 pt-1"
          >
            <DisclosureTrigger>
              {`${dmCopy(zh, "triggers.inactive.title")}（${groups.inactive.length}）`}
            </DisclosureTrigger>
            <ul className="-mx-2 grid gap-0.5">
              {groups.inactive.map((t) => (
                <TimelineRow
                  key={t.id}
                  zh={zh}
                  trigger={t}
                  bucket="inactive"
                  selected={selectedId === t.id}
                  busy={busy}
                  quarantined={quarantined}
                  onSelect={() => onSelect(t)}
                  onToggle={(next) => onToggle(t, next)}
                />
              ))}
            </ul>
          </Disclosure>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Results panel                                                       */
/* ------------------------------------------------------------------ */

function RunHeader({
  zh,
  run,
  tz,
}: {
  zh: boolean;
  run: TriggerRunRecord;
  tz: string;
}) {
  const meta = RUN_STATE_META[run.state] ?? RUN_STATE_META.failed;
  const at = run.finished_at || run.started_at;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-caption tabular-nums text-body" title={formatFullFire(at, tz)}>
        {formatRelativeFire(at, tz, zh)}
      </span>
      <Badge variant={meta.variant}>{dmCopy(zh, meta.labelKey)}</Badge>
    </div>
  );
}

export function TriggerResultsPanel({
  zh,
  trigger,
  runs,
  loading,
  error,
  busy,
  quarantined,
  doneInboxIds,
  onRetry,
  onRunNow,
  onEdit,
  onDelete,
  onMarkDone,
}: {
  zh: boolean;
  trigger: TriggerRecord | null;
  runs: TriggerRunRecord[];
  loading: boolean;
  error: string;
  busy: boolean;
  quarantined: boolean;
  doneInboxIds: ReadonlySet<string>;
  onRetry: () => void;
  onRunNow: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onMarkDone: (inboxItemId: string) => void;
}) {
  if (!trigger) {
    return (
      <Card data-testid="trigger-results-panel" className="grid min-h-40 place-items-center p-6">
        <Text as="p" size="sm" tone="body" className="text-center">
          {dmCopy(zh, "triggers.panel.empty")}
        </Text>
      </Card>
    );
  }
  const tz = trigger.timezone;
  const [latest, ...older] = runs;
  const isModel = trigger.kind !== "reminder_only";

  return (
    <Card data-testid="trigger-results-panel" className="grid gap-4 p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <Heading level={2} className="break-words">
            {trigger.title}
          </Heading>
          <Text as="p" size="caption" tone="body" className="flex flex-wrap items-center gap-x-1.5">
            <KindLabel zh={zh} kind={trigger.kind} />
            <span aria-hidden="true">·</span>
            <span>{formatScheduleSummary(trigger, zh)}</span>
            {trigger.state === "active" && trigger.next_fire_at > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums" title={formatFullFire(trigger.next_fire_at, tz)}>
                  {`${dmCopy(zh, "triggers.nextFire")} ${formatRelativeFire(trigger.next_fire_at, tz, zh)}`}
                </span>
              </>
            )}
          </Text>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || quarantined}
            data-testid="trigger-run-now"
            onClick={onRunNow}
          >
            <Play className="size-3.5" aria-hidden="true" />
            {dmCopy(zh, "triggers.action.runNow")}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" aria-label={dmCopy(zh, "common.more")}>
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={busy || quarantined} onSelect={onEdit}>
                <Pencil className="size-4" />
                {dmCopy(zh, "triggers.action.edit")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={busy} onSelect={onDelete}>
                <Trash2 className="size-4" />
                {dmCopy(zh, "triggers.action.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {trigger.prompt && trigger.prompt !== trigger.title && (
        <div className="grid gap-1 rounded-ds-md bg-canvas-soft px-3.5 py-3">
          <Text size="caption" tone="body">
            {dmCopy(zh, "triggers.panel.prompt")}
          </Text>
          <Text as="p" size="sm" tone="ink" className="whitespace-pre-wrap">
            {trigger.prompt}
          </Text>
        </div>
      )}

      {trigger.state === "error" && trigger.last_error_message && (
        <Text
          as="p"
          size="sm"
          tone="danger"
          className="rounded-ds-md bg-error-soft px-3.5 py-3"
        >
          {trigger.last_error_message}
        </Text>
      )}

      {error ? (
        <ErrorBanner retryLabel={dmCopy(zh, "triggers.action.retry")} onRetry={onRetry}>
          {error}
        </ErrorBanner>
      ) : loading ? (
        <div className="grid gap-2">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : !latest ? (
        <div className="grid gap-1 rounded-ds-md border border-dashed border-hairline px-3.5 py-4">
          <Text as="p" size="sm" tone="body">
            {dmCopy(zh, "triggers.panel.noRuns")}
          </Text>
          {isModel && (
            <Text as="p" size="sm" tone="body">
              {dmCopy(zh, "triggers.panel.noRunsModel")}
            </Text>
          )}
        </div>
      ) : (
        <div className="grid gap-4">
          <section className="grid gap-2" data-testid="trigger-latest-run">
            <Text size="caption" tone="body" className="font-medium">
              {dmCopy(zh, "triggers.panel.latest")}
            </Text>
            <div className="grid gap-2.5 rounded-ds-lg border border-hairline p-3.5">
              <RunHeader zh={zh} run={latest} tz={tz} />
              {latest.summary && (
                <Text as="p" size="md" tone="ink" className="whitespace-pre-wrap">
                  {latest.summary}
                </Text>
              )}
              {latest.error_message && (
                <Text as="p" size="sm" tone="danger">
                  {latest.error_message}
                </Text>
              )}
              {(Boolean(latest.thread_id) || Boolean(latest.inbox_item_id)) && (
                <div className="flex flex-wrap gap-1.5">
                  {latest.thread_id && (
                    <Button size="sm" variant="primary" asChild>
                      <Link href={`/workspace/chats/${latest.thread_id}`}>
                        {dmCopy(zh, "triggers.action.openChat")}
                      </Link>
                    </Button>
                  )}
                  {latest.inbox_item_id &&
                    (doneInboxIds.has(latest.inbox_item_id) ? (
                      <Text size="sm" tone="body" className="inline-flex items-center gap-1 px-2">
                        <Check className="size-3.5" aria-hidden="true" />
                        {dmCopy(zh, "triggers.action.markedDone")}
                      </Text>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onMarkDone(latest.inbox_item_id!)}
                      >
                        <Check className="size-3.5" aria-hidden="true" />
                        {dmCopy(zh, "triggers.action.markDone")}
                      </Button>
                    ))}
                </div>
              )}
            </div>
          </section>
          {older.length > 0 && (
            <section className="grid gap-1.5">
              <Text size="caption" tone="body" className="font-medium">
                {dmCopy(zh, "triggers.panel.history")}
              </Text>
              <ul className="grid divide-y divide-hairline rounded-ds-lg border border-hairline">
                {older.map((r) => {
                  const detailText = [r.summary, r.error_message].find(Boolean);
                  return (
                    <li key={r.id} className="grid gap-1 px-3.5 py-2.5">
                      <RunHeader zh={zh} run={r} tz={tz} />
                      {detailText && (
                        <Text
                          as="p"
                          size="caption"
                          tone={r.error_message ? "danger" : "body"}
                          className="line-clamp-2"
                        >
                          {detailText}
                        </Text>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Footer                                                              */
/* ------------------------------------------------------------------ */

export function TriggerFooterStats({
  zh,
  active,
  max,
  used,
  limit,
  timezone,
}: {
  zh: boolean;
  active: number;
  max: number;
  used: number;
  limit: number;
  timezone: string;
}) {
  return (
    <Text as="p" size="caption" tone="body" data-testid="triggers-footer-stats">
      {dmFormat(zh, "triggers.footer", {
        active,
        max,
        used,
        limit,
        tz: formatTimezoneLabel(timezone),
      })}
    </Text>
  );
}
