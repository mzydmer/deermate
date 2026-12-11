"use client";

import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Briefcase,
  CheckCircle2,
  Coffee,
  Dumbbell,
  History,
  Lightbulb,
  Mail,
  MessageSquarePlus,
  Moon,
  Shield,
  Sparkles,
  Target,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { dmCopy, type CopyKey } from "../i18n/copy";
import type { WorkEpisode } from "../memory/model";
import {
  Badge,
  Button,
  Card,
  MotionTabs,
  SectionHeader,
  Skeleton,
  Text,
} from "../ui";
import { cn } from "../ui/utils";

import {
  buildAssistantRecommendations,
  type RecommendationIconKey,
  type RecommendationSourceKind,
  resolveLocalHourAndDate,
} from "./assistant-recommendations";
import { AssistantMemoryEmptySurface } from "./onboarding-surfaces";

export type HomeMemorySummaryItem = {
  id: string;
  content: string;
  scope: string;
  category?: string;
  expires_at?: number;
};

export type ContextCardTab = "now" | "habits" | "episodes";

const DEFAULT_CATEGORY_BADGE: {
  labelKey: CopyKey;
  variant: "info" | "warning" | "violet" | "default";
} = { labelKey: "assistant.context.catFact", variant: "default" };

const CATEGORY_BADGES: Record<
  string,
  { labelKey: CopyKey; variant: "info" | "warning" | "violet" | "default" }
> = {
  preference: { labelKey: "assistant.context.catPref", variant: "info" },
  lesson: { labelKey: "assistant.context.catLesson", variant: "warning" },
  goal: { labelKey: "assistant.context.catGoal", variant: "violet" },
  context: { labelKey: "assistant.context.catContext", variant: "default" },
  fact: DEFAULT_CATEGORY_BADGE,
};

const QUICK_PROMPTS: {
  id: string;
  icon: typeof Sparkles;
  labelKey: CopyKey;
  promptKey: CopyKey;
}[] = [
  {
    id: "daily",
    icon: Sparkles,
    labelKey: "assistant.quick.c1",
    promptKey: "starter.card1.prompt",
  },
  {
    id: "work",
    icon: Wrench,
    labelKey: "assistant.quick.c2",
    promptKey: "starter.card2.prompt",
  },
  {
    id: "memory",
    icon: Brain,
    labelKey: "assistant.quick.c3",
    promptKey: "starter.card3.prompt",
  },
  {
    id: "continuity",
    icon: History,
    labelKey: "assistant.quick.c4",
    promptKey: "starter.card4.prompt",
  },
];

export function AssistantComposerToolbar({
  zh,
  creating,
  onTemporary,
  memoryEnabled,
  autoCaptureEnabled,
  staleCount,
}: {
  zh: boolean;
  creating: boolean;
  onTemporary: () => void;
  memoryEnabled: boolean;
  autoCaptureEnabled: boolean;
  staleCount: number;
}) {
  const memoryLabelKey: CopyKey = !memoryEnabled
    ? "assistant.home.memoryPaused"
    : !autoCaptureEnabled
      ? "assistant.home.capturePaused"
      : "assistant.home.memoryOn";

  return (
    <div
      data-testid="assistant-actions assistant-new"
      className="dm-assistant-actions dm-assistant-new justify-between gap-3 pt-1"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" asChild>
          <Link href="/workspace/chats/new">
            <MessageSquarePlus className="size-4" aria-hidden="true" />
            {dmCopy(zh, "workspace-assistant.start.a.new.topic.666fd8")}
          </Link>
        </Button>
        <Button
          loading={creating}
          variant="secondary"
          size="sm"
          type="button"
          onClick={onTemporary}
          disabled={creating}
        >
          <Shield className="size-4" aria-hidden="true" />
          {creating
            ? dmCopy(zh, "workspace-assistant.creating..978565")
            : dmCopy(zh, "workspace-assistant.temporary.chat.777201")}
        </Button>
      </div>

      <Button
        variant="ghost"
        size="sm"
        asChild
        data-testid="assistant-memory-pill"
        className="h-auto min-h-ds-control-sm px-2.5 py-1 text-body"
      >
        <Link href="/workspace/memory">
          <Brain className="size-4 shrink-0 text-link-deep" aria-hidden="true" />
          <span>{dmCopy(zh, memoryLabelKey)}</span>
          {staleCount > 0 && (
            <Badge variant="warning">
              {staleCount} {dmCopy(zh, "assistant.home.stalePill")}
            </Badge>
          )}
        </Link>
      </Button>
    </div>
  );
}

