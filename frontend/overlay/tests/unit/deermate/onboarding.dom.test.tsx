import { afterEach, expect, rs, test } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  AssistantStarterPromptsCard,
  ChatsEmptyOnboarding,
  MemoryEmptyOnboarding,
  WorkEmptyOnboarding,
  WorkspaceOnboardingCard,
} from "@/components/deermate/patterns/onboarding-surfaces";
import { zhCN } from "@/core/i18n/locales/zh-CN";

rs.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
  }) => {
    void prefetch;
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  },
}));

rs.mock("@/core/i18n/hooks", () => ({
  useI18n: () => ({
    locale: "zh-CN",
    t: zhCN,
  }),
}));

afterEach(() => {
  cleanup();
});

test("WorkspaceOnboardingCard displays 3-step checklist, triggers model dialog, and keeps unconfigured model reminder when collapsed", () => {
  const onOpenModels = rs.fn();
  const onToggle = rs.fn();

  const { rerender } = render(
    <WorkspaceOnboardingCard
      zh
      modelsCount={0}
      hasMemories={false}
      collapsed={false}
      onToggleCollapsed={onToggle}
      onOpenModels={onOpenModels}
    />,
  );

  expect(screen.getByTestId("assistant-onboarding")).toBeTruthy();
  expect(screen.getByText(/0 \/ 3/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /配置对话模型/ }));
  expect(onOpenModels).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: "收起引导" }));
  expect(onToggle).toHaveBeenCalledTimes(1);

  // When collapsed with 0 models, compact model notice stays visible
  rerender(
    <WorkspaceOnboardingCard
      zh
      modelsCount={0}
      hasMemories={false}
      collapsed
      onToggleCollapsed={onToggle}
      onOpenModels={onOpenModels}
    />,
  );
  expect(screen.getByTestId("assistant-onboarding-collapsed")).toBeTruthy();

  // Once a model is connected and collapsed=true, it hides cleanly
  rerender(
    <WorkspaceOnboardingCard
      zh
      modelsCount={1}
      hasMemories={false}
      collapsed
      onToggleCollapsed={onToggle}
      onOpenModels={onOpenModels}
    />,
  );
  expect(screen.queryByTestId("assistant-onboarding-collapsed")).toBeNull();
  expect(screen.queryByTestId("assistant-onboarding")).toBeNull();
});

test("AssistantStarterPromptsCard prefills composer via onSelectPrompt when clicking a scenario card", () => {
  const onSelectPrompt = rs.fn();
  render(<AssistantStarterPromptsCard zh onSelectPrompt={onSelectPrompt} />);

  fireEvent.click(screen.getByTestId("starter-card-daily"));
  expect(onSelectPrompt).toHaveBeenCalledTimes(1);
  expect(onSelectPrompt.mock.calls[0]?.[0]).toContain("三项工作重点");

  fireEvent.click(screen.getByTestId("starter-card-continuity"));
  expect(onSelectPrompt).toHaveBeenCalledTimes(2);
  expect(onSelectPrompt.mock.calls[1]?.[0]).toContain("避坑教训");
});

test("MemoryEmptyOnboarding supports one-click template prefill and search reset", () => {
  const onSelectTemplate = rs.fn();
  const onClearQuery = rs.fn();

  const { rerender } = render(
    <MemoryEmptyOnboarding
      zh
      hasQuery={false}
      onClearQuery={onClearQuery}
      onSelectTemplate={onSelectTemplate}
    />,
  );

  fireEvent.click(screen.getByTestId("memory-template-concise"));
  expect(onSelectTemplate).toHaveBeenCalledTimes(1);
  expect(onSelectTemplate.mock.calls[0]?.[0]).toContain("先给结论");

  rerender(
    <MemoryEmptyOnboarding
      zh
      hasQuery
      onClearQuery={onClearQuery}
      onSelectTemplate={onSelectTemplate}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "清空检索词" }));
  expect(onClearQuery).toHaveBeenCalledTimes(1);
});

test("WorkEmptyOnboarding and ChatsEmptyOnboarding render first-run and filter-reset states", () => {
  const onReset = rs.fn();
  const { rerender } = render(
    <WorkEmptyOnboarding
      zh
      isAdmin
      isFiltered={false}
      onResetFilter={onReset}
    />,
  );
  expect(screen.getByTestId("work-empty-onboarding")).toBeTruthy();
  expect(screen.getByRole("link", { name: /管理设备授权/ })).toBeTruthy();

  rerender(
    <WorkEmptyOnboarding zh isAdmin isFiltered onResetFilter={onReset} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "重置搜索与筛选" }));
  expect(onReset).toHaveBeenCalledTimes(1);

  const onClearChats = rs.fn();
  render(
    <ChatsEmptyOnboarding
      zh
      archived={false}
      isSearching={false}
      onClearSearch={onClearChats}
    />,
  );
  expect(screen.getByTestId("chats-empty-onboarding")).toBeTruthy();
});
