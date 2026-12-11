import { afterEach, expect, rs, test } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  AssistantComposerToolbar,
  AssistantContextCard,
  AssistantQuickPromptsStrip,
} from "@/components/deermate/patterns/assistant-home-surfaces";
import { buildAssistantRecommendations } from "@/components/deermate/patterns/assistant-recommendations";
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
  localStorage.clear();
});

test("AssistantComposerToolbar preserves exact temporary button, links new chat, and shows live memory pill", () => {
  const onTemporary = rs.fn();
  const { rerender } = render(
    <AssistantComposerToolbar
      zh
      creating={false}
      onTemporary={onTemporary}
      memoryEnabled
      autoCaptureEnabled
      staleCount={2}
    />,
  );

  const newTopic = screen.getByRole("link", { name: /开始新话题/ });
  expect(newTopic.getAttribute("href")).toBe("/workspace/chats/new");

  const tempBtn = screen.getByRole("button", {
    name: /^临时对话$/,
  });
  fireEvent.click(tempBtn);
  expect(onTemporary).toHaveBeenCalledTimes(1);

  const pill = screen.getByTestId("assistant-memory-pill");
  expect(pill.getAttribute("href")).toBe("/workspace/memory");
  expect(pill.textContent).toContain("记忆已开启");
  expect(pill.textContent).toContain("2 条待清理");

  rerender(
    <AssistantComposerToolbar
      zh
      creating={false}
      onTemporary={onTemporary}
      memoryEnabled
      autoCaptureEnabled={false}
      staleCount={0}
    />,
  );
  expect(screen.getByTestId("assistant-memory-pill").textContent).toContain(
    "仅用已有记忆",
  );

  rerender(
    <AssistantComposerToolbar
      zh
      creating={false}
      onTemporary={onTemporary}
      memoryEnabled={false}
      autoCaptureEnabled={false}
      staleCount={0}
    />,
  );
  expect(screen.getByTestId("assistant-memory-pill").textContent).toContain(
    "记忆已暂停",
  );
});

test("AssistantQuickPromptsStrip triggers prefill callback without sending", () => {
  const onSelectPrompt = rs.fn();
  render(<AssistantQuickPromptsStrip zh onSelectPrompt={onSelectPrompt} />);

  fireEvent.click(screen.getByTestId("assistant-quick-continuity"));
  expect(onSelectPrompt).toHaveBeenCalledTimes(1);
  expect(onSelectPrompt.mock.calls[0]?.[0]).toContain("避坑教训");
});

test("buildAssistantRecommendations generates grounded lifestyle/lesson/episode actions and enforces memory privacy", () => {
  const recs = buildAssistantRecommendations({
    zh: true,
    memories: [
      {
        id: "m-coffee",
        content: "下午 3 点习惯泡杯美式咖啡离开屏幕歇 10 分钟。",
        scope: "global",
        category: "preference",
      },
      {
        id: "m-mail",
        content: "每天上下班集中回复一轮重要邮件。",
        scope: "global",
        category: "preference",
      },
      {
        id: "m-workout",
        content: "傍晚工作结束后去操场快走或跑步 30 分钟。",
        scope: "global",
        category: "preference",
      },
      {
        id: "m-lesson",
        content: "改完界面一定要先跑 sync_design_tokens 检查。",
        scope: "global",
        category: "lesson",
      },
    ],
    episodes: [
      {
        id: "ep-9",
        work_id: "w-9",
        thread_id: "t-ep-9",
        project_label: "deermate",
        title: "补齐移动端子页面触控热区",
        goal_summary: "完成契约验证",
        outcome_status: "completed",
        validation_status: "completed",
        touched_artifacts: [],
        open_issues: "待核对",
        updated_at: 1733701000,
        archived_at: 0,
      },
    ],
    memoryEnabled: true,
    hour: 15,
  });

  expect(recs.length).toBe(3);
  expect(recs.map((r) => r.topic)).toEqual(["coffee", "mail", "episode"]);
  expect(recs[0]?.sourceKind).toBe("habit");
  expect(recs[0]?.sourceQuote).toContain("美式咖啡");
  expect(recs[2]?.actionKind).toBe("open_thread");

  const paused = buildAssistantRecommendations({
    zh: true,
    memories: [
      {
        id: "m-secret",
        content: "私密习惯：每天去健身房游泳",
        scope: "global",
        category: "preference",
      },
    ],
    episodes: [],
    memoryEnabled: false,
    hour: 18,
  });
  expect(paused.every((r) => r.sourceKind === "rhythm")).toBe(true);
  expect(JSON.stringify(paused)).not.toContain("游泳");
  expect(paused[0]?.topic).toBe("workout");
  expect(paused[0]?.secondaryHabitPrompt).toContain("记住一条习惯");
});