export function AssistantQuickPromptsStrip({
  zh,
  onSelectPrompt,
}: {
  zh: boolean;
  onSelectPrompt: (prompt: string) => void;
}) {
  return (
    <div
      data-testid="assistant-quick-chips"
      className="flex flex-wrap items-center gap-2"
    >
      <Text size="caption" tone="muted" className="shrink-0 pr-1">
        {dmCopy(zh, "assistant.quick.label")}
      </Text>
      {QUICK_PROMPTS.map(({ id, icon: Icon, labelKey, promptKey }) => (
        <Button
          key={id}
          type="button"
          size="sm"
          variant="secondary"
          className="rounded-ds-full"
          data-testid={`assistant-quick-${id}`}
          onClick={() => onSelectPrompt(dmCopy(zh, promptKey))}
        >
          <Icon className="size-3.5 shrink-0 text-body" aria-hidden="true" />
          <span>{dmCopy(zh, labelKey)}</span>
        </Button>
      ))}
    </div>
  );
}

const REC_ICONS: Record<RecommendationIconKey, typeof Sparkles> = {
  mail: Mail,
  coffee: Coffee,
  workout: Dumbbell,
  lesson: Lightbulb,
  work: Briefcase,
  goal: Target,
  sparkle: Sparkles,
  moon: Moon,
};

const REC_SOURCE_BADGE: Record<
  RecommendationSourceKind,
  { labelKey: CopyKey; variant: "info" | "warning" | "violet" | "default" }
> = {
  habit: { labelKey: "assistant.rec.sourceHabit", variant: "info" },
  lesson: { labelKey: "assistant.rec.sourceLesson", variant: "warning" },
  episode: { labelKey: "assistant.rec.sourceEpisode", variant: "violet" },
  rhythm: { labelKey: "assistant.rec.sourceRhythm", variant: "default" },
};

