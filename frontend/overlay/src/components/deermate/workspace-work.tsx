"use client";

import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ListChecks, Search } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { dmCopy } from "@/components/deermate/i18n/copy";
import {
  Button,
  Card,
  ErrorBanner,
  Heading,
  Input,
  InputGroup,
  RelativeTime,
  SectionHeader,
  SegmentedControl,
  Skeleton,
  StatusBadge,
  Text,
} from "@/components/deermate/ui";
import { useAuth } from "@/core/auth/AuthProvider";
import { fetchBackgroundTasks } from "@/core/background-tasks";
import { useI18n } from "@/core/i18n/hooks";
import { useThreads } from "@/core/threads/hooks";

import { ContinuousSecretary } from "./continuous-secretary";
import { mateAPI, type DelegationItem } from "./mate/model";
import {
  MateUndoBar,
  MateWorkItemsSection,
  type PendingUndoState,
} from "./patterns/mate-board-surfaces";
import {
  MateCodeDeliverable,
  MateDecisionActionCard,
  MateDecisionDeliverable,
} from "./patterns/mate-deliverable-surfaces";
import { MateDetailDrawer } from "./patterns/mate-detail-drawer";
import { WorkEmptyOnboarding } from "./patterns/onboarding-surfaces";
import { AppShell } from "./patterns/shell";
import { TaskDetail, type DeskTask } from "./task-detail";
import { triggersAPI } from "./triggers/model";
import { WorkspaceHeader } from "./workspace-assistant";

