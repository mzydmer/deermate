"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ListChecks } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { dmCopy } from "@/components/deermate/i18n/copy";
import {
  Button,
  Card,
  ErrorBanner,
  Heading,
  RelativeTime,
  SectionHeader,
  Skeleton,
  Text,
} from "@/components/deermate/ui";
import { useSettingsDialog } from "@/components/workspace/settings";
import { useAuth } from "@/core/auth/AuthProvider";
import { useI18n } from "@/core/i18n/hooks";
import { useModels } from "@/core/models/hooks";

import { GoalSuggestions } from "./goal-suggestions";
import {
  type StaleMemoryPage,
  useProfile,
  type WorkEpisodesPage,
} from "./memory/model";
import {
  AssistantComposerToolbar,
  AssistantContextCard,
  AssistantQuickPromptsStrip,
} from "./patterns/assistant-home-surfaces";
import { FocusRow } from "./patterns/focus-row";
import {
  AssistantStarterPromptsCard,
  WorkspaceOnboardingCard,
} from "./patterns/onboarding-surfaces";
import { AppShell, TopBar } from "./patterns/shell";
import { PersonalGreeting, PersonalMemoryPanel } from "./personal-memory";
import { SecretaryConversation } from "./secretary-conversation";
import { workspaceAPI } from "./workspace-api";
import { HistoryProgress } from "./workspace-memory";

type Focus = {
  id: string;
  kind: string;
  title: string;
  thread_id?: string;
  work_id?: string;
  seen: boolean;
  reason: string;
  evidence: {
    version: string;
    kind?: string;
    status: string;
    verified: boolean;
    validation_failed: boolean;
    stale: boolean;
    tracking_degraded: boolean;
    occurred_at: string;
    checked_at: number;
  };
};
type Snapshot = {
  checked_at: number;
  profile: {
    memory_enabled: boolean;
    auto_capture_enabled: boolean;
    timezone: string;
  };
  items: Focus[];
};
type MemorySummary = {
  items: {
    id: string;
    content: string;
    scope: string;
    category?: string;
    expires_at?: number;
  }[];
};
type FocusFilter = "all" | "reply" | "work";

export function WorkspaceHeader({ title, zh }: { title: string; zh: boolean }) {
  return <TopBar title={title} zh={zh} />;
}

