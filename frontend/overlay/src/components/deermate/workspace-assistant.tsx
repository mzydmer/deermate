"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clock, MessageSquarePlus, Shield } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { dmCopy, dmFormat } from "@/components/deermate/i18n/copy";
import {
  Button,
  Disclosure,
  DisclosureTrigger,
  ErrorBanner,
  Heading,
  MessageBody,
  Text,
} from "@/components/deermate/ui";
import { useSettingsDialog } from "@/components/workspace/settings";
import { useAuth } from "@/core/auth/AuthProvider";
import { useI18n } from "@/core/i18n/hooks";
import { useModels } from "@/core/models/hooks";

import {
  mateAPI,
  resolveShortcutAction,
  type AttentionQueueItem,
  type DelegationItem,
} from "./mate/model";
import { ApprovalDetailDialog } from "./patterns/approval-card";
import {
  MateComposer,
  MateHomeFrame,
  MateHomeHeader,
  MateLiveBoard,
  MateUndoBar,
  type PendingUndoState,
} from "./patterns/mate-board-surfaces";
import {
  MateCommandPalette,
  MateShortcutsDialog,
} from "./patterns/mate-command-palette";
import { MateSplitDelegation } from "./patterns/mate-delegation-surfaces";
import {
  MateCodeDeliverable,
  MateDecisionActionCard,
  MateDecisionDeliverable,
} from "./patterns/mate-deliverable-surfaces";
import { MateDetailDrawer } from "./patterns/mate-detail-drawer";
import { WorkspaceOnboardingCard } from "./patterns/onboarding-surfaces";
import { AppShell, TopBar } from "./patterns/shell";
import { PersonalGreeting, PersonalMemoryPanel } from "./personal-memory";
import {
  decisionTargetSummary,
  policyAPI,
  type PolicyDecision,
} from "./policy/model";
import { triggersAPI, type TriggerRecord } from "./triggers/model";
import { formatRelativeFire } from "./triggers/schedule";
import { workspaceAPI } from "./workspace-api";
import { HistoryProgress } from "./workspace-memory";

type Snapshot = {
  checked_at: number;
  profile: {
    memory_enabled: boolean;
    auto_capture_enabled: boolean;
    timezone: string;
  };
  upcoming_triggers?: TriggerRecord[];
};

type RouterMessageItem = {
  id: string;
  state: string;
  data: {
    text?: string;
    reply?: string;
    origin?: string;
  };
};

type RouterView = {
  items: RouterMessageItem[];
};

type ScheduledUndoAction = {
  state: PendingUndoState;
  commit: () => void;
  rollback?: () => void;
};

export function WorkspaceHeader({ title, zh }: { title: string; zh: boolean }) {
  return <TopBar title={title} zh={zh} />;
}

