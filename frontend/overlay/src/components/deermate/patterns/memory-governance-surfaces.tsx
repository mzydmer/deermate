"use client";

import {
  Archive,
  Clock3,
  ExternalLink,
  FileCode2,
  FolderGit2,
  History,
  Pencil,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  User,
  X,
} from "lucide-react";
import Link from "next/link";
import type { CSSProperties, FormEvent, ReactNode } from "react";

import { type CopyKey, dmCopy } from "../i18n/copy";
import type {
  ConsolidationRun,
  StaleMemoryItem,
  WorkEpisode,
} from "../memory/model";
import {
  Badge,
  Button,
  Card,
  Heading,
  IconButton,
  Input,
  InputGroup,
  MotionTabs,
  RelativeTime,
  StatusBadge,
  Switch,
  Text,
} from "../ui";

export type MemoryViewTab = "active" | "stale" | "episodes" | "consolidations";

export type MemorySettingSwitchItem = {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (next: boolean) => void;
};

export function MemorySettingsTriggerSummary({
  label,
  memoryEnabled,
  episodeRecallEnabled,
  zh,
}: {
  label: string;
  memoryEnabled: boolean;
  episodeRecallEnabled: boolean;
  zh: boolean;
}) {
  return (
    <span className="flex w-full min-w-0 flex-1 flex-wrap items-center justify-between gap-3 text-left">
      <span className="inline-flex min-w-0 items-center gap-2 font-medium text-ink">
        <SlidersHorizontal
          className="size-4 shrink-0 text-link-deep"
          aria-hidden="true"
        />
        <span>{label}</span>
      </span>
      <span className="flex flex-wrap items-center gap-1.5">
        <Badge
          variant={memoryEnabled ? "success" : "default"}
          icon={ShieldCheck}
        >
          {dmCopy(
            zh,
            memoryEnabled
              ? "memory.settings.badgeEnabled"
              : "memory.settings.badgePaused",
          )}
        </Badge>
        {memoryEnabled && episodeRecallEnabled && (
          <Badge variant="info">
            {dmCopy(zh, "memory.settings.badgeEpisodes")}
          </Badge>
        )}
      </span>
    </span>
  );
}