export function WorkspaceAssistant() {
  const { user } = useAuth();
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const router = useRouter();
  const { openSettings } = useSettingsDialog();
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [focusOpen, setFocusOpen] = useState(true);
  const [focusFilter, setFocusFilter] = useState<FocusFilter>("all");
  const [onboardingCollapsed, setOnboardingCollapsed] = useState(false);
  const [starterDraft, setStarterDraft] = useState<{
    text: string;
    nonce: number;
  } | null>(null);
  const owner = user?.id ?? "";
  const isAdmin = user?.system_role === "admin";
  useEffect(() => {
    if (window.matchMedia("(width < 600px)").matches) setFocusOpen(false);
  }, []);
  useEffect(() => {
    if (!owner) return;
    try {
      setOnboardingCollapsed(
        localStorage.getItem(`deermate:onboarding-collapsed:${owner}`) === "1",
      );
    } catch {
      /* Storage access is optional. */
    }
  }, [owner]);
  const temporaryIntent = useRef<string | null>(null);
  const modelsQuery = useModels({ enabled: Boolean(owner && isAdmin) });
  const snapshot = useQuery({
    queryKey: ["workspace-snapshot", owner],
    queryFn: () => workspaceAPI<Snapshot>(owner, "workspace-snapshot"),
    enabled: !!owner,
    refetchInterval: 30000,
    retry: 1,
  });
  const memory = useQuery({
    queryKey: ["workspace-memory-summary", owner],
    queryFn: () => workspaceAPI<MemorySummary>(owner, "memories"),
    enabled: !!owner,
    refetchInterval: 10000,
    retry: 1,
    gcTime: 0,
  });
  const profileQuery = useProfile(owner);
  const staleQuery = useQuery({
    queryKey: ["workspace-memory-stale", owner],
    queryFn: () => workspaceAPI<StaleMemoryPage>(owner, "memory/stale"),
    enabled: !!owner,
    refetchInterval: 30000,
    retry: 1,
    gcTime: 0,
  });
  const episodesQuery = useQuery({
    queryKey: ["workspace-memory-episodes", owner],
    queryFn: () =>
      workspaceAPI<WorkEpisodesPage>(owner, "memory/episodes?limit=3"),
    enabled: !!owner,
    refetchInterval: 30000,
    retry: 1,
    gcTime: 0,
  });
  async function feedback(item: Focus, action: string) {
    try {
      await workspaceAPI(owner, "workspace-feedback", {
        method: "POST",
        body: JSON.stringify({
          id: item.id,
          version: item.evidence.version,
          action,
        }),
      });
      await snapshot.refetch();
    } catch {
      setError(
        dmCopy(
          zh,
          "workspace-assistant.this.change.was.not.saved.try.again..aee450",
        ),
      );
    }
  }
  async function temporary() {
    if (creating) return;
    setCreating(true);
    setError("");
    try {
      const key = `deermate:temporary-pending:${owner}`;
      if (!temporaryIntent.current) {
        const prior = sessionStorage.getItem(key);
        temporaryIntent.current =
          prior && /^[a-f0-9-]{36}$/.test(prior) ? prior : crypto.randomUUID();
      }
      sessionStorage.setItem(key, temporaryIntent.current);
      if (sessionStorage.getItem(key) !== temporaryIntent.current)
        throw new Error("journal");
      const v = await workspaceAPI<{ thread_id: string }>(
        owner,
        "temporary-topics",
        {
          method: "POST",
          body: JSON.stringify({ operation_id: temporaryIntent.current }),
        },
      );
      try {
        sessionStorage.removeItem(key);
      } catch {
        /* Creation was acknowledged. */
      }
      router.push(`/workspace/chats/${v.thread_id}`);
    } catch {
      setError(
        dmCopy(
          zh,
          "workspace-assistant.creation.is.unconfirmed.retry.to.reconcile.the.s.9d1c47",
        ),
      );
    } finally {
      setCreating(false);
    }
  }
  if (!user) return null;
  const memories = memory.isError
    ? []
    : (memory.data?.items
        .filter((v) => !v.expires_at || v.expires_at > Date.now() / 1000)
        .slice(0, 4) ?? []);
  const staleCount = staleQuery.isError
    ? 0
    : (staleQuery.data?.stale_candidates.length ?? 0);
  const episodes = episodesQuery.isError
    ? []
    : (episodesQuery.data?.items.slice(0, 3) ?? []);
  const memoryEnabled =
    profileQuery.data?.memory_enabled ??
    snapshot.data?.profile.memory_enabled ??
    true;
  const autoCaptureEnabled =
    profileQuery.data?.auto_capture_enabled ??
    snapshot.data?.profile.auto_capture_enabled ??
    true;
  const focusItems = snapshot.data?.items ?? [];
  const hasFocus = focusItems.length > 0;
  const filteredFocusItems = focusItems.filter((item) => {
    if (focusFilter === "reply") {
      return item.evidence.status === "input_required";
    }
    if (focusFilter === "work") {
      return (
        item.kind === "work" || item.evidence.status !== "input_required"
      );
    }
    return true;
  });
  const modelsReady = !modelsQuery.isLoading && !modelsQuery.error;
  const modelsCount = modelsQuery.models.length;
  const showOnboarding =
    isAdmin &&
    modelsReady &&
    (modelsCount === 0 || (!snapshot.isLoading && !hasFocus && !memories.length));
  function toggleOnboarding() {
    const next = !onboardingCollapsed;
    setOnboardingCollapsed(next);
    try {
      if (next) {
        localStorage.setItem(`deermate:onboarding-collapsed:${owner}`, "1");
      } else {
        localStorage.removeItem(`deermate:onboarding-collapsed:${owner}`);
      }
    } catch {
      /* Storage access is optional. */
    }
  }
  return (
    <AppShell data-testid="desk assistant">
      <WorkspaceHeader
        title={dmCopy(zh, "workspace-assistant.assistant.e7461b")}
        zh={zh}
      />
      <main data-testid="assistant-grid" className="dm-assistant-grid">
        <div data-testid="assistant-main" className="dm-assistant-main">
          <section
            data-testid="assistant-greeting"
            className="dm-assistant-greeting"
          >
            <PersonalGreeting userId={owner} zh={zh} />
            <p>
              {hasFocus
                ? dmCopy(zh, "assistant.home.subtitleActive")
                : isAdmin && modelsReady && modelsCount === 0
                  ? dmCopy(zh, "assistant.home.subtitleFresh")
                  : dmCopy(
                      zh,
                      "workspace-assistant.tell.me.what.is.on.your.mind..7bf0dd",
                    )}
            </p>
          </section>
          {user.system_role === "admin" ? (
            <SecretaryConversation
              userId={owner}
              zh={zh}
              starterDraft={starterDraft}
              hasFocusItems={hasFocus}
            />
          ) : (
            <p>
              {dmCopy(
                zh,
                "workspace-assistant.open.your.own.chats.execution.requires.administr.34f1d3",
              )}
            </p>
          )}
          <AssistantComposerToolbar
            zh={zh}
            creating={creating}
            onTemporary={() => void temporary()}
            memoryEnabled={memoryEnabled}
            autoCaptureEnabled={autoCaptureEnabled}
            staleCount={staleCount}
          />
          {error && <ErrorBanner role="alert">{error}</ErrorBanner>}
          {isAdmin &&
            !snapshot.isLoading &&
            !snapshot.isError &&
            (!hasFocus ? (
              <AssistantStarterPromptsCard
                zh={zh}
                onSelectPrompt={(prompt) =>
                  setStarterDraft((prev) => ({
                    text: prompt,
                    nonce: (prev?.nonce ?? 0) + 1,
                  }))
                }
              />
            ) : (
              <AssistantQuickPromptsStrip
                zh={zh}
                onSelectPrompt={(prompt) =>
                  setStarterDraft((prev) => ({
                    text: prompt,
                    nonce: (prev?.nonce ?? 0) + 1,
                  }))
                }
              />
            ))}
          {showOnboarding && (
            <WorkspaceOnboardingCard
              zh={zh}
              modelsCount={modelsCount}
              hasMemories={memories.length > 0}
              collapsed={onboardingCollapsed}
              onToggleCollapsed={toggleOnboarding}
              onOpenModels={() => openSettings("models")}
            />
          )}
          {snapshot.isLoading && (
            <Skeleton
              label={dmCopy(
                zh,
                "workspace-assistant.checking.recent.work..19d2de",
              )}
            />
          )}
          {snapshot.isError && (
            <ErrorBanner
              onRetry={() => void snapshot.refetch()}
              retryLabel={dmCopy(zh, "common.retry")}
            >
              {dmCopy(
                zh,
                "workspace-assistant.recent.updates.are.unavailable.you.can.still.cha.fd7aa3",
              )}
            </ErrorBanner>
          )}
          {hasFocus && (
            <Card
              as="section"
              data-testid="assistant-focus"
              className="dm-assistant-focus"
              aria-labelledby="dm-focus-title"
            >
              <SectionHeader
                icon={ListChecks}
                title={
                  <span id="dm-focus-title">
                    {dmCopy(zh, "assistant.focus.title")} · {focusItems.length}
                  </span>
                }
                trailing={
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-expanded={focusOpen}
                      aria-controls="dm-focus-items"
                      onClick={() => setFocusOpen(!focusOpen)}
                    >
                      {focusOpen
                        ? dmCopy(zh, "workspace-assistant.hide.0be8b8")
                        : dmCopy(zh, "workspace-assistant.show.f2c46b")}
                    </Button>
                    <Button variant="ghost" size="sm" asChild>
                      <Link href="/workspace/work">
                        {dmCopy(zh, "workspace-assistant.all.work.e11d75")}
                        <ArrowRight className="size-4" />
                      </Link>
                    </Button>
                  </div>
                }
              />
              {focusOpen && (
                <>
                  {focusItems.length > 1 && (
                    <div
                      data-testid="assistant-focus-filters"
                      className="flex flex-wrap items-center gap-2"
                    >
                      {(
                        [
                          ["all", "assistant.focus.filterAll"],
                          ["reply", "assistant.focus.filterReply"],
                          ["work", "assistant.focus.filterWork"],
                        ] as const
                      ).map(([key, labelKey]) => (
                        <Button
                          key={key}
                          type="button"
                          size="sm"
                          variant={
                            focusFilter === key ? "primary" : "secondary"
                          }
                          aria-pressed={focusFilter === key}
                          onClick={() => setFocusFilter(key)}
                        >
                          {dmCopy(zh, labelKey)}
                        </Button>
                      ))}
                    </div>
                  )}
                  {filteredFocusItems.length > 0 ? (
                    <ul data-testid="focus-items" id="dm-focus-items">
                      {filteredFocusItems.slice(0, 5).map((item) => (
                        <FocusRow
                          key={item.id}
                          title={
                            item.title ||
                            dmCopy(
                              zh,
                              "workspace-assistant.untitled.work.7bd514",
                            )
                          }
                          domain={
                            item.evidence.stale ||
                            item.evidence.tracking_degraded
                              ? "connection"
                              : item.evidence.validation_failed ||
                                  item.evidence.verified
                                ? "validation"
                                : item.kind === "work"
                                  ? "continuous"
                                  : item.evidence.kind === "conversation"
                                    ? "conversation"
                                    : "execution"
                          }
                          status={
                            item.evidence.stale ||
                            item.evidence.tracking_degraded
                              ? "offline"
                              : item.evidence.validation_failed
                                ? "failed"
                                : item.evidence.verified
                                  ? "passed"
                                  : item.evidence.kind === "conversation"
                                    ? "recorded"
                                    : item.evidence.status === "completed"
                                      ? "completed_unverified"
                                      : item.evidence.status
                          }
                          meta={
                            <RelativeTime
                              value={item.evidence.occurred_at}
                              timezone={snapshot.data?.profile.timezone}
                              locale={locale}
                            />
                          }
                          action={
                            <Button asChild variant="secondary" size="sm">
                              <Link
                                href={
                                  item.kind === "work"
                                    ? `/workspace/work#${item.work_id}`
                                    : `/workspace/chats/${item.thread_id}`
                                }
                                onClick={() => void feedback(item, "seen")}
                              >
                                {item.kind === "work"
                                  ? dmCopy(
                                      zh,
                                      "workspace-assistant.view.work.c69e77",
                                    )
                                  : dmCopy(
                                      zh,
                                      "workspace-assistant.continue.chat.635c96",
                                    )}
                                <ArrowRight className="size-4" />
                              </Link>
                            </Button>
                          }
                          menuLabel={dmCopy(zh, "common.more")}
                          menu={[
                            {
                              label: dmCopy(
                                zh,
                                "workspace-assistant.later.today.64be31",
                              ),
                              action: () => void feedback(item, "snooze_today"),
                            },
                            {
                              label: dmCopy(
                                zh,
                                "workspace-assistant.stop.reminding.me.7e982e",
                              ),
                              action: () => void feedback(item, "dismiss"),
                            },
                          ]}
                        />
                      ))}
                    </ul>
                  ) : (
                    <div data-testid="assistant-focus-empty">
                      <Text as="p" size="sm" tone="muted" className="">
                        {dmCopy(zh, "assistant.focus.emptyFilter")}
                      </Text>
                    </div>
                  )}
                </>
              )}
            </Card>
          )}
        </div>
        <aside data-testid="assistant-aside" className="dm-assistant-aside">
          <AssistantContextCard
            zh={zh}
            owner={owner}
            timezone={profileQuery.data?.timezone ?? snapshot.data?.profile.timezone}
            memories={memories}
            memoriesLoading={memory.isLoading}
            memoriesError={memory.isError}
            staleCount={staleCount}
            episodes={episodes}
            episodesLoading={episodesQuery.isLoading}
            memoryEnabled={memoryEnabled}
            autoCaptureEnabled={autoCaptureEnabled}
            historyBadge={<HistoryProgress userId={owner} zh={zh} compact />}
            onSelectPrompt={(prompt) =>
              setStarterDraft((prev) => ({
                text: prompt,
                nonce: (prev?.nonce ?? 0) + 1,
              }))
            }
          />
          {user.system_role === "admin" && (
            <GoalSuggestions userId={owner} zh={zh} />
          )}
        </aside>
      </main>
    </AppShell>
  );
}

export function WorkspaceMemory() {
  const { user } = useAuth();
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  return user ? (
    <AppShell data-testid="desk assistant">
      <WorkspaceHeader
        title={dmCopy(zh, "workspace-assistant.about.you.38ca3c")}
        zh={zh}
      />
      <main
        data-testid="assistant-memory-page"
        className="dm-assistant-memory-page"
      >
        <Heading level={1}>
          {dmCopy(zh, "workspace-assistant.about.you.38ca3c")}
        </Heading>
        <Text as="p" tone="muted" className="">
          {dmCopy(
            zh,
            "workspace-assistant.preferences.goals.and.requirements.you.shared.co.03a477",
          )}
        </Text>
        <HistoryProgress userId={user.id} zh={zh} />
        <PersonalMemoryPanel userId={user.id} zh={zh} embedded />
      </main>
    </AppShell>
  ) : null;
}
