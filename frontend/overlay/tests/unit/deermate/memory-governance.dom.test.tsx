import { afterEach, expect, rs, test } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  MemoryActiveFactRow,
  MemoryCategoryBadge,
  MemoryComposerCard,
  MemoryConsolidationsView,
  MemoryEpisodesView,
  MemoryFilterToolbar,
  MemoryGovernanceTabs,
  MemoryProfileSettingsSurface,
  MemorySettingsTriggerSummary,
  MemoryStaleArchivedView,
} from "@/components/deermate/patterns/memory-governance-surfaces";
import { Button, Input } from "@/components/deermate/ui";
import { zhCN } from "@/core/i18n/locales/zh-CN";

rs.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

rs.mock("@/core/i18n/hooks", () => ({
  useI18n: () => ({
    locale: "zh-CN",
    t: zhCN,
    changeLocale: rs.fn(),
  }),
}));

afterEach(() => cleanup());

test("MemoryGovernanceTabs switches across 4 views with badge counts", () => {
  const onChange = rs.fn();
  render(
    <MemoryGovernanceTabs
      value="active"
      onChange={onChange}
      staleCount={2}
      episodeCount={3}
      consolidationCount={1}
      zh={true}
    />,
  );
  expect(screen.getByRole("tab", { name: "生效中" })).toBeTruthy();
  const staleTab = screen.getByRole("tab", { name: "待清理与已归档 (2)" });
  fireEvent.click(staleTab);
  expect(onChange).toHaveBeenCalledWith("stale");
});

test("MemoryCategoryBadge renders lesson badge label in Chinese and English", () => {
  const { rerender } = render(
    <MemoryCategoryBadge category="lesson" zh={true} />,
  );
  expect(screen.getByText("避坑教训")).toBeTruthy();
  rerender(<MemoryCategoryBadge category="lesson" zh={false} />);
  expect(screen.getByText("Lesson")).toBeTruthy();
});

test("MemoryStaleArchivedView renders stale reasons and triggers keep/restore callbacks", () => {
  const onArchiveAllStale = rs.fn();
  const onKeep = rs.fn();
  const onArchive = rs.fn();
  const onRestore = rs.fn();
  const onForget = rs.fn();

  render(
    <MemoryStaleArchivedView
      zh={true}
      busy={false}
      staleCandidates={[
        {
          id: "mem_stale_1",
          category: "context",
          scope: "topic:t1",
          status: "active",
          revision: 1,
          updated_at: 1700000000,
          lifecycle_state: "stale_candidate",
          stale_reason: "work_closed",
          content: "本阶段仅重构认证界面",
        },
      ]}
      archived={[
        {
          id: "mem_arch_1",
          category: "preference",
          scope: "personal",
          status: "archived",
          revision: 1,
          updated_at: 1700000000,
          invalid_at: 1700001000,
          lifecycle_state: "archived",
          stale_reason: "ttl_expired",
          content: "旧的周报格式要求",
        },
      ]}
      onArchiveAllStale={onArchiveAllStale}
      onKeep={onKeep}
      onArchive={onArchive}
      onRestore={onRestore}
      onForget={onForget}
    />,
  );

  expect(screen.getByText("关联工作已结束")).toBeTruthy();
  expect(screen.getByText("已过有效期")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "一键归档待清理项" }));
  expect(onArchiveAllStale).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "恢复使用" }));
  expect(onRestore).toHaveBeenCalledWith(
    expect.objectContaining({ id: "mem_arch_1" }),
  );
});

test("MemoryEpisodesView displays artifacts, validation badge, and thread link", () => {
  const onArchiveEpisode = rs.fn();
  render(
    <MemoryEpisodesView
      zh={true}
      busy={false}
      episodes={[
        {
          id: "ep_1",
          work_id: "work_1",
          thread_id: "thread_abc",
          project_label: "deermate",
          title: "重构工作台双时间轴记忆",
          goal_summary: "完成 Go 控制面与 React 视图联调",
          outcome_status: "completed",
          validation_status: "passed",
          touched_artifacts: ["memory_governance.go", "personal-memory.tsx"],
          open_issues: "",
          updated_at: 1700000000,
          archived_at: 0,
        },
      ]}
      onArchiveEpisode={onArchiveEpisode}
    />,
  );

  expect(screen.getByText("重构工作台双时间轴记忆")).toBeTruthy();
  expect(screen.getByText("memory_governance.go")).toBeTruthy();
  const link = screen.getByRole("link", { name: "查看原对话" });
  expect(link.getAttribute("href")).toBe("/workspace/chats/thread_abc");
});

