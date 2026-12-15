"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Moon, Plus } from "lucide-react";
import * as React from "react";

import { useAuth } from "@/core/auth/AuthProvider";
import { useI18n } from "@/core/i18n/hooks";

import { dmCopy } from "./i18n/copy";
import { AppShell, TopBar } from "./patterns/shell";
import {
  TriggerFooterStats,
  TriggerQuickComposer,
  TriggerResultsPanel,
  TriggerTimeline,
} from "./patterns/trigger-board";
import {
  QuietHoursDialog,
  TriggerEmptyState,
  TriggerFormDialog,
  TriggerQuarantineBanner,
  type TriggerTemplateDraft,
} from "./patterns/trigger-surfaces";
import {
  triggersAPI,
  type CreateTriggerPayload,
  type NotificationPrefs,
  type PatchTriggerPayload,
  type TriggerRecord,
} from "./triggers/model";
import { groupTriggersByDay } from "./triggers/schedule";
import {
  Button,
  ConfirmDialog,
  ErrorBanner,
  Heading,
  Skeleton,
  Text,
} from "./ui";

export function WorkspaceTriggers() {
  const { user } = useAuth();
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const owner = user?.id ?? "";
  const qc = useQueryClient();

  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<TriggerRecord | null>(null);
  const [draft, setDraft] = React.useState<TriggerTemplateDraft | null>(null);
  const [formError, setFormError] = React.useState("");
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<TriggerRecord | null>(null);
  const [quietOpen, setQuietOpen] = React.useState(false);
  const [doneInboxIds, setDoneInboxIds] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const panelRef = React.useRef<HTMLDivElement>(null);

  const listQuery = useQuery({
    queryKey: ["deermate", "triggers", owner, "all"],
    queryFn: () => triggersAPI.list(owner, "all"),
    enabled: Boolean(owner),
    staleTime: 15_000,
    retry: false,
  });

  const prefsQuery = useQuery({
    queryKey: ["deermate", "notification-prefs", owner],
    queryFn: () => triggersAPI.getNotificationPrefs(owner),
    enabled: Boolean(owner),
    staleTime: 30_000,
    retry: false,
  });

  const data = listQuery.data;
  const allItems = React.useMemo(() => data?.items ?? [], [data]);
  const quarantined = Boolean(data?.quarantined);
  const timezone = data?.timezone ?? prefsQuery.data?.timezone ?? "UTC";
  const groups = React.useMemo(
    () => groupTriggersByDay(allItems, timezone),
    [allItems, timezone],
  );

  // Default selection: first upcoming reminder, else first failure, else anything.
  const firstId =
    groups.groups[0]?.items[0]?.id ?? groups.errors[0]?.id ?? groups.inactive[0]?.id ?? null;
  const effectiveId =
    selectedId && allItems.some((t) => t.id === selectedId) ? selectedId : firstId;
  const selected = allItems.find((t) => t.id === effectiveId) ?? null;

  const detailQuery = useQuery({
    queryKey: ["deermate", "trigger-detail", owner, effectiveId],
    queryFn: () => triggersAPI.detail(owner, effectiveId!),
    enabled: Boolean(owner && effectiveId),
    retry: false,
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["deermate", "triggers", owner] });
    void qc.invalidateQueries({ queryKey: ["deermate", "inbox", owner] });
    void qc.invalidateQueries({ queryKey: ["deermate", "workspace-snapshot"] });
    void qc.invalidateQueries({ queryKey: ["deermate", "trigger-detail", owner] });
  };

  const createMutation = useMutation({
    mutationFn: (payload: CreateTriggerPayload) => triggersAPI.create(owner, payload),
    onSuccess: (res) => {
      setFormError("");
      setFormOpen(false);
      setDraft(null);
      if (res?.trigger?.id) setSelectedId(res.trigger.id);
      invalidateAll();
    },
    onError: (err: Error) => setFormError(err.message),
  });

  const patchMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: PatchTriggerPayload }) =>
      triggersAPI.patch(owner, id, payload),
    onSuccess: () => {
      setFormError("");
      setFormOpen(false);
      setEditing(null);
      invalidateAll();
    },
    onError: (err: Error) => setFormError(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => triggersAPI.remove(owner, id),
    onSuccess: () => {
      setDeleteTarget(null);
      setSelectedId(null);
      invalidateAll();
    },
  });

  const runNowMutation = useMutation({
    mutationFn: (id: string) => triggersAPI.runNow(owner, id),
    onSettled: () => invalidateAll(),
  });

  const markDoneMutation = useMutation({
    mutationFn: (inboxId: string) => triggersAPI.inboxAction(owner, inboxId, "done"),
    onSuccess: (_, inboxId) => {
      setDoneInboxIds((prev) => new Set(prev).add(inboxId));
      void qc.invalidateQueries({ queryKey: ["deermate", "inbox", owner] });
    },
  });

  const prefsMutation = useMutation({
    mutationFn: (payload: Partial<NotificationPrefs> & { expected_revision?: number }) =>
      triggersAPI.patchNotificationPrefs(owner, payload),
    onSuccess: () => {
      setQuietOpen(false);
      void qc.invalidateQueries({ queryKey: ["deermate", "notification-prefs", owner] });
      void qc.invalidateQueries({ queryKey: ["deermate", "inbox", owner] });
    },
  });

  const openCreate = (next: TriggerTemplateDraft | null) => {
    setEditing(null);
    setDraft(next);
    setFormError("");
    setFormOpen(true);
  };

  const openEdit = (item: TriggerRecord) => {
    setEditing(item);
    setDraft(null);
    setFormError("");
    setFormOpen(true);
  };

  const select = (item: TriggerRecord) => {
    setSelectedId(item.id);
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches) {
      requestAnimationFrame(() =>
        panelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    }
  };

  const busy =
    createMutation.isPending ||
    patchMutation.isPending ||
    deleteMutation.isPending ||
    runNowMutation.isPending;

  const prefs = prefsQuery.data?.preferences;
  const quietLabel = prefsQuery.data?.quiet_mode_active
    ? dmCopy(zh, "triggers.action.quietActive")
    : prefs?.quiet_hours_enabled
      ? `${dmCopy(zh, "triggers.action.quietHours")} ${prefs.quiet_start_local}–${prefs.quiet_end_local}`
      : dmCopy(zh, "triggers.action.quietHours");

  const runNowError = runNowMutation.error?.message ?? "";

  return (
    <AppShell>
      <TopBar title={dmCopy(zh, "triggers.page.title")} zh={zh} />
      <main
        id="main"
        data-testid="workspace-triggers-page"
        className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-6 sm:px-6"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <Heading level={1}>{dmCopy(zh, "triggers.page.title")}</Heading>
            <Text as="p" size="sm" tone="body">
              {dmCopy(zh, "triggers.page.subtitle")}
            </Text>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              data-testid="triggers-quiet-hours-btn"
              onClick={() => setQuietOpen(true)}
            >
              <Moon className="size-4" aria-hidden="true" />
              {quietLabel}
            </Button>
            <Button
              variant="primary"
              disabled={quarantined}
              data-testid="triggers-new-btn"
              onClick={() => openCreate(null)}
            >
              <Plus className="size-4" aria-hidden="true" />
              {dmCopy(zh, "triggers.action.new")}
            </Button>
          </div>
        </div>

        {quarantined && <TriggerQuarantineBanner zh={zh} />}

        <TriggerQuickComposer
          zh={zh}
          timezone={timezone}
          disabled={quarantined || !owner}
          onCreate={(payload) => createMutation.mutateAsync(payload)}
          onManual={openCreate}
        />

        {listQuery.isError && (
          <ErrorBanner
            retryLabel={dmCopy(zh, "triggers.action.retry")}
            onRetry={() => void listQuery.refetch()}
          >
            {listQuery.error?.message || dmCopy(zh, "common.retry")}
          </ErrorBanner>
        )}

        {listQuery.isLoading ? (
          <div className="grid gap-4 md:grid-cols-5">
            <Skeleton className="h-72 w-full md:col-span-2" />
            <Skeleton className="h-72 w-full md:col-span-3" />
          </div>
        ) : allItems.length === 0 ? (
          !listQuery.isError && (
            <TriggerEmptyState
              zh={zh}
              quarantined={quarantined}
              onPrefillTemplate={openCreate}
            />
          )
        ) : (
          <div className="grid items-start gap-4 md:grid-cols-5">
            <div className="md:col-span-2">
              <TriggerTimeline
                zh={zh}
                groups={groups}
                selectedId={effectiveId}
                busy={busy}
                quarantined={quarantined}
                onSelect={select}
                onToggle={(t, next) =>
                  patchMutation.mutate({
                    id: t.id,
                    payload: { state: next, expected_revision: t.revision },
                  })
                }
                onReenable={(t) =>
                  patchMutation.mutate({
                    id: t.id,
                    payload: { state: "active", expected_revision: t.revision },
                  })
                }
              />
            </div>
            <div ref={panelRef} className="grid scroll-mt-4 gap-2 md:col-span-3">
              {runNowError && (
                <Text as="p" size="sm" tone="danger" role="alert">
                  {runNowError}
                </Text>
              )}
              <TriggerResultsPanel
                zh={zh}
                trigger={detailQuery.data?.trigger ?? selected}
                runs={detailQuery.data?.runs ?? []}
                loading={detailQuery.isLoading}
                error={detailQuery.isError ? detailQuery.error?.message || "" : ""}
                busy={busy}
                quarantined={quarantined}
                doneInboxIds={doneInboxIds}
                onRetry={() => void detailQuery.refetch()}
                onRunNow={() => selected && runNowMutation.mutate(selected.id)}
                onEdit={() => selected && openEdit(selected)}
                onDelete={() => selected && setDeleteTarget(selected)}
                onMarkDone={(id) => markDoneMutation.mutate(id)}
              />
            </div>
          </div>
        )}

        {data && (
          <TriggerFooterStats
            zh={zh}
            active={data.active_count}
            max={data.max_active}
            used={data.daily_model_used}
            limit={data.daily_model_limit}
            timezone={timezone}
          />
        )}
      </main>

      <TriggerFormDialog
        zh={zh}
        open={formOpen}
        onOpenChange={setFormOpen}
        timezone={timezone}
        modelLimit={data?.daily_model_limit ?? 20}
        editing={editing}
        initialDraft={draft}
        busy={createMutation.isPending || patchMutation.isPending}
        error={formError}
        onSubmitCreate={(payload) => createMutation.mutate(payload)}
        onSubmitPatch={(id, payload) => patchMutation.mutate({ id, payload })}
      />

      <QuietHoursDialog
        zh={zh}
        open={quietOpen}
        onOpenChange={setQuietOpen}
        prefs={prefs ?? null}
        timezone={timezone}
        busy={prefsMutation.isPending}
        onSave={(payload) => prefsMutation.mutate(payload)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(v) => {
          if (!v) setDeleteTarget(null);
        }}
        title={dmCopy(zh, "triggers.delete.title")}
        description={dmCopy(zh, "triggers.delete.desc")}
        confirmLabel={dmCopy(zh, "triggers.action.delete")}
        cancelLabel={dmCopy(zh, "triggers.form.cancel")}
        busy={deleteMutation.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </AppShell>
  );
}