test("AssistantContextCard renders For You recommendations by default, supports prefill/done/restore and switching to habits and episodes tabs", () => {
  const onSelectPrompt = rs.fn();
  const { rerender } = render(
    <AssistantContextCard
      zh
      owner="u-1"
      timezone="Asia/Shanghai"
      onSelectPrompt={onSelectPrompt}
      memories={[
        {
          id: "m-1",
          content: "回答先给结论，每天集中处理一次邮件。",
          scope: "global",
          category: "preference",
        },
        {
          id: "m-2",
          content: "改动前先运行 sync_design_tokens 检查。",
          scope: "global",
          category: "lesson",
        },
      ]}
      memoriesLoading={false}
      memoriesError={false}
      staleCount={2}
      episodes={[
        {
          id: "ep-1",
          work_id: "w-1",
          thread_id: "t-ep-1",
          project_label: "deermate",
          title: "统一控制台视觉令牌与移动端触控尺寸",
          goal_summary: "完成 143 项契约验证并修复浅暗对比度问题",
          outcome_status: "completed",
          validation_status: "passed",
          touched_artifacts: [],
          open_issues: "",
          updated_at: 1733701000,
          archived_at: 0,
        },
      ]}
      episodesLoading={false}
      memoryEnabled
      autoCaptureEnabled
      historyBadge={<span>历史：已就绪</span>}
    />,
  );

  expect(screen.getByText("为你推荐")).toBeTruthy();
  expect(screen.getByTestId("assistant-recommendations").textContent).toContain(
    "集中回复重要邮件",
  );
  expect(screen.getByTestId("assistant-stale-banner").textContent).toContain(
    "2 条备忘可能已过时",
  );
  expect(screen.getByText("历史：已就绪")).toBeTruthy();

  const draftButtons = screen.getAllByRole("button", { name: "填入草稿" });
  expect(draftButtons.length).toBeGreaterThan(0);
  const firstDraftBtn = draftButtons[0];
  if (firstDraftBtn) fireEvent.click(firstDraftBtn);
  expect(onSelectPrompt).toHaveBeenCalledTimes(1);

  const doneButtons = screen.getAllByRole("button", { name: "已完成" });
  const firstDoneBtn = doneButtons[0];
  if (firstDoneBtn) fireEvent.click(firstDoneBtn);
  expect(screen.getByTestId("assistant-rec-handled-bar").textContent).toContain(
    "1 项今日已处理",
  );

  fireEvent.click(screen.getByRole("button", { name: "恢复全部" }));
  expect(screen.queryByTestId("assistant-rec-handled-bar")).toBeNull();

  fireEvent.click(screen.getByRole("tab", { name: "习惯" }));
  expect(screen.getByText("偏好")).toBeTruthy();
  expect(screen.getByText("避坑教训")).toBeTruthy();

  fireEvent.click(screen.getByRole("tab", { name: "最近做过" }));
  const episodesList = screen.getByTestId("assistant-episodes-summary");
  expect(episodesList.textContent).toContain("deermate");
  expect(episodesList.textContent).toContain(
    "统一控制台视觉令牌与移动端触控尺寸",
  );
  expect(episodesList.textContent).toContain("已核对");
  expect(
    screen.getByRole("link", { name: "打开原对话" }).getAttribute("href"),
  ).toBe("/workspace/chats/t-ep-1");

  rerender(
    <AssistantContextCard
      zh
      owner="u-1"
      timezone="Asia/Shanghai"
      memories={[]}
      memoriesLoading={false}
      memoriesError={false}
      staleCount={0}
      episodes={[]}
      episodesLoading={false}
      memoryEnabled
      autoCaptureEnabled
      historyBadge={<span>历史：已就绪</span>}
    />,
  );
  const emptyBox = screen.getByTestId("assistant-episodes-empty");
  expect(emptyBox.textContent).toContain("还没有做完的任务记录");
  expect(
    screen.getByRole("link", { name: "查看我的工作" }).getAttribute("href"),
  ).toBe("/workspace/work");
});