test("MemoryConsolidationsView displays receipt counts and dispatches trigger and undo", () => {
  const onTrigger = rs.fn();
  const onUndoRun = rs.fn();
  const onUndoAction = rs.fn();

  render(
    <MemoryConsolidationsView
      zh={true}
      manualRemaining={2}
      manualLimit={2}
      modelConfigured={true}
      busy={false}
      runs={[
        {
          id: "cons_1",
          trigger_kind: "manual",
          status: "completed",
          provider_state: "completed",
          input_count: 4,
          receipt: {
            merged: 1,
            superseded: 0,
            archived: 1,
            lessons_added: 1,
            checked: 4,
          },
          created_at: 1700000000,
          actions: [
            {
              id: "ca_1",
              run_id: "cons_1",
              action_kind: "extract_lesson",
              source_fact_ids: ["mem_src_1"],
              target_fact_id: "mem_lesson_1",
              target_content: "修改数据库表前先运行离线迁移测试",
              source_previews: ["上次改 schema 后没有测 Python DDL 提取"],
              reason: "从历史排障沉淀为长期避坑教训",
              undone_at: 0,
            },
          ],
        },
      ]}
      onTrigger={onTrigger}
      onUndoRun={onUndoRun}
      onUndoAction={onUndoAction}
    />,
  );

  fireEvent.click(screen.getByTestId("memory-consolidate-trigger"));
  expect(onTrigger).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "撤销此项" }));
  expect(onUndoAction).toHaveBeenCalledWith("cons_1", "ca_1");
  fireEvent.click(screen.getByRole("button", { name: "撤销本次整理" }));
  expect(onUndoRun).toHaveBeenCalledWith("cons_1");
});

test("MemorySettingsTriggerSummary & MemoryProfileSettingsSurface preserve exact switch labels", () => {
  const onToggle = rs.fn();
  render(
    <div>
      <MemorySettingsTriggerSummary
        label="个性化设置与记忆开关"
        memoryEnabled={true}
        episodeRecallEnabled={true}
        zh={true}
      />
      <MemoryProfileSettingsSurface
        zh={true}
        nameField={<Input value="Lina" onChange={rs.fn()} />}
        timezoneId="tz-input"
        timezoneLabel="时区"
        timezoneInput={<Input id="tz-input" value="Asia/Shanghai" onChange={rs.fn()} />}
        timezoneAutoButton={<Button type="button">使用设备时区</Button>}
        switchItems={[
          {
            id: "mem-enabled",
            label: "回答时使用已有记忆",
            description: "关闭后不会引用",
            checked: false,
            disabled: false,
            onCheckedChange: onToggle,
          },
        ]}
        scheduleLabel="整理我的记忆节奏"
        scheduleDescription="仅在启用记忆时运行"
        scheduleControl={<span>off</span>}
        saveAction={<Button type="submit">保存个人设置</Button>}
      />
    </div>,
  );
  expect(screen.getByText("已开启记忆辅助")).toBeTruthy();
  expect(screen.getByText("关联历史任务")).toBeTruthy();
  const toggle = screen.getByLabelText("回答时使用已有记忆");
  fireEvent.click(toggle);
  expect(onToggle).toHaveBeenCalledWith(true);
});

test("MemoryFilterToolbar clear, MemoryActiveFactRow actions, and MemoryComposerCard badge work", () => {
  const onClear = rs.fn();
  const onEdit = rs.fn();
  render(
    <div>
      <MemoryFilterToolbar
        zh={true}
        searchText="Go"
        onSearchTextChange={rs.fn()}
        onSubmitSearch={(e) => e.preventDefault()}
        onClearSearch={onClear}
        scopeControl={<span>all</span>}
      />
      <ul>
        <MemoryActiveFactRow
          zh={true}
          index={2}
          animateEnter={true}
          content="回答尽量先给结论"
          category="preference"
          scopeText="个人偏好"
          versionText="版本 1"
          expired={false}
          actionDisabled={false}
          onSource={rs.fn()}
          onEdit={onEdit}
          moreMenu={<span>more</span>}
        />
      </ul>
      <MemoryComposerCard
        zh={true}
        editing={true}
        contentLength={12}
        onSubmit={(e) => e.preventDefault()}
      >
        <span>fields</span>
      </MemoryComposerCard>
    </div>,
  );
  fireEvent.click(screen.getByRole("button", { name: "清空筛选" }));
  expect(onClear).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "编辑" }));
  expect(onEdit).toHaveBeenCalled();
  expect(screen.getByText("正在修改")).toBeTruthy();
  expect(screen.getByText("12 / 1000")).toBeTruthy();
});
