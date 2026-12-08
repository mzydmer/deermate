"use client";

import { dmCopy } from "@/components/deermate/i18n/copy";
import { SidebarEmptyChatsHint } from "@/components/deermate/patterns/onboarding-surfaces";
import { RouteProgress } from "@/components/deermate/patterns/shell";
import { SidebarResponsiveBehavior } from "@/components/deermate/patterns/sidebar";
import { Disclosure, DisclosureTrigger } from "@/components/deermate/ui";
import {
  type Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import { useI18n } from "@/core/i18n/hooks";
import { useThreadActivity } from "@/core/threads/activity";
import { useInfiniteThreads } from "@/core/threads/hooks";
import { env } from "@/env";

import { WorkspaceChannelsList } from "./channels/workspace-channels-list";
import { PluginNavigation } from "./plugin-navigation";
import { ProjectsSection } from "./projects-section";
import { RecentChatList } from "./recent-chat-list";
import { ThreadDeleteDialogProvider } from "./thread-delete-dialog";
import { WorkspaceHeader } from "./workspace-header";
import {
  WorkspaceAdvancedNav,
  WorkspaceNavChatList,
} from "./workspace-nav-chat-list";
import { WorkspaceNavMenu } from "./workspace-nav-menu";
import {
  WorkspaceSidebarFrame,
  useWorkspaceSidebarExpanded,
} from "./workspace-sidebar-frame";

export function WorkspaceSidebar({
  ...props
}: React.ComponentProps<typeof Sidebar>) {
  useThreadActivity();
  return (
    <ThreadDeleteDialogProvider>
      <SidebarResponsiveBehavior />
      <RouteProgress />
      <WorkspaceSidebarFrame variant="sidebar" collapsible="icon" {...props}>
        <WorkspaceSidebarContents />
      </WorkspaceSidebarFrame>
    </ThreadDeleteDialogProvider>
  );
}

function WorkspaceSidebarContents() {
  const isSidebarOpen = useWorkspaceSidebarExpanded();
  const { locale } = useI18n();
  const { isMobile } = useSidebar();
  const threadsQuery = useInfiniteThreads({
    archived:
      env.NEXT_PUBLIC_STATIC_WEBSITE_ONLY === "true" ? undefined : false,
  });
  const hasAnyThreads = Boolean(
    threadsQuery.data?.pages.some((p) => p.length > 0),
  );
  const showEmptyChatsHint =
    isSidebarOpen &&
    !threadsQuery.isLoading &&
    !threadsQuery.isError &&
    !hasAnyThreads;
  return (
    <>
      <SidebarHeader className="py-0">
        <WorkspaceHeader />
      </SidebarHeader>
      <SidebarContent>
        <WorkspaceNavChatList />
        {isSidebarOpen && <RecentChatList />}
        {showEmptyChatsHint && (
          <SidebarEmptyChatsHint zh={locale === "zh-CN"} />
        )}
        <Disclosure data-testid="sidebar-more" className="dm-sidebar-more">
          <DisclosureTrigger>
            {dmCopy(locale === "zh-CN", "common.more")}
          </DisclosureTrigger>
          <WorkspaceAdvancedNav />
          <PluginNavigation />
          <WorkspaceChannelsList />
          {isSidebarOpen && <ProjectsSection />}
        </Disclosure>
      </SidebarContent>
      <SidebarFooter>
        <WorkspaceNavMenu />
      </SidebarFooter>
      {!isMobile && <SidebarRail />}
    </>
  );
}