export function AssistantContextCard({
  zh,
  owner = "",
  timezone,
  memories,
  memoriesLoading,
  memoriesError,
  staleCount,
  episodes,
  episodesLoading,
  memoryEnabled,
  autoCaptureEnabled,
  historyBadge,
  onSelectPrompt,
}: {
  zh: boolean;
  owner?: string;
  timezone?: string;
  memories: HomeMemorySummaryItem[];
  memoriesLoading: boolean;
  memoriesError: boolean;
  staleCount: number;
  episodes: WorkEpisode[];
  episodesLoading: boolean;
  memoryEnabled: boolean;
  autoCaptureEnabled: boolean;
  historyBadge?: React.ReactNode;
  onSelectPrompt?: (prompt: string) => void;
}) {
  const [tab, setTab] = React.useState<ContextCardTab>("now");
  const [interacted, setInteracted] = React.useState(false);
  const [clock, setClock] = React.useState<{ hour: number; localDate: string }>(
    () => ({ hour: 14, localDate: "" }),
  );
  const [dismissedIds, setDismissedIds] = React.useState<string[]>([]);

  React.useEffect(() => {
    const resolved = resolveLocalHourAndDate(timezone);
    setClock(resolved);
    if (!owner || !resolved.localDate) {
      setDismissedIds([]);
      return;
    }
    try {
      const raw = localStorage.getItem(
        `deermate:rec-dismissed:${owner}:${resolved.localDate}`,
      );
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setDismissedIds(parsed.filter((v): v is string => typeof v === "string"));
          return;
        }
      }
    } catch {
      /* Storage access is optional. */
    }
    setDismissedIds([]);
  }, [owner, timezone]);

  function persistDismissed(nextIds: string[]) {
    setDismissedIds(nextIds);
    if (!owner || !clock.localDate) return;
    try {
      const key = `deermate:rec-dismissed:${owner}:${clock.localDate}`;
      if (nextIds.length === 0) {
        localStorage.removeItem(key);
      } else {
        localStorage.setItem(key, JSON.stringify(nextIds));
      }
    } catch {
      /* Storage access is optional. */
    }
  }

  function handleDismissRec(id: string) {
    if (dismissedIds.includes(id)) return;
    persistDismissed([...dismissedIds, id]);
  }

  const recommendations = React.useMemo(
    () =>
      buildAssistantRecommendations({
        zh,
        memories: memoriesError ? [] : memories,
        episodes,
        memoryEnabled,
        hour: clock.hour,
        dismissedIds,
      }),
    [zh, memories, memoriesError, episodes, memoryEnabled, clock.hour, dismissedIds],
  );

  return (
    <Card
      as="section"
      data-testid="assistant-context-card"
      className="grid gap-4 shadow-ds-level-1"
    >
      <SectionHeader
        icon={Sparkles}
        title={dmCopy(zh, "assistant.rec.title")}
        trailing={
          <Button variant="ghost" size="sm" asChild>
            <Link href="/workspace/memory">
              {dmCopy(zh, "workspace-assistant.about.you.38ca3c")}
            </Link>
          </Button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <MotionTabs
          label={dmCopy(zh, "assistant.rec.title")}
          idPrefix="dm-home-context-tab"
          panelId="dm-home-context-panel"
          value={tab}
          onChange={(next) => {
            setInteracted(true);
            setTab(next as ContextCardTab);
          }}
          items={[
            { id: "now", label: dmCopy(zh, "assistant.rec.tabNow") },
            { id: "habits", label: dmCopy(zh, "assistant.rec.tabHabits") },
            {
              id: "episodes",
              label: dmCopy(zh, "assistant.rec.tabEpisodes"),
            },
          ]}
        />
      </div>

      <div
        id="dm-home-context-panel"
        role="tabpanel"
        aria-labelledby={`dm-home-context-tab-${tab}`}
        key={tab}
        className={cn("grid gap-3", interacted && "dm-tab-panel-enter")}
      >
        {tab === "now" ? (
          <>
            {!memoryEnabled && (
              <div
                role="status"
                className="rounded-ds-md border border-hairline bg-canvas-soft px-3 py-2 text-caption text-body"
              >
                {dmCopy(zh, "assistant.rec.memoryPausedHint")}
              </div>
            )}

            {(memoriesLoading || episodesLoading) && recommendations.length === 0 ? (
              <Skeleton
                label={dmCopy(zh, "workspace-assistant.loading.memory..0539a4")}
              />
            ) : recommendations.length > 0 ? (
              <ul
                data-testid="assistant-recommendations"
                className="grid gap-2.5 m-0 p-0 list-none"
              >
                {recommendations.map((item) => {
                  const Icon = REC_ICONS[item.icon];
                  const sourceBadge = REC_SOURCE_BADGE[item.sourceKind];
                  return (
                    <li
                      key={item.id}
                      data-testid={`assistant-rec-item-${item.topic}`}
                      className="rounded-ds-md border border-hairline bg-canvas-soft p-3 grid gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Icon
                            className="size-3.5 shrink-0 text-link-deep"
                            aria-hidden="true"
                          />
                          <Badge variant={sourceBadge.variant}>
                            {dmCopy(zh, sourceBadge.labelKey)}
                          </Badge>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDismissRec(item.id)}
                        >
                          {dmCopy(zh, "assistant.rec.actSkip")}
                        </Button>
                      </div>

                      <div className="grid gap-1">
                        <Text
                          as="p"
                          size="sm"
                          tone="ink"
                          className="m-0 font-medium text-pretty"
                        >
                          {item.title}
                        </Text>
                        <Text
                          as="p"
                          size="caption"
                          tone="body"
                          className="m-0 text-pretty"
                        >
                          {item.description}
                        </Text>
                      </div>

                      {item.sourceQuote && (
                        <Text
                          as="p"
                          size="caption"
                          tone="body"
                          className="m-0 line-clamp-2 rounded-ds-sm border border-hairline bg-canvas px-2 py-1 text-pretty"
                        >
                          {dmCopy(zh, "assistant.rec.quoteLabel")}
                          {item.sourceQuote}
                        </Text>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {item.actionKind === "prefill" &&
                        item.prefillPrompt &&
                        onSelectPrompt ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              if (item.prefillPrompt) {
                                onSelectPrompt(item.prefillPrompt);
                              }
                            }}
                          >
                            {dmCopy(zh, "assistant.rec.actDraft")}
                          </Button>
                        ) : item.actionKind === "open_thread" && item.threadId ? (
                          <Button variant="secondary" size="sm" asChild>
                            <Link href={`/workspace/chats/${item.threadId}`}>
                              {dmCopy(zh, "assistant.context.openThread")}
                              <ArrowRight
                                className="size-3.5"
                                aria-hidden="true"
                              />
                            </Link>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => handleDismissRec(item.id)}
                          >
                            <CheckCircle2
                              className="size-3.5"
                              aria-hidden="true"
                            />
                            {dmCopy(zh, "assistant.rec.actDone")}
                          </Button>
                        )}

                        {item.actionKind !== "check_only" && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDismissRec(item.id)}
                          >
                            {dmCopy(zh, "assistant.rec.actDone")}
                          </Button>
                        )}

                        {item.sourceKind === "rhythm" &&
                          item.secondaryHabitPrompt &&
                          onSelectPrompt && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                if (item.secondaryHabitPrompt) {
                                  onSelectPrompt(item.secondaryHabitPrompt);
                                }
                              }}
                            >
                              {dmCopy(zh, "assistant.rec.actSaveHabit")}
                            </Button>
                          )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div
                data-testid="assistant-rec-all-done"
                className="grid gap-2 rounded-ds-md border border-hairline bg-canvas-soft p-4"
              >
                <Text size="sm" tone="ink" className="font-medium">
                  {dmCopy(zh, "assistant.rec.allDoneTitle")}
                </Text>
                <Text as="p" size="caption" tone="body" className="m-0">
                  {dmCopy(zh, "assistant.rec.allDoneDesc")}
                </Text>
                <div className="pt-1">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => persistDismissed([])}
                  >
                    {dmCopy(zh, "assistant.rec.restoreAll")}
                  </Button>
                </div>
              </div>
            )}

            {recommendations.length > 0 && dismissedIds.length > 0 && (
              <div
                data-testid="assistant-rec-handled-bar"
                className="flex flex-wrap items-center justify-between gap-2 px-1"
              >
                <Text size="caption" tone="muted">
                  {dismissedIds.length} {dmCopy(zh, "assistant.rec.handledCount")}
                </Text>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => persistDismissed([])}
                >
                  {dmCopy(zh, "assistant.rec.restoreAll")}
                </Button>
              </div>
            )}
          </>
        ) : tab === "habits" ? (
          <>
            {!autoCaptureEnabled && (
              <div
                role="status"
                className="rounded-ds-md border border-hairline bg-canvas-soft px-3 py-2 text-caption text-body"
              >
                {dmCopy(
                  zh,
                  "workspace-assistant.automatic.capture.is.paused.saved.facts.remain.m.6239a0",
                )}
              </div>
            )}
            {!memoryEnabled && (
              <div
                role="status"
                className="rounded-ds-md border border-hairline bg-canvas-soft px-3 py-2 text-caption text-body"
              >
                {dmCopy(
                  zh,
                  "workspace-assistant.saved.memory.is.currently.excluded.from.answers..93728e",
                )}
              </div>
            )}

            {memoriesLoading && (
              <Skeleton
                label={dmCopy(zh, "workspace-assistant.loading.memory..0539a4")}
              />
            )}

            {memoriesError ? (
              <Text as="p" size="sm" tone="body" className="m-0">
                {dmCopy(
                  zh,
                  "workspace-assistant.memory.is.temporarily.unavailable..1ecb30",
                )}
              </Text>
            ) : memories.length > 0 ? (
              <ul
                data-testid="assistant-memory-summary"
                className="grid gap-2.5 m-0 p-0 list-none"
              >
                {memories.map((item) => {
                  const badgeInfo =
                    CATEGORY_BADGES[item.category ?? ""] ??
                    DEFAULT_CATEGORY_BADGE;
                  return (
                    <li
                      key={item.id}
                      className="rounded-ds-md border border-hairline bg-canvas-soft p-3 grid gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          variant={badgeInfo.variant}
                          icon={item.category === "lesson" ? Lightbulb : undefined}
                        >
                          {dmCopy(zh, badgeInfo.labelKey)}
                        </Badge>
                      </div>
                      <Text
                        as="p"
                        size="sm"
                        tone="ink"
                        className="m-0 text-pretty break-words"
                      >
                        {item.content}
                      </Text>
                    </li>
                  );
                })}
              </ul>
            ) : (
              !memoriesLoading && <AssistantMemoryEmptySurface zh={zh} />
            )}
          </>
        ) : episodesLoading ? (
          <Skeleton
            label={dmCopy(zh, "workspace-assistant.loading.memory..0539a4")}
          />
        ) : episodes.length > 0 ? (
          <ul
            data-testid="assistant-episodes-summary"
            className="grid gap-2.5 m-0 p-0 list-none"
          >
            {episodes.map((ep) => (
              <li
                key={ep.id}
                className="rounded-ds-md border border-hairline bg-canvas-soft p-3 grid gap-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  {ep.project_label ? (
                    <Badge variant="default">{ep.project_label}</Badge>
                  ) : (
                    <span />
                  )}
                  <Badge
                    variant={
                      ep.validation_status === "passed" ? "success" : "default"
                    }
                    icon={
                      ep.validation_status === "passed"
                        ? CheckCircle2
                        : undefined
                    }
                  >
                    {dmCopy(
                      zh,
                      ep.validation_status === "passed"
                        ? "assistant.context.verified"
                        : "assistant.context.unverified",
                    )}
                  </Badge>
                </div>
                <Text
                  as="p"
                  size="sm"
                  tone="ink"
                  className="m-0 font-medium text-pretty"
                >
                  {ep.title}
                </Text>
                {ep.goal_summary && (
                  <Text
                    as="p"
                    size="caption"
                    tone="body"
                    className="m-0 line-clamp-2 text-pretty"
                  >
                    {ep.goal_summary}
                  </Text>
                )}
                {ep.thread_id && (
                  <div>
                    <Link
                      href={`/workspace/chats/${ep.thread_id}`}
                      className="inline-flex items-center gap-1 text-caption font-medium text-link-deep no-underline"
                    >
                      <span>{dmCopy(zh, "assistant.context.openThread")}</span>
                      <ArrowRight className="size-3" aria-hidden="true" />
                    </Link>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div
            data-testid="assistant-episodes-empty"
            className="grid gap-2 rounded-ds-md border border-hairline bg-canvas-soft p-4"
          >
            <Text size="sm" tone="ink" className="font-medium">
              {dmCopy(zh, "assistant.context.episodesEmptyTitle")}
            </Text>
            <Text as="p" size="caption" tone="body" className="m-0">
              {dmCopy(zh, "assistant.context.episodesEmptyDesc")}
            </Text>
            <div className="pt-1">
              <Button variant="secondary" size="sm" asChild>
                <Link href="/workspace/work">
                  {dmCopy(zh, "assistant.context.episodesCta")}
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        )}

        {(tab === "now" || tab === "habits") && staleCount > 0 && (
          <div
            data-testid="assistant-stale-banner"
            className="flex flex-wrap items-center justify-between gap-2 rounded-ds-md border border-warning bg-warning-soft px-3 py-2 text-caption text-warning-deep"
          >
            <span className="flex items-center gap-1.5 font-medium">
              <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
              <span>
                {staleCount} {dmCopy(zh, "assistant.context.staleBanner")}
              </span>
            </span>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/workspace/memory">
                {dmCopy(zh, "assistant.context.staleAction")}
              </Link>
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
        <div className="min-w-0">{historyBadge}</div>
        <Button variant="secondary" size="sm" asChild>
          <Link href="/workspace/memory">
            {dmCopy(zh, "assistant.context.manageCta")}
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </Card>
  );
}

export function AssistantSuggestionItemCard({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-ds-md border border-hairline bg-canvas-soft p-3 grid gap-2">
      {children}
    </div>
  );
}