export function MemoryProfileSettingsSurface({
  zh,
  nameField,
  timezoneId,
  timezoneLabel,
  timezoneInput,
  timezoneAutoButton,
  switchItems,
  scheduleLabel,
  scheduleDescription,
  scheduleControl,
  saveAction,
}: {
  zh: boolean;
  nameField: ReactNode;
  timezoneId: string;
  timezoneLabel: string;
  timezoneInput: ReactNode;
  timezoneAutoButton: ReactNode;
  switchItems: MemorySettingSwitchItem[];
  scheduleLabel: string;
  scheduleDescription: string;
  scheduleControl: ReactNode;
  saveAction: ReactNode;
}) {
  return (
    <div className="grid gap-4">
      <section className="rounded-ds-lg border border-hairline bg-canvas p-5 shadow-ds-level-1">
        <div className="mb-4 flex items-center gap-2 border-b border-hairline pb-3">
          <User className="size-4 text-link-deep" aria-hidden="true" />
          <Heading level={3}>
            {dmCopy(zh, "memory.settings.groupIdentity")}
          </Heading>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {nameField}
          <div className="grid content-start gap-1.5">
            <label
              htmlFor={timezoneId}
              className="text-label font-medium text-ink"
            >
              {timezoneLabel}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">{timezoneInput}</div>
              {timezoneAutoButton}
            </div>
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-ds-lg border border-hairline bg-canvas shadow-ds-level-1">
        <div className="flex items-center gap-2 border-b border-hairline bg-canvas-soft px-5 py-3.5">
          <SlidersHorizontal
            className="size-4 text-link-deep"
            aria-hidden="true"
          />
          <Heading level={3}>
            {dmCopy(zh, "memory.settings.groupControls")}
          </Heading>
        </div>
        <div>
          {switchItems.map((item, idx) => (
            <div
              key={item.id}
              data-testid="memory-check"
              className={`flex items-start justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-canvas-soft ${idx > 0 ? "border-t border-hairline" : ""}`}
            >
              <div className="grid min-w-0 flex-1 gap-1">
                <label
                  htmlFor={item.id}
                  className="cursor-pointer text-body-sm font-medium text-ink"
                >
                  {item.label}
                </label>
                <Text
                  as="p"
                  id={`${item.id}-desc`}
                  size="caption"
                  tone="muted"
                >
                  {item.description}
                </Text>
              </div>
              <div className="shrink-0 pt-0.5">
                <Switch
                  id={item.id}
                  checked={item.checked}
                  disabled={item.disabled}
                  aria-describedby={`${item.id}-desc`}
                  onCheckedChange={item.onCheckedChange}
                />
              </div>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-hairline px-5 py-3.5">
            <div className="grid min-w-0 flex-1 gap-1">
              <span className="text-body-sm font-medium text-ink">
                {scheduleLabel}
              </span>
              <Text as="p" size="caption" tone="muted">
                {scheduleDescription}
              </Text>
            </div>
            <div className="w-full shrink-0 sm:w-72">{scheduleControl}</div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-hairline bg-canvas-soft px-5 py-3.5">
          {saveAction}
        </div>
      </section>
    </div>
  );
}

export function MemoryFilterToolbar({
  zh,
  searchText,
  onSearchTextChange,
  onSubmitSearch,
  onClearSearch,
  scopeControl,
}: {
  zh: boolean;
  searchText: string;
  onSearchTextChange: (next: string) => void;
  onSubmitSearch: (event: FormEvent) => void;
  onClearSearch: () => void;
  scopeControl: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-ds-lg border border-hairline bg-canvas p-2 shadow-ds-level-1">
      <form
        data-testid="memory-form"
        onSubmit={onSubmitSearch}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-2"
      >
        <div className="min-w-0 flex-1">
          <InputGroup
            prefix={<Search className="size-4 shrink-0" aria-hidden="true" />}
            suffix={
              searchText ? (
                <IconButton
                  variant="ghost"
                  size="sm"
                  type="button"
                  label={dmCopy(zh, "memory.toolbar.clear")}
                  icon={<X className="size-3.5" />}
                  onClick={onClearSearch}
                />
              ) : undefined
            }
          >
            <Input
              aria-label={dmCopy(zh, "personal-memory.search.memory.0a3d11")}
              value={searchText}
              maxLength={128}
              placeholder={dmCopy(zh, "memory.search.placeholder")}
              onChange={(e) => onSearchTextChange(e.target.value)}
            />
          </InputGroup>
        </div>
        <Button variant="secondary" type="submit">
          {dmCopy(zh, "personal-memory.search.b3c8cd")}
        </Button>
      </form>
      <div
        data-testid="memory-scope-filter"
        className="w-full shrink-0 sm:w-44"
      >
        {scopeControl}
      </div>
    </div>
  );
}

export function MemoryActiveFactRow({
  zh,
  index,
  animateEnter = false,
  content,
  category,
  scopeText,
  versionText,
  expired,
  actionDisabled,
  onSource,
  onEdit,
  moreMenu,
}: {
  zh: boolean;
  index: number;
  animateEnter?: boolean;
  content: string;
  category: string;
  scopeText: string;
  versionText: string;
  expired: boolean;
  actionDisabled: boolean;
  onSource: (trigger: HTMLButtonElement) => void;
  onEdit: () => void;
  moreMenu: ReactNode;
}) {
  return (
    <li
      data-slot="dm-fact-row"
      className={`flex flex-col gap-3 rounded-ds-lg border border-hairline bg-canvas p-4 shadow-ds-level-1 transition-colors hover:border-hairline-strong sm:flex-row sm:flex-wrap sm:items-start sm:justify-between ${animateEnter ? "dm-stagger-item" : ""}`}
      style={
        animateEnter
          ? ({ "--dm-index": Math.min(index, 5) } as CSSProperties)
          : undefined
      }
    >
      <div className="grid min-w-0 flex-1 gap-2 sm:min-w-56">
        <p className="text-body-sm leading-relaxed text-ink">{content}</p>
        <div className="flex flex-wrap items-center gap-2 text-caption text-mute">
          <MemoryCategoryBadge category={category} zh={zh} />
          <Badge variant="default" icon={Tag}>
            {scopeText}
          </Badge>
          <span className="tabular-nums">{versionText}</span>
          {expired && (
            <Badge variant="warning">
              {dmCopy(
                zh,
                "personal-memory..expired.excluded.from.answers.6a8dc2",
              )}
            </Badge>
          )}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <Button
          variant="ghost"
          size="sm"
          type="button"
          onClick={(e) => onSource(e.currentTarget)}
        >
          {dmCopy(zh, "personal-memory.source.and.usage.f96741")}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          type="button"
          disabled={actionDisabled}
          onClick={onEdit}
        >
          <Pencil className="size-3.5" aria-hidden="true" />
          {dmCopy(zh, "memory.list.edit")}
        </Button>
        {moreMenu}
      </div>
    </li>
  );
}

export function MemoryComposerCard({
  zh,
  editing,
  contentLength,
  onSubmit,
  children,
}: {
  zh: boolean;
  editing: boolean;
  contentLength: number;
  onSubmit: (event: FormEvent) => void;
  children: ReactNode;
}) {
  return (
    <form
      data-testid="memory-form"
      className="dm-memory-form dm-memory-editor grid gap-3 rounded-ds-lg border border-hairline bg-canvas p-5 shadow-ds-level-1"
      onSubmit={onSubmit}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Heading level={3}>{dmCopy(zh, "memory.editor.heading")}</Heading>
          {editing && (
            <Badge variant="info">
              {dmCopy(zh, "memory.editor.editingBadge")}
            </Badge>
          )}
        </div>
        <span className="text-caption tabular-nums text-mute">
          {contentLength} / 1000
        </span>
      </div>
      {children}
    </form>
  );
}

export function MemoryCategoryBadge({
  category,
  zh,
}: {
  category: string;
  zh: boolean;
}) {
  const keyMap: Record<string, CopyKey> = {
    preference: "memory.category.preference",
    goal: "memory.category.goal",
    context: "memory.category.context",
    lesson: "memory.category.lesson",
  };
  const variant =
    category === "lesson"
      ? "warning"
      : category === "preference"
        ? "info"
        : "default";
  const label = keyMap[category] ? dmCopy(zh, keyMap[category]) : category;
  return <Badge variant={variant}>{label}</Badge>;
}

export function MemoryGovernanceTabs({
  value,
  onChange,
  staleCount,
  episodeCount,
  consolidationCount,
  zh,
}: {
  value: MemoryViewTab;
  onChange: (next: MemoryViewTab) => void;
  staleCount: number;
  episodeCount: number;
  consolidationCount: number;
  zh: boolean;
}) {
  const items = [
    { id: "active", label: dmCopy(zh, "memory.tabs.active") },
    {
      id: "stale",
      label:
        staleCount > 0
          ? `${dmCopy(zh, "memory.tabs.stale")} (${staleCount})`
          : dmCopy(zh, "memory.tabs.stale"),
    },
    {
      id: "episodes",
      label:
        episodeCount > 0
          ? `${dmCopy(zh, "memory.tabs.episodes")} (${episodeCount})`
          : dmCopy(zh, "memory.tabs.episodes"),
    },
    {
      id: "consolidations",
      label:
        consolidationCount > 0
          ? `${dmCopy(zh, "memory.tabs.consolidations")} (${consolidationCount})`
          : dmCopy(zh, "memory.tabs.consolidations"),
    },
  ];
  return (
    <div
      data-testid="memory-view-tabs"
      className="max-w-full overflow-x-auto pb-1"
    >
      <MotionTabs
        items={items}
        value={value}
        onChange={(next) => onChange(next as MemoryViewTab)}
        label={dmCopy(zh, "memory.tabs.ariaLabel")}
        panelId="dm-memory-view-panel"
        idPrefix="dm-memory-tab"
      />
    </div>
  );
}

function staleReasonLabel(reason: string | undefined, zh: boolean): string {
  const map: Record<string, CopyKey> = {
    ttl_expired: "memory.stale.reason.ttl_expired",
    work_closed: "memory.stale.reason.work_closed",
    unused_ephemeral: "memory.stale.reason.unused_ephemeral",
    superseded: "memory.stale.reason.superseded",
    merged: "memory.stale.reason.merged",
    manual_archive: "memory.stale.reason.manual_archive",
    consolidation_undone: "memory.stale.reason.consolidation_undone",
  };
  return reason && map[reason]
    ? dmCopy(zh, map[reason])
    : dmCopy(zh, "memory.stale.reason.manual_archive");
}

export function MemoryStaleArchivedView({
  zh,
  staleCandidates,
  archived,
  busy,
  animateEnter = false,
  onArchiveAllStale,
  onKeep,
  onArchive,
  onRestore,
  onForget,
}: {
  zh: boolean;
  staleCandidates: StaleMemoryItem[];
  archived: StaleMemoryItem[];
  busy: boolean;
  animateEnter?: boolean;
  onArchiveAllStale: () => void;
  onKeep: (item: StaleMemoryItem) => void;
  onArchive: (item: StaleMemoryItem) => void;
  onRestore: (item: StaleMemoryItem) => void;
  onForget: (item: StaleMemoryItem) => void;
}) {
  if (staleCandidates.length === 0 && archived.length === 0) {
    return (
      <Card
        data-testid="memory-stale-empty"
        className={`grid gap-2 bg-canvas-soft p-6 ${animateEnter ? "dm-tab-panel-enter" : ""}`}
      >
        <div className="flex items-center gap-2 text-ink">
          <Clock3 className="size-4 text-link-deep" aria-hidden="true" />
          <Heading level={3}>{dmCopy(zh, "memory.stale.emptyTitle")}</Heading>
        </div>
        <Text as="p" tone="muted">
          {dmCopy(zh, "memory.stale.emptyDesc")}
        </Text>
      </Card>
    );
  }

  return (
    <div
      id="dm-memory-view-panel"
      className={`grid gap-4 ${animateEnter ? "dm-tab-panel-enter" : ""}`}
    >
      {staleCandidates.length > 0 && (
        <Card
          as="section"
          data-testid="memory-stale-candidates"
          className="grid gap-3 p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1">
              <Heading level={3}>
                {dmCopy(zh, "memory.stale.pendingHeading")} (
                {staleCandidates.length})
              </Heading>
              <Text as="p" tone="muted" size="caption">
                {dmCopy(zh, "memory.stale.pendingDesc")}
              </Text>
            </div>
            <Button
              variant="secondary"
              size="sm"
              type="button"
              disabled={busy}
              onClick={onArchiveAllStale}
            >
              <Archive className="size-4" aria-hidden="true" />
              {dmCopy(zh, "memory.stale.archiveAll")}
            </Button>
          </div>
          <ul className="grid gap-2.5">
            {staleCandidates.map((item, index) => (
              <li
                key={item.id}
                className={`flex flex-wrap items-start justify-between gap-3 rounded-ds-lg border border-hairline bg-canvas-soft p-4 transition-colors hover:border-hairline-strong ${animateEnter ? "dm-stagger-item" : ""}`}
                style={
                  animateEnter
                    ? ({ "--dm-index": Math.min(index, 5) } as CSSProperties)
                    : undefined
                }
              >
                <div className="grid min-w-0 flex-1 gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <MemoryCategoryBadge category={item.category} zh={zh} />
                    <Badge variant="warning">
                      {staleReasonLabel(item.stale_reason, zh)}
                    </Badge>
                    <Text size="caption" tone="muted">
                      <RelativeTime value={item.updated_at} />
                    </Text>
                  </div>
                  <p className="text-body-sm leading-relaxed text-ink">
                    {item.content || item.id}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    type="button"
                    disabled={busy}
                    onClick={() => onKeep(item)}
                  >
                    {dmCopy(zh, "memory.stale.action.keep")}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    type="button"
                    disabled={busy}
                    onClick={() => onArchive(item)}
                  >
                    {dmCopy(zh, "memory.stale.action.archive")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    disabled={busy}
                    onClick={() => onForget(item)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    {dmCopy(zh, "memory.stale.action.forget")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {archived.length > 0 && (
        <Card
          as="section"
          data-testid="memory-archived-list"
          className="grid gap-3 p-4"
        >
          <div className="grid gap-1">
            <Heading level={3}>
              {dmCopy(zh, "memory.stale.archivedHeading")} ({archived.length})
            </Heading>
            <Text as="p" tone="muted" size="caption">
              {dmCopy(zh, "memory.stale.archivedDesc")}
            </Text>
          </div>
          <ul className="grid gap-2.5">
            {archived.map((item, index) => (
              <li
                key={item.id}
                className={`flex flex-wrap items-start justify-between gap-3 rounded-ds-lg border border-hairline bg-canvas p-4 shadow-ds-level-1 transition-colors hover:border-hairline-strong ${animateEnter ? "dm-stagger-item" : ""}`}
                style={
                  animateEnter
                    ? ({ "--dm-index": Math.min(index, 5) } as CSSProperties)
                    : undefined
                }
              >
                <div className="grid min-w-0 flex-1 gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <MemoryCategoryBadge category={item.category} zh={zh} />
                    <Badge variant="default">
                      {staleReasonLabel(item.stale_reason, zh)}
                    </Badge>
                    {!!item.invalid_at && (
                      <Text size="caption" tone="muted">
                        <RelativeTime value={item.invalid_at} />
                      </Text>
                    )}
                  </div>
                  <p className="text-body-sm leading-relaxed text-body">
                    {item.content || item.id}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    type="button"
                    disabled={busy}
                    onClick={() => onRestore(item)}
                  >
                    <RotateCcw className="size-4" aria-hidden="true" />
                    {dmCopy(zh, "memory.stale.action.restore")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    disabled={busy}
                    onClick={() => onForget(item)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    {dmCopy(zh, "memory.stale.action.forget")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

export function MemoryEpisodesView({
  zh,
  episodes,
  busy,
  animateEnter = false,
  onArchiveEpisode,
}: {
  zh: boolean;
  episodes: WorkEpisode[];
  busy: boolean;
  animateEnter?: boolean;
  onArchiveEpisode: (episode: WorkEpisode) => void;
}) {
  return (
    <div
      id="dm-memory-view-panel"
      className={`grid gap-4 ${animateEnter ? "dm-tab-panel-enter" : ""}`}
    >
      <Card variant="compact" className="grid gap-1 bg-canvas-soft">
        <div className="flex items-center gap-2 text-ink">
          <History className="size-4 text-link-deep" aria-hidden="true" />
          <Heading level={3}>{dmCopy(zh, "memory.episodes.heading")}</Heading>
        </div>
        <Text as="p" tone="muted" size="caption">
          {dmCopy(zh, "memory.episodes.desc")}
        </Text>
      </Card>

      {episodes.length === 0 ? (
        <Card data-testid="memory-episodes-empty" className="grid gap-2 p-6">
          <Heading level={3}>{dmCopy(zh, "memory.episodes.emptyTitle")}</Heading>
          <Text as="p" tone="muted">
            {dmCopy(zh, "memory.episodes.emptyDesc")}
          </Text>
        </Card>
      ) : (
        <ul data-testid="memory-episodes-list" className="grid gap-3">
          {episodes.map((ep, index) => {
            const hasChatThread =
              !!ep.thread_id && !ep.thread_id.startsWith("router-");
            return (
              <li
                key={ep.id}
                className={`grid gap-2.5 rounded-ds-lg border border-hairline bg-canvas p-4 shadow-ds-level-1 transition-colors hover:border-hairline-strong ${animateEnter ? "dm-stagger-item" : ""}`}
                style={
                  animateEnter
                    ? ({ "--dm-index": Math.min(index, 5) } as CSSProperties)
                    : undefined
                }
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="grid min-w-0 flex-1 gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="info" icon={FolderGit2}>
                        {ep.project_label ||
                          dmCopy(zh, "memory.episodes.generalProject")}
                      </Badge>
                      <StatusBadge
                        domain="execution"
                        status={ep.outcome_status}
                      />
                      <StatusBadge
                        domain="validation"
                        status={ep.validation_status}
                      />
                      <Text size="caption" tone="muted">
                        <RelativeTime value={ep.updated_at} />
                      </Text>
                    </div>
                    <p className="text-body-sm font-medium text-ink">
                      {ep.title}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {hasChatThread && (
                      <Button variant="secondary" size="sm" asChild>
                        <Link
                          href={`/workspace/chats/${encodeURIComponent(ep.thread_id)}`}
                        >
                          <ExternalLink className="size-4" aria-hidden="true" />
                          {dmCopy(zh, "memory.episodes.openThread")}
                        </Link>
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      disabled={busy}
                      onClick={() => onArchiveEpisode(ep)}
                    >
                      <Archive className="size-4" aria-hidden="true" />
                      {dmCopy(zh, "memory.episodes.archive")}
                    </Button>
                  </div>
                </div>
                {ep.goal_summary && (
                  <Text as="p" size="sm" tone="body">
                    {ep.goal_summary}
                  </Text>
                )}
                {ep.touched_artifacts.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ep.touched_artifacts.map((artifact) => (
                      <Badge key={artifact} variant="default" icon={FileCode2}>
                        {artifact}
                      </Badge>
                    ))}
                  </div>
                )}
                {ep.open_issues && (
                  <div className="flex items-start gap-1.5 rounded-ds-md border border-hairline bg-warning-soft px-3 py-2 text-caption text-warning-deep">
                    <ShieldAlert
                      className="mt-0.5 size-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      {dmCopy(zh, "memory.episodes.openIssuesLabel")}
                      {ep.open_issues}
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function consolidationActionLabel(kind: string, zh: boolean): string {
  const map: Record<string, CopyKey> = {
    merge: "memory.consolidations.action.merge",
    supersede: "memory.consolidations.action.supersede",
    archive_expired: "memory.consolidations.action.archive_expired",
    extract_lesson: "memory.consolidations.action.extract_lesson",
  };
  return map[kind] ? dmCopy(zh, map[kind]) : kind;
}

export function MemoryConsolidationsView({
  zh,
  runs,
  manualRemaining,
  manualLimit,
  modelConfigured,
  busy,
  animateEnter = false,
  onTrigger,
  onUndoRun,
  onUndoAction,
}: {
  zh: boolean;
  runs: ConsolidationRun[];
  manualRemaining: number;
  manualLimit: number;
  modelConfigured: boolean;
  busy: boolean;
  animateEnter?: boolean;
  onTrigger: () => void;
  onUndoRun: (runId: string) => void;
  onUndoAction: (runId: string, actionId: string) => void;
}) {
  return (
    <div
      id="dm-memory-view-panel"
      className={`grid gap-4 ${animateEnter ? "dm-tab-panel-enter" : ""}`}
    >
      <Card variant="compact" className="grid gap-3 bg-canvas-soft">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="grid min-w-0 flex-1 gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="size-4 text-link-deep" aria-hidden="true" />
              <Heading level={3}>
                {dmCopy(zh, "memory.consolidations.heading")}
              </Heading>
              <Badge variant={manualRemaining > 0 ? "info" : "warning"}>
                {dmCopy(zh, "memory.consolidations.quotaLabel")}
                <span className="tabular-nums">
                  {manualRemaining} / {manualLimit}
                </span>
              </Badge>
            </div>
            <Text as="p" tone="muted" size="caption">
              {dmCopy(zh, "memory.consolidations.desc")}
            </Text>
          </div>
          <Button
            data-testid="memory-consolidate-trigger"
            variant="primary"
            size="sm"
            type="button"
            loading={busy}
            disabled={busy || !modelConfigured || manualRemaining <= 0}
            onClick={onTrigger}
          >
            <Sparkles className="size-4" aria-hidden="true" />
            {busy
              ? dmCopy(zh, "memory.consolidations.running")
              : dmCopy(zh, "memory.consolidations.runNow")}
          </Button>
        </div>
        {!modelConfigured && (
          <Text as="p" size="caption" tone="danger">
            {dmCopy(zh, "memory.consolidations.modelMissing")}
          </Text>
        )}
      </Card>

      {runs.length === 0 ? (
        <Card data-testid="memory-consolidations-empty" className="grid gap-2 p-6">
          <Heading level={3}>
            {dmCopy(zh, "memory.consolidations.emptyTitle")}
          </Heading>
          <Text as="p" tone="muted">
            {dmCopy(zh, "memory.consolidations.emptyDesc")}
          </Text>
        </Card>
      ) : (
        <ul data-testid="memory-consolidations-list" className="grid gap-3">
          {runs.map((run, index) => {
            const hasUndoable = run.actions.some((a) => a.undone_at === 0);
            const badgeStatus =
              run.status === "partial"
                ? "completed"
                : run.status === "cancelled"
                  ? "invalidated"
                  : run.status === "running"
                    ? "working"
                    : run.status;
            return (
              <li
                key={run.id}
                className={`grid gap-3 rounded-ds-lg border border-hairline bg-canvas p-4 shadow-ds-level-1 transition-colors hover:border-hairline-strong ${animateEnter ? "dm-stagger-item" : ""}`}
                style={
                  animateEnter
                    ? ({ "--dm-index": Math.min(index, 5) } as CSSProperties)
                    : undefined
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge domain="memory" status={badgeStatus} />
                    <Badge variant="default">
                      {dmCopy(
                        zh,
                        run.trigger_kind === "scheduled"
                          ? "memory.consolidations.trigger.scheduled"
                          : "memory.consolidations.trigger.manual",
                      )}
                    </Badge>
                    <Badge variant="default">
                      {dmCopy(zh, "memory.consolidations.summaryPrefix")}{" "}
                      <span className="tabular-nums">{run.receipt.checked}</span>
                    </Badge>
                    <Text size="caption" tone="muted">
                      <RelativeTime value={run.created_at} />
                    </Text>
                  </div>
                  {hasUndoable && (
                    <Button
                      variant="secondary"
                      size="sm"
                      type="button"
                      disabled={busy}
                      onClick={() => onUndoRun(run.id)}
                    >
                      <RotateCcw className="size-4" aria-hidden="true" />
                      {dmCopy(zh, "memory.consolidations.undoBatch")}
                    </Button>
                  )}
                </div>

                {run.receipt.short_circuited ? (
                  <Text as="p" size="caption" tone="muted">
                    {dmCopy(zh, "memory.consolidations.shortCircuited")}
                  </Text>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="info">
                      {dmCopy(zh, "memory.consolidations.stat.merged")}:{" "}
                      <span className="tabular-nums">{run.receipt.merged}</span>
                    </Badge>
                    <Badge variant="default">
                      {dmCopy(zh, "memory.consolidations.stat.superseded")}:{" "}
                      <span className="tabular-nums">
                        {run.receipt.superseded}
                      </span>
                    </Badge>
                    <Badge variant="default">
                      {dmCopy(zh, "memory.consolidations.stat.archived")}:{" "}
                      <span className="tabular-nums">
                        {run.receipt.archived}
                      </span>
                    </Badge>
                    <Badge variant="warning">
                      {dmCopy(zh, "memory.consolidations.stat.lessons")}:{" "}
                      <span className="tabular-nums">
                        {run.receipt.lessons_added}
                      </span>
                    </Badge>
                  </div>
                )}

                {run.actions.length > 0 && (
                  <ul className="grid gap-2">
                    {run.actions.map((action) => (
                      <li
                        key={action.id}
                        className="flex flex-wrap items-start justify-between gap-2 rounded-ds-md border border-hairline bg-canvas-soft p-3 transition-colors hover:border-hairline-strong"
                      >
                        <div className="grid min-w-0 flex-1 gap-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={
                                action.action_kind === "extract_lesson"
                                  ? "warning"
                                  : action.action_kind === "merge"
                                    ? "info"
                                    : "default"
                              }
                            >
                              {consolidationActionLabel(action.action_kind, zh)}
                            </Badge>
                            {action.undone_at > 0 && (
                              <Badge variant="default">
                                {dmCopy(
                                  zh,
                                  "memory.consolidations.undoneBadge",
                                )}
                              </Badge>
                            )}
                          </div>
                          {action.target_content && (
                            <p className="text-body-sm font-medium text-ink">
                              {action.target_content}
                            </p>
                          )}
                          <Text as="p" size="caption" tone="muted">
                            {action.reason}
                          </Text>
                          {action.source_previews &&
                            action.source_previews.length > 0 && (
                              <Text as="p" size="caption" tone="body">
                                {dmCopy(
                                  zh,
                                  "memory.consolidations.sourceFrom",
                                )}
                                {action.source_previews.join(" / ")}
                              </Text>
                            )}
                        </div>
                        {action.undone_at === 0 && (
                          <Button
                            variant="ghost"
                            size="sm"
                            type="button"
                            disabled={busy}
                            onClick={() => onUndoAction(run.id, action.id)}
                          >
                            <RotateCcw className="size-4" aria-hidden="true" />
                            {dmCopy(zh, "memory.consolidations.undoItem")}
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