export function WorkspaceAssistant() {
  const { user } = useAuth();
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const router = useRouter();
  const qc = useQueryClient();
  const { openSettings } = useSettingsDialog();
  const { resolvedTheme, setTheme } = useTheme();

  const owner = user?.id ?? "";
  const isAdmin = user?.system_role === "admin";
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const temporaryIntent = useRef<string | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const undoTickRef = useRef<number | null>(null);
  const prevQueueCountRef = useRef<number | null>(null);

  const [draftInput, setDraftInput] = useState("");
  const [splitItem, setSplitItem] = useState<DelegationItem | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitError, setSplitError] = useState("");
  const [drawerItemId, setDrawerItemId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [inspectDecision, setInspectDecision] =
    useState<PolicyDecision | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [focusedCardId, setFocusedCardId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [creatingTemp, setCreatingTemp] = useState(false);
  const [tempError, setTempError] = useState("");
  const [onboardingCollapsed, setOnboardingCollapsed] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [pendingUndo, setPendingUndo] = useState<ScheduledUndoAction | null>(
    null,
  );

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

  const invalidateAll = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["deermate", "items", owner] });
    void qc.invalidateQueries({
      queryKey: ["deermate", "attention-queue", owner],
    });
    void qc.invalidateQueries({ queryKey: ["deermate", "inbox", owner] });
    void qc.invalidateQueries({ queryKey: ["deermate", "policy-decisions"] });
    void qc.invalidateQueries({ queryKey: ["workspace-snapshot", owner] });
  }, [owner, qc]);

  const modelsQuery = useModels({ enabled: Boolean(owner && isAdmin) });
  const snapshot = useQuery({
    queryKey: ["workspace-snapshot", owner],
    queryFn: () => workspaceAPI<Snapshot>(owner, "workspace-snapshot"),
    enabled: Boolean(owner),
    refetchInterval: 30_000,
    retry: 1,
  });
  const itemsQuery = useQuery({
    queryKey: ["deermate", "items", owner],
    queryFn: () => mateAPI.listItems(owner),
    enabled: Boolean(owner),
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });
  const queueQuery = useQuery({
    queryKey: ["deermate", "attention-queue", owner],
    queryFn: () => mateAPI.listAttentionQueue(owner),
    enabled: Boolean(owner),
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });
  const routerQuery = useQuery({
    queryKey: ["continuous", owner, "router"],
    queryFn: () => workspaceAPI<RouterView>(owner, "router"),
    enabled: Boolean(owner && isAdmin),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    retry: false,
  });

  const items = useMemo(
    () => itemsQuery.data?.items ?? [],
    [itemsQuery.data?.items],
  );
  const endedCount = itemsQuery.data?.ended_count ?? 0;
  const attentionQueue = useMemo(
    () => queueQuery.data?.items ?? [],
    [queueQuery.data?.items],
  );
  const quarantined = Boolean(
    Boolean(itemsQuery.data?.quarantined) || Boolean(queueQuery.data?.quarantined),
  );
  const timezone =
    queueQuery.data?.timezone ?? snapshot.data?.profile.timezone ?? "UTC";

  const activeItem = useMemo(
    () => items.find((i) => i.id === drawerItemId) ?? null,
    [drawerItemId, items],
  );

  // Track attention queue changes for polite screen-reader announcement.
  useEffect(() => {
    if (queueQuery.isLoading) return;
    const prev = prevQueueCountRef.current;
    prevQueueCountRef.current = attentionQueue.length;
    if (prev !== null && attentionQueue.length > prev) {
      setAnnouncement(
        dmFormat(zh, "mate.board.summary", {
          needs: attentionQueue.length,
          active: items.filter(
            (i) => i.item_state === "running" || i.item_state === "preparing",
          ).length,
          delivered: items.filter((i) => i.item_state === "delivered").length,
        }),
      );
    }
  }, [attentionQueue.length, items, queueQuery.isLoading, zh]);

  const clearUndoTimers = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    if (undoTickRef.current !== null) {
      window.clearInterval(undoTickRef.current);
      undoTickRef.current = null;
    }
  }, []);

  useEffect(() => () => clearUndoTimers(), [clearUndoTimers]);

  const startUndoWindow = useCallback(
    (
      kind: PendingUndoState["kind"],
      label: string,
      commit: () => void,
      rollback?: () => void,
    ) => {
      clearUndoTimers();
      setPendingUndo({
        state: {
          id: `${kind}-${Date.now()}`,
          label,
          remainingSec: 5,
          kind,
        },
        commit,
        rollback,
      });
      undoTickRef.current = window.setInterval(() => {
        setPendingUndo((prev) => {
          if (!prev) return null;
          const next = Math.max(0, prev.state.remainingSec - 1);
          return {
            ...prev,
            state: { ...prev.state, remainingSec: next },
          };
        });
      }, 1000);
      undoTimerRef.current = window.setTimeout(() => {
        clearUndoTimers();
        setPendingUndo(null);
        commit();
      }, 5000);
    },
    [clearUndoTimers],
  );

  const handleCancelUndo = useCallback(() => {
    clearUndoTimers();
    const current = pendingUndo;
    setPendingUndo(null);
    if (current?.rollback) {
      current.rollback();
    } else {
      setAnnouncement(dmCopy(zh, "mate.board.undoCancelled"));
    }
  }, [clearUndoTimers, pendingUndo, zh]);

  const draftMutation = useMutation({
    mutationFn: (goal: string) =>
      mateAPI.createDraft(owner, {
        goal,
        operation_id: `draft_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`,
      }),
    onSuccess: (res) => {
      setDraftInput("");
      setSplitError("");
      setSplitItem(res.item);
      setSplitOpen(true);
      invalidateAll();
    },
    onError: () => setSplitError(dmCopy(zh, "mate.split.saveFailed")),
  });

  const patchBriefMutation = useMutation({
    mutationFn: (args: {
      id: string;
      expected_revision: number;
      patch: Omit<Parameters<typeof mateAPI.updateBrief>[2], "expected_revision">;
    }) =>
      mateAPI.updateBrief(owner, args.id, {
        ...args.patch,
        expected_revision: args.expected_revision,
      }),
    onSuccess: (res) => {
      setSplitError("");
      setSplitItem(res.item);
      invalidateAll();
    },
    onError: () => setSplitError(dmCopy(zh, "mate.split.saveFailed")),
  });

  const confirmMutation = useMutation({
    mutationFn: (it: DelegationItem) =>
      mateAPI.confirmItem(owner, it.id, {
        operation_id: `cfm_${it.id}`,
        expected_revision: it.revision,
      }),
    onSuccess: (res) => {
      setSplitError("");
      setSplitOpen(false);
      setSplitItem(null);
      setFocusedCardId(res.item.id);
      setAnnouncement(dmCopy(zh, "mate.board.createdToast"));
      invalidateAll();
    },
    onError: () => {
      if (splitItem) {
        void mateAPI.getItem(owner, splitItem.id).then((res) => {
          setSplitItem(res.item);
        });
      }
      setSplitError(dmCopy(zh, "mate.split.saveFailed"));
    },
  });

  const abandonMutation = useMutation({
    mutationFn: (it: DelegationItem) =>
      mateAPI.abandonItem(owner, it.id, {
        operation_id: `abn_${it.id}`,
        expected_revision: it.revision,
      }),
    onSuccess: () => {
      setSplitOpen(false);
      setSplitItem(null);
      invalidateAll();
    },
  });

  const stopMutation = useMutation({
    mutationFn: (itemId: string) =>
      mateAPI.stopItem(owner, itemId, {
        operation_id: `stp_${itemId}`,
      }),
    onSuccess: () => {
      setAnnouncement(dmCopy(zh, "mate.drawer.stoppingTitle"));
      invalidateAll();
    },
  });

  const recoverMutation = useMutation({
    mutationFn: (args: {
      itemId: string;
      stepId: string;
      action:
        | "wait_device"
        | "fallback_research"
        | "skip_step"
        | "reconcile_done"
        | "reconcile_retry";
    }) =>
      mateAPI.recoverStep(owner, args.itemId, args.stepId, {
        action: args.action,
        operation_id: `rec_${args.stepId}_${args.action}`,
      }),
    onSuccess: invalidateAll,
  });

  const chooseMutation = useMutation({
    mutationFn: (args: { itemId: string; decId: string; key: string }) =>
      mateAPI.chooseDecision(owner, args.itemId, args.decId, {
        choice_key: args.key,
        operation_id: `ch_${args.decId}_${args.key}_${Date.now()}`,
      }),
    onSuccess: invalidateAll,
  });

  const holdMutation = useMutation({
    mutationFn: (args: { itemId: string; decId: string }) =>
      mateAPI.holdDecision(owner, args.itemId, args.decId, {}),
    onSuccess: invalidateAll,
  });

  const deadlineMutation = useMutation({
    mutationFn: (args: { itemId: string; decId: string; timeoutSec: number }) =>
      mateAPI.updateDecisionDeadline(owner, args.itemId, args.decId, {
        timeout_sec: args.timeoutSec,
      }),
    onSuccess: invalidateAll,
  });

  const reviseMutation = useMutation({
    mutationFn: (itemId: string) =>
      mateAPI.reviseItem(owner, itemId, {
        operation_id: `rev_${itemId}_${Date.now()}`,
      }),
    onSuccess: (res) => {
      setDrawerOpen(false);
      setSplitError("");
      setSplitItem(res.item);
      setSplitOpen(true);
      invalidateAll();
    },
  });

  const remindMutation = useMutation({
    mutationFn: (item: DelegationItem) => {
      const d = new Date();
      d.setDate(d.getDate() + 7);
      d.setHours(9, 0, 0, 0);
      return triggersAPI.create(owner, {
        title: item.title,
        prompt: item.delivery.conclusion ?? item.goal,
        kind: "reminder_only",
        schedule_type: "one_off",
        fire_at: Math.floor(d.getTime() / 1000),
        timezone,
      });
    },
    onSuccess: () => {
      setAnnouncement(dmCopy(zh, "mate.deliver.remindedToast"));
      invalidateAll();
    },
    onError: () => setAnnouncement(dmCopy(zh, "mate.deliver.remindError")),
  });

  const adoptMutation = useMutation({
    mutationFn: (itemId: string) => mateAPI.adoptItem(owner, itemId),
    onSuccess: (_res, itemId) => {
      invalidateAll();
      startUndoWindow(
        "adopt",
        dmCopy(zh, "mate.board.undoAdopted"),
        () => {
          /* Adoption already saved locally; closing bar keeps it ended. */
        },
        () => {
          void mateAPI.unadoptItem(owner, itemId).then(() => {
            setAnnouncement(dmCopy(zh, "mate.board.undoUnadopted"));
            invalidateAll();
          });
        },
      );
    },
  });

  // Outbound approve/reject MUST wait for the 5-second undo window before sending.
  const queuePolicyAction = useCallback(
    (decision: PolicyDecision, action: "approve" | "deny") => {
      const target = decision.intent.title ?? decisionTargetSummary(decision);
      const label = dmFormat(
        zh,
        action === "approve"
          ? "mate.board.undoPendingApprove"
          : "mate.board.undoPendingReject",
        { sec: 5, target },
      );
      startUndoWindow(
        action === "approve" ? "approve" : "reject",
        label,
        () => {
          void policyAPI
            .decide(owner, decision.operation_id, {
              action,
              expected_revision: decision.revision,
            })
            .then(() => invalidateAll())
            .catch(() => setAnnouncement(dmCopy(zh, "approval.actionError")));
        },
      );
    },
    [invalidateAll, owner, startUndoWindow, zh],
  );

  // Listen to TopBar palette/shortcuts buttons and global keyboard shortcuts.
  const cardOrder = useMemo(() => {
    const queueIds = attentionQueue.map((q) => q.item_id ?? q.id);
    const activeIds = items
      .filter((i) => i.item_state === "running" || i.item_state === "preparing")
      .map((i) => i.id);
    const deliveredIds = items
      .filter((i) => i.item_state === "delivered")
      .map((i) => i.id);
    return Array.from(new Set([...queueIds, ...activeIds, ...deliveredIds]));
  }, [attentionQueue, items]);

  useEffect(() => {
    const openPal = () => setPaletteOpen(true);
    const openHelp = () => setShortcutsOpen(true);
    window.addEventListener("deermate:open-palette", openPal);
    window.addEventListener("deermate:open-shortcuts", openHelp);
    return () => {
      window.removeEventListener("deermate:open-palette", openPal);
      window.removeEventListener("deermate:open-shortcuts", openHelp);
    };
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const isTyping =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        Boolean((e.target as HTMLElement | null)?.isContentEditable);
      const pendingDecision = activeItem?.decisions.find(
        (d) => d.state === "pending" && d.kind === "choice",
      );
      const action = resolveShortcutAction(e, {
        isTyping,
        paletteOpen,
        splitOpen,
        drawerOpen,
        shortcutsOpen,
        drawerHasDecision: Boolean(pendingDecision),
      });
      if (!action) return;
      switch (action.type) {
        case "open_palette":
          e.preventDefault();
          setPaletteOpen((v) => !v);
          break;
        case "focus_composer":
          e.preventDefault();
          composerRef.current?.focus();
          break;
        case "move_focus": {
          if (!cardOrder.length) return;
          e.preventDefault();
          const cur = focusedCardId ? cardOrder.indexOf(focusedCardId) : -1;
          const next =
            (cur + action.delta + cardOrder.length) % cardOrder.length;
          setFocusedCardId(cardOrder[next] ?? null);
          break;
        }
        case "open_focused": {
          if (!focusedCardId) return;
          e.preventDefault();
          const match = items.find((i) => i.id === focusedCardId);
          if (match) {
            setDrawerItemId(match.id);
            setDrawerOpen(true);
          }
          break;
        }
        case "choose_option": {
          const opt = pendingDecision?.options[action.optionIndex];
          if (activeItem && pendingDecision && opt && isAdmin && !quarantined) {
            e.preventDefault();
            chooseMutation.mutate({
              itemId: activeItem.id,
              decId: pendingDecision.id,
              key: opt.key,
            });
          }
          break;
        }
        case "confirm_brief":
          if (splitOpen && splitItem && !confirmMutation.isPending) {
            e.preventDefault();
            confirmMutation.mutate(splitItem);
          }
          break;
        case "open_shortcuts":
          e.preventDefault();
          setShortcutsOpen(true);
          break;
        case "close_overlay":
          if (paletteOpen) setPaletteOpen(false);
          else if (shortcutsOpen) setShortcutsOpen(false);
          else if (drawerOpen) setDrawerOpen(false);
          else if (splitOpen) setSplitOpen(false);
          break;
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeItem,
    cardOrder,
    chooseMutation,
    confirmMutation,
    drawerOpen,
    focusedCardId,
    isAdmin,
    items,
    paletteOpen,
    quarantined,
    shortcutsOpen,
    splitItem,
    splitOpen,
  ]);

  async function temporary() {
    if (creatingTemp) return;
    setCreatingTemp(true);
    setTempError("");
    try {
      const key = `deermate:temporary-pending:${owner}`;
      if (!temporaryIntent.current) {
        const prior = sessionStorage.getItem(key);
        temporaryIntent.current =
          prior && /^[a-f0-9-]{36}$/.test(prior) ? prior : crypto.randomUUID();
      }
      sessionStorage.setItem(key, temporaryIntent.current);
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
        /* Creation acknowledged. */
      }
      router.push(`/workspace/chats/${v.thread_id}`);
    } catch {
      setTempError(
        dmCopy(
          zh,
          "workspace-assistant.creation.is.unconfirmed.retry.to.reconcile.the.s.9d1c47",
        ),
      );
    } finally {
      setCreatingTemp(false);
    }
  }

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

  if (!user) return null;

  const modelsReady = !modelsQuery.isLoading && !modelsQuery.error;
  const modelsCount = modelsQuery.models.length;
  const showOnboarding = isAdmin && modelsReady && modelsCount === 0;
  const activeCount = items.filter(
    (i) => i.item_state === "running" || i.item_state === "preparing",
  ).length;
  const deliveredCount = items.filter(
    (i) => i.item_state === "delivered",
  ).length;
  const nextReminder = snapshot.data?.upcoming_triggers?.[0];
  const nextReminderLabel = nextReminder?.next_fire_at
    ? formatRelativeFire(nextReminder.next_fire_at, nextReminder.timezone, zh)
    : undefined;
  const linkedPolicy = activeItem?.steps
    .map((s) =>
      attentionQueue.find(
        (q) =>
          q.policy_decision &&
          (q.policy_decision.operation_id === s.policy_operation_id ||
            (s.work_id && q.policy_decision.work_id === s.work_id)),
      )?.policy_decision,
    )
    .find(Boolean);
  const recentRouterItems = (routerQuery.data?.items ?? []).filter(
    (v) => v.data.origin === "user",
  );

  return (
    <AppShell data-testid="desk assistant">
      <WorkspaceHeader
        title={dmCopy(zh, "workspace-assistant.assistant.e7461b")}
        zh={zh}
      />
      <MateHomeFrame>
        <MateHomeHeader
          greeting={<PersonalGreeting userId={owner} zh={zh} />}
          summary={dmFormat(zh, "mate.board.summary", {
            needs: attentionQueue.length,
            active: activeCount,
            delivered: deliveredCount,
          })}
        />

        {showOnboarding && (
          <WorkspaceOnboardingCard
            zh={zh}
            modelsCount={modelsCount}
            hasMemories={false}
            collapsed={onboardingCollapsed}
            onToggleCollapsed={toggleOnboarding}
            onOpenModels={() => openSettings("models")}
          />
        )}

        <MateComposer
          zh={zh}
          value={draftInput}
          onChange={setDraftInput}
          onSubmit={() => {
            if (draftInput.trim() && isAdmin && !quarantined) {
              draftMutation.mutate(draftInput.trim());
            }
          }}
          submitting={draftMutation.isPending}
          disabled={!isAdmin || quarantined}
          inputRef={composerRef}
        />

        <MateLiveBoard
          zh={zh}
          timezone={timezone}
          items={items}
          endedCount={endedCount}
          attentionQueue={attentionQueue}
          loading={itemsQuery.isLoading}
          itemsError={
            itemsQuery.isError ? dmCopy(zh, "mate.board.error") : ""
          }
          queueError={
            queueQuery.isError
              ? dmCopy(zh, "mate.board.partialQueueError")
              : ""
          }
          quarantined={quarantined}
          canMutate={isAdmin}
          focusedCardId={focusedCardId}
          announcement={announcement}
          onRetry={() => {
            void itemsQuery.refetch();
            void queueQuery.refetch();
          }}
          onOpenItem={(itemId) => {
            setDrawerItemId(itemId);
            setDrawerOpen(true);
          }}
          onOpenPolicyInspect={(d) => setInspectDecision(d)}
          onQuickPickOption={(q: AttentionQueueItem, key: string) => {
            if (q.item_id && q.decision_id) {
              chooseMutation.mutate({
                itemId: q.item_id,
                decId: q.decision_id,
                key,
              });
            }
          }}
          onQueueApprove={(d) => queuePolicyAction(d, "approve")}
          onQueueReject={(d) => queuePolicyAction(d, "deny")}
          onQuickRecover={(q, action) => {
            if (q.item_id && q.step_id) {
              recoverMutation.mutate({
                itemId: q.item_id,
                stepId: q.step_id,
                action,
              });
            }
          }}
          onAdoptItem={(id) => adoptMutation.mutate(id)}
          onOpenEnvironmentSettings={() => openSettings("agents")}
          onOpenModelSettings={() => openSettings("models")}
          modelsCount={modelsCount}
        />

        <div
          data-testid="assistant-actions assistant-new"
          className="dm-assistant-actions dm-assistant-new"
        >
          <Button variant="secondary" size="sm" asChild>
            <Link href="/workspace/chats/new">
              <MessageSquarePlus size={16} />
              {dmCopy(zh, "workspace-assistant.start.a.new.topic.666fd8")}
            </Link>
          </Button>
          <Button
            loading={creatingTemp}
            variant="secondary"
            size="sm"
            type="button"
            onClick={() => void temporary()}
            disabled={creatingTemp}
          >
            <Shield size={16} />
            {creatingTemp
              ? dmCopy(zh, "workspace-assistant.creating..978565")
              : dmCopy(zh, "workspace-assistant.temporary.chat.777201")}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            asChild
            data-testid="assistant-reminder-pill"
          >
            <Link href="/workspace/scheduled-tasks">
              <Clock size={16} />
              <span>
                {nextReminderLabel
                  ? `${dmCopy(zh, "assistant.home.nextReminder")} · ${nextReminderLabel}`
                  : dmCopy(zh, "assistant.home.newReminder")}
              </span>
            </Link>
          </Button>
        </div>
        {tempError && <ErrorBanner role="alert">{tempError}</ErrorBanner>}

        {recentRouterItems.length > 0 && (
          <Disclosure
            data-testid="assistant-recent-conversation"
            open={historyOpen}
            onToggle={(e) => setHistoryOpen(e.currentTarget.open)}
            className="dm-assistant-recent-conversation"
          >
            <DisclosureTrigger>
              {dmCopy(zh, "secretary-conversation.recent.conversation.62c93e")}
            </DisclosureTrigger>
            <ol
              data-testid="assistant-messages"
              className="dm-assistant-messages"
            >
              {recentRouterItems
                .slice(0, 6)
                .reverse()
                .map((v) => (
                  <li key={v.id}>
                    <Text as="p" size="sm" tone="ink">
                      {v.data.text}
                    </Text>
                    {v.data.reply && <MessageBody value={v.data.reply} />}
                  </li>
                ))}
            </ol>
          </Disclosure>
        )}
      </MateHomeFrame>

      <MateSplitDelegation
        zh={zh}
        item={splitItem}
        open={splitOpen}
        busy={
          patchBriefMutation.isPending ||
          confirmMutation.isPending ||
          abandonMutation.isPending
        }
        error={splitError}
        onOpenChange={setSplitOpen}
        onSaveBrief={(patch) => {
          if (!splitItem) return;
          patchBriefMutation.mutate({
            id: splitItem.id,
            expected_revision: splitItem.revision,
            patch,
          });
        }}
        onConfirm={() => {
          if (splitItem) confirmMutation.mutate(splitItem);
        }}
        onAbandon={() => {
          if (splitItem) abandonMutation.mutate(splitItem);
        }}
      />

      <MateDetailDrawer
        zh={zh}
        item={activeItem}
        open={drawerOpen}
        canMutate={isAdmin}
        busy={
          stopMutation.isPending ||
          recoverMutation.isPending ||
          chooseMutation.isPending ||
          holdMutation.isPending ||
          deadlineMutation.isPending ||
          adoptMutation.isPending ||
          reviseMutation.isPending ||
          remindMutation.isPending
        }
        linkedPolicyDecision={linkedPolicy ?? null}
        decisionCardSlot={(dec) =>
          activeItem ? (
            <MateDecisionActionCard
              zh={zh}
              decision={dec}
              timezone={timezone}
              canMutate={isAdmin}
              quarantined={activeItem.quarantined}
              busy={
                chooseMutation.isPending ||
                holdMutation.isPending ||
                deadlineMutation.isPending
              }
              onChoose={(key) =>
                chooseMutation.mutate({
                  itemId: activeItem.id,
                  decId: dec.id,
                  key,
                })
              }
              onHold={() =>
                holdMutation.mutate({
                  itemId: activeItem.id,
                  decId: dec.id,
                })
              }
              onUpdateDeadline={(timeoutSec) =>
                deadlineMutation.mutate({
                  itemId: activeItem.id,
                  decId: dec.id,
                  timeoutSec,
                })
              }
            />
          ) : null
        }
        deliverableSlot={
          activeItem &&
          (activeItem.item_state === "delivered" ||
            Boolean(activeItem.delivery.conclusion) ||
            Boolean(activeItem.delivery.summary) ||
            Boolean(activeItem.delivery.diff) ||
            Boolean(activeItem.delivery.validation) ||
            (activeItem.delivery.files?.length ?? 0) > 0 ||
            (activeItem.delivery.prior_deliverables?.length ?? 0) > 0) ? (
            activeItem.template === "code_change" ? (
              <MateCodeDeliverable
                zh={zh}
                item={activeItem}
                linkedPolicyDecision={linkedPolicy ?? null}
                canMutate={isAdmin}
                busy={adoptMutation.isPending || reviseMutation.isPending}
                onAdopt={() => adoptMutation.mutate(activeItem.id)}
                onRevise={() => reviseMutation.mutate(activeItem.id)}
              />
            ) : (
              <MateDecisionDeliverable
                zh={zh}
                item={activeItem}
                canMutate={isAdmin}
                busy={
                  chooseMutation.isPending ||
                  adoptMutation.isPending ||
                  reviseMutation.isPending ||
                  remindMutation.isPending
                }
                onSwitchChoice={(decId, key) =>
                  chooseMutation.mutate({
                    itemId: activeItem.id,
                    decId,
                    key,
                  })
                }
                onRemindNextWeek={() => remindMutation.mutate(activeItem)}
                onAdopt={() => adoptMutation.mutate(activeItem.id)}
                onRevise={() => reviseMutation.mutate(activeItem.id)}
              />
            )
          ) : null
        }
        onOpenChange={setDrawerOpen}
        onStop={(id) => stopMutation.mutate(id)}
        onRecoverStep={(itemId, stepId, action) =>
          recoverMutation.mutate({ itemId, stepId, action })
        }
        onApprovePolicy={(d) => queuePolicyAction(d, "approve")}
        onRejectPolicy={(d) => queuePolicyAction(d, "deny")}
        onInspectPolicy={(d) => setInspectDecision(d)}
      />

      <MateCommandPalette
        zh={zh}
        open={paletteOpen}
        items={items}
        onOpenChange={setPaletteOpen}
        onDelegateText={(goal) => {
          if (isAdmin && !quarantined) draftMutation.mutate(goal);
        }}
        onFocusComposer={() => composerRef.current?.focus()}
        onOpenNextNeeds={() => {
          const first = attentionQueue[0];
          if (first?.item_id) {
            setDrawerItemId(first.item_id);
            setDrawerOpen(true);
          } else if (first?.policy_decision) {
            setInspectDecision(first.policy_decision);
          }
        }}
        onToggleTheme={() =>
          setTheme(resolvedTheme === "dark" ? "light" : "dark")
        }
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenItem={(id) => {
          setDrawerItemId(id);
          setDrawerOpen(true);
        }}
      />

      <MateShortcutsDialog
        zh={zh}
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
      />

      <ApprovalDetailDialog
        zh={zh}
        decision={inspectDecision}
        open={Boolean(inspectDecision)}
        quarantined={quarantined || !isAdmin}
        busy={false}
        onOpenChange={(next) => {
          if (!next) setInspectDecision(null);
        }}
        onDecide={(d, action) => {
          setInspectDecision(null);
          queuePolicyAction(d, action);
        }}
        onResolve={(d, action) => {
          setInspectDecision(null);
          void policyAPI
            .resolve(owner, d.operation_id, {
              action,
              expected_revision: d.revision,
            })
            .then(() => invalidateAll());
        }}
      />

      <MateUndoBar
        zh={zh}
        pending={pendingUndo?.state ?? null}
        onUndo={handleCancelUndo}
      />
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
