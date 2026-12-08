"use client";

import { ArchiveRestore, MessageSquarePlus, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { dmCopy } from "@/components/deermate/i18n/copy";
import {
  ChatsEmptyOnboarding,
  ChatThreadRowCard,
} from "@/components/deermate/patterns/onboarding-surfaces";
import { AppShell } from "@/components/deermate/patterns/shell";
import {
  Button,
  Card,
  ErrorBanner,
  Heading,
  Input,
  InputGroup,
  SegmentedControl,
  Skeleton,
  Text,
} from "@/components/deermate/ui";
import { WorkspaceHeader } from "@/components/deermate/workspace-assistant";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  ThreadChannelBadge,
  ThreadOriginIcon,
  ThreadUnreadDot,
  unreadLabelOfThread,
} from "@/components/workspace/thread-channel-source";
import { VirtualThreadList } from "@/components/workspace/thread-list-virtualizer";
import { useThreadArchiveAction } from "@/components/workspace/use-thread-archive-action";
import { useI18n } from "@/core/i18n/hooks";
import { useInfiniteThreads } from "@/core/threads/hooks";
import { threadOriginOf } from "@/core/threads/origin";
import { buildThreadListModel } from "@/core/threads/thread-list-model";
import {
  channelSourceOfThread,
  pathOfThread,
  titleOfThread,
} from "@/core/threads/utils";
import { formatTimeAgo } from "@/core/utils/datetime";
import { env } from "@/env";

export default function ChatsPage() {
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const [view, setView] = useState("active");
  const archived = view === "archived";
  const staticWebsite = env.NEXT_PUBLIC_STATIC_WEBSITE_ONLY === "true";
  const archiveAction = useThreadArchiveAction();
  const {
    data: infiniteThreads,
    isLoading,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
  } = useInfiniteThreads({ archived: staticWebsite ? undefined : archived });
  const threadListModel = useMemo(
    () => buildThreadListModel(infiniteThreads?.pages ?? []),
    [infiniteThreads?.pages],
  );
  const { threads } = threadListModel;
  const [search, setSearch] = useState("");
  const isSearching = search.trim().length > 0;

  useEffect(() => {
    document.title = `${t.pages.chats} - DeerMate`;
  }, [t.pages.chats]);

  const filteredThreads = useMemo(() => {
    return threads.filter((thread) => {
      return titleOfThread(thread, t.pages.untitled)
        .toLowerCase()
        .includes(search.toLowerCase());
    });
  }, [threads, search, t.pages.untitled]);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const element = sentinelRef.current;
    if (!element || !hasNextPage || isSearching) {
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting && hasNextPage && !isFetchingNextPage) {
          void fetchNextPage();
        }
      },
      { rootMargin: "200px 0px 200px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage, isSearching, view]);

  return (
    <AppShell data-testid="desk assistant">
      <WorkspaceHeader
        title={dmCopy(zh, "workspace-nav-chat-list.all.chats.fdb146")}
        zh={zh}
      />
      <main
        data-testid="assistant-chats-page"
        className="dm-assistant-work-page grid-cols-1"
      >
        <div data-testid="section-heading" className="dm-section-heading">
          <Heading level={1}>
            {dmCopy(zh, "workspace-nav-chat-list.all.chats.fdb146")}
          </Heading>
          <Button asChild variant="primary">
            <Link href="/workspace/chats/new">
              <MessageSquarePlus className="size-4" aria-hidden="true" />
              {dmCopy(zh, "common.newtopic")}
            </Link>
          </Button>
        </div>

        <Card className="grid min-w-0 gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {!staticWebsite && (
              <SegmentedControl
                label={t.pages.chats}
                value={view}
                onChange={setView}
                items={[
                  { value: "active", label: t.chats.activeChats },
                  { value: "archived", label: t.chats.archivedChats },
                ]}
              />
            )}
            <div className="min-w-[240px] flex-1">
              <InputGroup
                prefix={<Search className="size-4" aria-hidden="true" />}
              >
                <Input
                  type="search"
                  aria-label={t.chats.searchChats}
                  placeholder={t.chats.searchChats}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </InputGroup>
            </div>
          </div>

          {isLoading && <Skeleton label={t.pages.chats} />}

          {isError && (
            <ErrorBanner
              onRetry={() => void refetch()}
              retryLabel={t.chats.retryLoadChats}
            >
              {t.chats.loadChatsFailed}
            </ErrorBanner>
          )}

          {!isLoading && !isError && filteredThreads.length === 0 && (
            <ChatsEmptyOnboarding
              zh={zh}
              archived={archived}
              isSearching={isSearching}
              onClearSearch={() => setSearch("")}
            />
          )}

          {filteredThreads.length > 0 && (
            <ScrollArea className="max-h-[62vh] min-h-0">
              <VirtualThreadList
                estimateSize={74}
                items={filteredThreads}
                scrollParentSelector='[data-slot="scroll-area-viewport"]'
                renderItem={(thread) => {
                  const channelSource = channelSourceOfThread(thread, t);
                  const title = titleOfThread(thread, t.pages.untitled);
                  const unread = thread.unread === true;
                  const origin = threadOriginOf(thread);
                  const timeId = `thread-time-${thread.thread_id}`;
                  return (
                    <ChatThreadRowCard key={thread.thread_id}>
                      <Link
                        aria-label={
                          unread
                            ? unreadLabelOfThread(title, t, origin)
                            : undefined
                        }
                        aria-describedby={
                          unread && thread.updated_at ? timeId : undefined
                        }
                        className="min-w-0 flex-1"
                        data-unread={unread ? "true" : undefined}
                        href={pathOfThread(thread)}
                      >
                        <div className="flex flex-col gap-1.5 py-3.5 pr-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <ThreadOriginIcon origin={origin} />
                            <Text tone="ink" className="min-w-0 truncate">
                              {title}
                            </Text>
                            {unread && <ThreadUnreadDot />}
                            <div className="flex-1" />
                            <ThreadChannelBadge
                              source={channelSource}
                              className="hidden sm:inline-flex"
                            />
                          </div>
                          {thread.updated_at && (
                            <Text id={timeId} size="caption" tone="muted">
                              {formatTimeAgo(thread.updated_at)}
                            </Text>
                          )}
                        </div>
                      </Link>
                      {archived && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={archiveAction.isPending}
                          onClick={() =>
                            archiveAction.setArchived(thread.thread_id, false)
                          }
                        >
                          <ArchiveRestore className="size-4" />
                          {t.chats.restoreChat}
                        </Button>
                      )}
                    </ChatThreadRowCard>
                  );
                }}
              />
              {hasNextPage && !isSearching && (
                <div
                  ref={sentinelRef}
                  aria-hidden="true"
                  className="h-px w-full"
                  data-testid="chats-page-sentinel"
                />
              )}
              {hasNextPage && isSearching && (
                <div className="flex justify-center p-4">
                  <Button
                    variant="secondary"
                    onClick={() => void fetchNextPage()}
                    disabled={isFetchingNextPage}
                    data-testid="chats-page-load-more"
                  >
                    {isFetchingNextPage
                      ? t.chats.loadingMore
                      : t.chats.loadMoreToSearch}
                  </Button>
                </div>
              )}
            </ScrollArea>
          )}
        </Card>
      </main>
    </AppShell>
  );
}
