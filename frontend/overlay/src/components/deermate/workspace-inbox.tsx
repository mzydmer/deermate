"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import { useAuth } from "@/core/auth/AuthProvider";

import { dmCopy } from "./i18n/copy";
import { InboxDrawer, InboxTopBarButton } from "./patterns/inbox-surfaces";
import { triggersAPI } from "./triggers/model";

export function WorkspaceInboxControl({ zh }: { zh: boolean }) {
  const { user } = useAuth();
  const owner = user?.id ?? "";
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [tab, setTab] = React.useState<"actionable" | "snoozed" | "done">(
    "actionable",
  );

  const inboxQuery = useQuery({
    queryKey: ["deermate", "inbox", owner, tab],
    queryFn: () => triggersAPI.inboxList(owner, tab),
    enabled: Boolean(owner),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
  });

  const prefsQuery = useQuery({
    queryKey: ["deermate", "notification-prefs", owner],
    queryFn: () => triggersAPI.getNotificationPrefs(owner),
    enabled: Boolean(owner && open),
    staleTime: 30_000,
    retry: false,
  });

  const actionMutation = useMutation({
    mutationFn: ({
      id,
      action,
    }: {
      id: string;
      action: "read" | "done" | "dismiss" | "snooze_2h" | "snooze_tomorrow";
    }) => triggersAPI.inboxAction(owner, id, action),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["deermate", "inbox", owner] });
      void qc.invalidateQueries({ queryKey: ["deermate", "workspace-snapshot"] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () => triggersAPI.inboxMarkAllRead(owner),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["deermate", "inbox", owner] });
    },
  });

  if (!owner) return null;

  const data = inboxQuery.data;
  return (
    <>
      <InboxTopBarButton
        zh={zh}
        unreadCount={data?.unread_count ?? 0}
        quietActive={Boolean(data?.quiet_mode_active)}
        onOpen={() => setOpen(true)}
      />
      <InboxDrawer
        zh={zh}
        open={open}
        onOpenChange={setOpen}
        tab={tab}
        onTabChange={setTab}
        items={data?.items ?? []}
        unreadCount={data?.unread_count ?? 0}
        deferredQuietCount={data?.deferred_quiet_count ?? 0}
        quietModeActive={Boolean(data?.quiet_mode_active)}
        nextQuietReleaseAt={data?.next_quiet_release_at ?? 0}
        timezone={prefsQuery.data?.timezone ?? "UTC"}
        loading={inboxQuery.isLoading}
        error={
          inboxQuery.isError
            ? inboxQuery.error?.message || dmCopy(zh, "inbox.loadError")
            : ""
        }
        onRetry={() => void inboxQuery.refetch()}
        onMarkAllRead={() => markAllMutation.mutate()}
        onItemAction={(id, action) => actionMutation.mutate({ id, action })}
      />
    </>
  );
}