function computeNextWeekFireAt(): number {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  d.setHours(9, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

export function WorkspaceWork() {
  const { user } = useAuth();
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const qc = useQueryClient();
  const owner = user?.id ?? "";
  const isAdmin = user?.system_role === "admin";

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<DeskTask | null>(null);
  const [selectedItem, setSelectedItem] = useState<DelegationItem | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pendingUndo, setPendingUndo] = useState<{
    state: PendingUndoState;
    itemId: string;
  } | null>(null);
  const [toast, setToast] = useState("");
  const opener = useRef<HTMLButtonElement | null>(null);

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
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });

  const timezone = queueQuery.data?.timezone ?? "UTC";

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["deermate", "items", owner] });
    void qc.invalidateQueries({
      queryKey: ["deermate", "attention-queue", owner],
    });
    void qc.invalidateQueries({ queryKey: ["deermate", "inbox", owner] });
    void qc.invalidateQueries({ queryKey: ["deermate", "policy-decisions"] });
    void qc.invalidateQueries({ queryKey: ["workspace-snapshot", owner] });
  };

  const stopMutation = useMutation({
    mutationFn: (itemId: string) =>
      mateAPI.stopItem(owner, itemId, { operation_id: `stp_${itemId}` }),
    onSuccess: (res) => {
      setSelectedItem(res.item);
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
    onSuccess: (res) => {
      setSelectedItem(res.item);
      invalidateAll();
    },
  });

  const chooseMutation = useMutation({
    mutationFn: (args: { itemId: string; decId: string; key: string }) =>
      mateAPI.chooseDecision(owner, args.itemId, args.decId, {
        choice_key: args.key,
        operation_id: `ch_${args.decId}_${args.key}_${Date.now()}`,
      }),
    onSuccess: (res) => {
      setSelectedItem(res.item);
      invalidateAll();
    },
  });

  const holdMutation = useMutation({
    mutationFn: (args: { itemId: string; decId: string }) =>
      mateAPI.holdDecision(owner, args.itemId, args.decId, {}),
    onSuccess: (res) => {
      setSelectedItem(res.item);
      invalidateAll();
    },
  });

  const deadlineMutation = useMutation({
    mutationFn: (args: { itemId: string; decId: string; timeoutSec: number }) =>
      mateAPI.updateDecisionDeadline(owner, args.itemId, args.decId, {
        timeout_sec: args.timeoutSec,
      }),
    onSuccess: (res) => {
      setSelectedItem(res.item);
      invalidateAll();
    },
  });

  const adoptMutation = useMutation({
    mutationFn: (itemId: string) => mateAPI.adoptItem(owner, itemId),
    onSuccess: (res, itemId) => {
      setSelectedItem(res.item);
      invalidateAll();
      setPendingUndo({
        itemId,
        state: {
          id: `adopt-${Date.now()}`,
          label: dmCopy(zh, "mate.board.undoAdopted"),
          remainingSec: 5,
          kind: "adopt",
        },
      });
    },
  });

  const reviseMutation = useMutation({
    mutationFn: (itemId: string) =>
      mateAPI.reviseItem(owner, itemId, {
        operation_id: `rev_${itemId}_${Date.now()}`,
      }),
    onSuccess: (res) => {
      setSelectedItem(res.item);
      invalidateAll();
    },
  });

  const remindMutation = useMutation({
    mutationFn: (item: DelegationItem) =>
      triggersAPI.create(owner, {
        title: item.title,
        prompt: item.delivery.conclusion ?? item.goal,
        kind: "reminder_only",
        schedule_type: "one_off",
        fire_at: computeNextWeekFireAt(),
        timezone,
      }),
    onSuccess: () => {
      setToast(dmCopy(zh, "mate.deliver.remindedToast"));
      invalidateAll();
    },
    onError: () => setToast(dmCopy(zh, "mate.deliver.remindError")),
  });

  const threads = useThreads({
    limit: 20,
    sortBy: "updated_at",
    sortOrder: "desc",
    select: ["thread_id", "updated_at", "values", "metadata"],
  });
  const queries = useQueries({
    queries: (threads.data ?? []).map((thread) => ({
      queryKey: ["deermate", "thread-tasks", user?.id, thread.thread_id],
      queryFn: () => fetchBackgroundTasks(thread.thread_id),
      retry: 1,
      refetchInterval: 10000,
      refetchIntervalInBackground: false,
    })),
  });
  const tasks = queries
    .flatMap((q, i) =>
      (q.data ?? []).map((task) => ({
        ...task,
        threadId: threads.data?.[i]?.thread_id ?? "",
      })),
    )
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  const visible = tasks
    .filter((task) =>
      task.task_name.toLowerCase().includes(search.toLowerCase()),
    )
    .filter(
      (task) =>
        filter === "all" ||
        (filter === "attention"
          ? ["failed", "input_required"].includes(task.status) ||
            task.tracking_degraded
          : filter === "active"
            ? ["working", "submitted"].includes(task.status)
            : ["completed", "cancelled"].includes(task.status)),
    );
  if (!user) return null;
  const currentDrawerItem =
    itemsQuery.data?.items.find((i) => i.id === selectedItem?.id) ??
    selectedItem;

  return (
    <AppShell data-testid="desk assistant">
      <WorkspaceHeader
        title={dmCopy(zh, "workspace-work.my.work.1e404f")}
        zh={zh}
      />
      <main
        data-testid="assistant-work-page"
        className="dm-assistant-work-page grid-cols-1"
      >
        <div data-testid="section-heading" className="dm-section-heading">
          <Heading level={1}>
            {dmCopy(zh, "workspace-work.my.work.1e404f")}
          </Heading>
          <Button asChild variant="primary">
            <Link href="/workspace">{dmCopy(zh, "mate.composer.label")}</Link>
          </Button>
        </div>
        <Text as="p" tone="muted" className="">
          {dmCopy(
            zh,
            "workspace-work.replies.needed.progress.and.results.in.one.place.0679c2",
          )}
        </Text>

        <MateWorkItemsSection
          zh={zh}
          items={itemsQuery.data?.items ?? []}
          loading={itemsQuery.isLoading}
          error={itemsQuery.isError ? dmCopy(zh, "mate.board.error") : ""}
          onRetry={() => void itemsQuery.refetch()}
          onOpenItem={(it) => {
            setSelectedItem(it);
            setDrawerOpen(true);
          }}
        />

        <ContinuousSecretary
          userId={user.id}
          zh={zh}
          canRun={isAdmin}
          workOnly
        />
        <Card
          as="section"
          data-testid="native-work"
          className="dm-native-work min-w-0 grid-cols-1"
        >
          <div data-testid="section-heading" className="dm-section-heading">
            <SectionHeader
              icon={ListChecks}
              title={
                <>
                  {dmCopy(
                    zh,
                    "workspace-work.executions.from.your.chats.15d40b",
                  )}
                </>
              }
            />
            <SegmentedControl
              label={dmCopy(zh, "workspace-work.filter.d617c7")}
              value={filter}
              onChange={setFilter}
              items={[
                {
                  value: "all",
                  label: dmCopy(zh, "workspace-work.all.bafb97"),
                  count: tasks.length,
                },
                {
                  value: "attention",
                  label: dmCopy(zh, "workspace-work.needs.attention.1af2e4"),
                  count: tasks.filter(
                    (t) =>
                      ["failed", "input_required"].includes(t.status) ||
                      t.tracking_degraded,
                  ).length,
                },
                {
                  value: "active",
                  label: dmCopy(zh, "workspace-work.active.b69c8c"),
                  count: tasks.filter((t) =>
                    ["working", "submitted"].includes(t.status),
                  ).length,
                },
                {
                  value: "ended",
                  label: dmCopy(zh, "workspace-work.ended.c0e3f9"),
                  count: tasks.filter((t) =>
                    ["completed", "cancelled"].includes(t.status),
                  ).length,
                },
              ]}
            />
          </div>
          <InputGroup prefix={<Search className="size-4" aria-hidden="true" />}>
            <Input
              data-testid="work-search"
              aria-label={dmCopy(zh, "common.search")}
              placeholder={dmCopy(zh, "common.search")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </InputGroup>
          {(threads.isLoading || queries.some((q) => q.isLoading)) && (
            <Skeleton
              label={dmCopy(zh, "workspace-work.loading.work..188312")}
            />
          )}
          {(threads.isError || queries.some((q) => q.isError)) && (
            <ErrorBanner role="alert">
              {dmCopy(
                zh,
                "workspace-work.some.records.could.not.be.refreshed.and.may.be.s.8f3120",
              )}
              <Button
                variant="ghost"
                size="sm"
                type="button"
                onClick={() => {
                  void threads.refetch();
                  queries.forEach((q) => void q.refetch());
                }}
              >
                {dmCopy(zh, "workspace-work.retry.2cd694")}
              </Button>
            </ErrorBanner>
          )}
          {!threads.isLoading &&
            !queries.some((q) => q.isLoading || q.isError) &&
            !visible.length && (
              <WorkEmptyOnboarding
                zh={zh}
                isAdmin={isAdmin}
                isFiltered={
                  tasks.length > 0 ||
                  search.trim().length > 0 ||
                  filter !== "all"
                }
                onResetFilter={() => {
                  setSearch("");
                  setFilter("all");
                }}
              />
            )}
          <ul
            data-testid="work-record-list"
            className="dm-work-record-list min-w-0 grid-cols-1"
          >
            {visible.map((task) => (
              <Card
                data-testid="work-record-row"
                as="li"
                variant="compact"
                key={`${task.threadId}-${task.task_id}`}
              >
                <div>
                  <div className="flex min-w-0 items-center gap-2">
                    <Heading level={3} className="min-w-0 flex-1 truncate">
                      {task.task_name ||
                        dmCopy(zh, "workspace-work.untitled.task.4ce5bd")}
                    </Heading>
                    <span className="shrink-0 min-[600px]:hidden">
                      <RelativeTime value={task.updated_at} locale={locale} />
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      status={
                        task.status === "completed"
                          ? "completed_unverified"
                          : task.status
                      }
                    />
                    <span className="hidden min-[600px]:inline-flex">
                      <RelativeTime value={task.updated_at} locale={locale} />
                    </span>
                    {task.tracking_degraded && (
                      <StatusBadge domain="connection" status="offline" />
                    )}
                  </div>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  type="button"
                  onClick={(e) => {
                    opener.current = e.currentTarget;
                    setSelected(task);
                  }}
                >
                  {dmCopy(zh, "workspace-work.view.details.b34027")}
                </Button>
              </Card>
            ))}
          </ul>
          <Text as="p" size="caption" tone="muted" className="">
            {dmCopy(
              zh,
              "workspace-work.shows.executions.from.your.twenty.most.recent.ch.b83e40",
            )}
          </Text>
        </Card>
      </main>
      <MateDetailDrawer
        zh={zh}
        item={currentDrawerItem}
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
        decisionCardSlot={(dec) =>
          currentDrawerItem ? (
            <MateDecisionActionCard
              zh={zh}
              decision={dec}
              timezone={timezone}
              canMutate={isAdmin}
              quarantined={currentDrawerItem.quarantined}
              busy={
                chooseMutation.isPending ||
                holdMutation.isPending ||
                deadlineMutation.isPending
              }
              onChoose={(key) =>
                chooseMutation.mutate({
                  itemId: currentDrawerItem.id,
                  decId: dec.id,
                  key,
                })
              }
              onHold={() =>
                holdMutation.mutate({
                  itemId: currentDrawerItem.id,
                  decId: dec.id,
                })
              }
              onUpdateDeadline={(timeoutSec) =>
                deadlineMutation.mutate({
                  itemId: currentDrawerItem.id,
                  decId: dec.id,
                  timeoutSec,
                })
              }
            />
          ) : null
        }
        deliverableSlot={
          currentDrawerItem &&
          (currentDrawerItem.item_state === "delivered" ||
            Boolean(currentDrawerItem.delivery.conclusion) ||
            Boolean(currentDrawerItem.delivery.summary) ||
            Boolean(currentDrawerItem.delivery.diff) ||
            Boolean(currentDrawerItem.delivery.validation) ||
            (currentDrawerItem.delivery.files?.length ?? 0) > 0 ||
            (currentDrawerItem.delivery.prior_deliverables?.length ?? 0) > 0) ? (
            currentDrawerItem.template === "code_change" ? (
              <MateCodeDeliverable
                zh={zh}
                item={currentDrawerItem}
                canMutate={isAdmin}
                busy={adoptMutation.isPending || reviseMutation.isPending}
                onAdopt={() => adoptMutation.mutate(currentDrawerItem.id)}
                onRevise={() => reviseMutation.mutate(currentDrawerItem.id)}
              />
            ) : (
              <MateDecisionDeliverable
                zh={zh}
                item={currentDrawerItem}
                canMutate={isAdmin}
                busy={
                  chooseMutation.isPending ||
                  adoptMutation.isPending ||
                  reviseMutation.isPending ||
                  remindMutation.isPending
                }
                onSwitchChoice={(decId, key) =>
                  chooseMutation.mutate({
                    itemId: currentDrawerItem.id,
                    decId,
                    key,
                  })
                }
                onRemindNextWeek={() =>
                  remindMutation.mutate(currentDrawerItem)
                }
                onAdopt={() => adoptMutation.mutate(currentDrawerItem.id)}
                onRevise={() => reviseMutation.mutate(currentDrawerItem.id)}
              />
            )
          ) : null
        }
        onOpenChange={setDrawerOpen}
        onStop={(id) => stopMutation.mutate(id)}
        onRecoverStep={(itemId, stepId, action) =>
          recoverMutation.mutate({ itemId, stepId, action })
        }
      />
      <MateUndoBar
        zh={zh}
        pending={pendingUndo?.state ?? null}
        onUndo={() => {
          if (!pendingUndo) return;
          const id = pendingUndo.itemId;
          setPendingUndo(null);
          void mateAPI.unadoptItem(owner, id).then((res) => {
            setSelectedItem(res.item);
            setToast(dmCopy(zh, "mate.board.undoUnadopted"));
            invalidateAll();
          });
        }}
      />
      {toast && (
        <div role="status" aria-live="polite" className="sr-only">
          {toast}
        </div>
      )}
      <TaskDetail
        task={selected}
        onClose={() => setSelected(null)}
        restoreFocus={() => {
          if (opener.current?.isConnected) opener.current.focus();
          else
            document
              .querySelector<HTMLInputElement>('[data-testid="work-search"]')
              ?.focus();
        }}
      />
    </AppShell>
  );
}
