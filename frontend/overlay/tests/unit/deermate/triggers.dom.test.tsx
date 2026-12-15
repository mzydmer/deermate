import { afterEach, describe, expect, it, rstest } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import { InboxTopBarButton } from "@/components/deermate/patterns/inbox-surfaces";
import {
  TriggerQuickComposer,
  TriggerResultsPanel,
  TriggerTimeline,
} from "@/components/deermate/patterns/trigger-board";
import {
  TriggerEmptyState,
  TriggerFormDialog,
  type TriggerTemplateDraft,
} from "@/components/deermate/patterns/trigger-surfaces";
import type { TriggerRecord } from "@/components/deermate/triggers/model";

afterEach(() => {
  cleanup();
});

const sampleTrigger: TriggerRecord = {
  id: "trg_sample_01",
  title: "工作日晨间汇总",
  prompt: "梳理今天的重点待办",
  kind: "new_chat_check",
  schedule_type: "cron",
  fire_at: 0,
  cron_expr: "0 9 * * 1-5",
  timezone: "Asia/Shanghai",
  min_interval_sec: 900,
  start_at: 0,
  end_at: 0,
  misfire_policy: "skip",
  skip_if_running: true,
  autonomy_level: "L1",
  origin: "user_ui",
  state: "active",
  next_fire_at: 1800000000,
  last_fired_at: 0,
  consecutive_errors: 0,
  revision: 1,
  created_at: 1799900000,
  updated_at: 1799900000,
};

describe("P1 triggers and proactive inbox UI", () => {
  it("prefills template draft without auto-submitting on empty state", () => {
    const picked: TriggerTemplateDraft[] = [];
    render(
      <TriggerEmptyState
        zh={true}
        quarantined={false}
        onPrefillTemplate={(d) => picked.push(d)}
      />,
    );
    fireEvent.click(screen.getByTestId("trigger-template-morning"));
    expect(picked).toHaveLength(1);
    expect(picked[0]?.kind).toBe("new_chat_check");
    expect(picked[0]?.schedule_type).toBe("cron");
  });

  it("renders timeline rows with plain mode labels and a toggle", () => {
    const onToggle = rstest.fn();
    const onSelect = rstest.fn();
    render(
      <TriggerTimeline
        zh={true}
        groups={{
          groups: [{ bucket: "tomorrow", items: [sampleTrigger] }],
          inactive: [],
          errors: [],
        }}
        selectedId={null}
        busy={false}
        quarantined={false}
        onSelect={onSelect}
        onToggle={onToggle}
        onReenable={rstest.fn()}
      />,
    );
    expect(screen.getByText("工作日晨间汇总")).toBeTruthy();
    expect(screen.getByText("助手代办")).toBeTruthy();
    expect(screen.queryByText("生效中")).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "工作日晨间汇总" }));
    expect(onToggle).toHaveBeenCalledWith(sampleTrigger, "paused");
    fireEvent.click(screen.getByTestId("trigger-row-trg_sample_01"));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("shows a failure banner with re-enable for errored reminders", () => {
    const onReenable = rstest.fn();
    render(
      <TriggerTimeline
        zh={true}
        groups={{
          groups: [],
          inactive: [],
          errors: [{ ...sampleTrigger, state: "error" }],
        }}
        selectedId={null}
        busy={false}
        quarantined={false}
        onSelect={rstest.fn()}
        onToggle={rstest.fn()}
        onReenable={onReenable}
      />,
    );
    expect(screen.getByText("「工作日晨间汇总」上次没跑成功，已暂停。")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "重新开启" }));
    expect(onReenable).toHaveBeenCalledTimes(1);
  });

  it("composer only creates on explicit submit and offers manual fallback", async () => {
    const onCreate = rstest.fn(() => Promise.resolve());
    const onManual = rstest.fn();
    render(
      <TriggerQuickComposer
        zh={true}
        timezone="Asia/Shanghai"
        disabled={false}
        onCreate={onCreate}
        onManual={onManual}
      />,
    );
    const input = screen.getByTestId("trigger-composer-input");
    fireEvent.change(input, { target: { value: "每天 8 点帮我列今天的日程重点" } });
    expect(screen.getByTestId("trigger-composer-preview").textContent).toContain("之后每天");
    expect(onCreate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("trigger-composer-create"));
    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    const payload = (onCreate.mock.calls[0] as unknown as [{ cron_expr: string; kind: string }])[0];
    expect(payload.cron_expr).toBe("0 8 * * *");
    expect(payload.kind).toBe("new_chat_check");

    fireEvent.change(input, { target: { value: "梳理一下项目" } });
    expect(
      screen.getByTestId("trigger-composer-create").hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(screen.getByTestId("trigger-composer-manual"));
    expect(onManual).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: "梳理一下项目" }),
    );
  });

  it("renders the latest run with continue-chat and done actions", () => {
    const onMarkDone = rstest.fn();
    render(
      <TriggerResultsPanel
        zh={true}
        trigger={sampleTrigger}
        runs={[
          {
            id: "run_1",
            trigger_id: sampleTrigger.id,
            scheduled_slot: "slot",
            state: "succeeded",
            thread_id: "thread_1",
            inbox_item_id: "inbox_1",
            summary: "今天先做 3 件事",
            started_at: 1800000000,
            finished_at: 1800000010,
          },
        ]}
        loading={false}
        error=""
        busy={false}
        quarantined={false}
        doneInboxIds={new Set()}
        onRetry={rstest.fn()}
        onRunNow={rstest.fn()}
        onEdit={rstest.fn()}
        onDelete={rstest.fn()}
        onMarkDone={onMarkDone}
      />,
    );
    expect(screen.getByText("今天先做 3 件事")).toBeTruthy();
    expect(screen.getByText("已送达")).toBeTruthy();
    expect(screen.getByRole("link", { name: "接着聊" }).getAttribute("href")).toBe(
      "/workspace/chats/thread_1",
    );
    fireEvent.click(screen.getByRole("button", { name: "完成" }));
    expect(onMarkDone).toHaveBeenCalledWith("inbox_1");
  });

  it("renders TopBar inbox button with unread badge and click callback", () => {
    const onOpen = rstest.fn();
    render(
      <InboxTopBarButton
        zh={true}
        unreadCount={4}
        quietActive={false}
        onOpen={onOpen}
      />,
    );
    expect(screen.getByTestId("topbar-inbox-count").textContent).toBe("4");
    fireEvent.click(screen.getByTestId("topbar-inbox-button"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("creates from the dialog with an auto-derived name and direct model execution", () => {
    const onCreate = rstest.fn();
    render(
      <TriggerFormDialog
        zh={true}
        open={true}
        onOpenChange={rstest.fn()}
        timezone="Asia/Shanghai"
        editing={null}
        initialDraft={null}
        busy={false}
        error=""
        onSubmitCreate={onCreate}
        onSubmitPatch={rstest.fn()}
      />,
    );
    const promptInput = screen.getByTestId("trigger-form-prompt");
    expect(promptInput.hasAttribute("disabled")).toBe(false);
    expect(screen.getByTestId("trigger-form-preview").textContent).toContain("下次提醒");
    fireEvent.change(promptInput, { target: { value: "帮我复查版本发布清单" } });
    fireEvent.click(screen.getByTestId("trigger-form-submit"));
    expect(onCreate).toHaveBeenCalledTimes(1);
    const payload = onCreate.mock.calls[0]?.[0];
    expect(payload.title).toBe("复查版本发布清单");
    expect(payload.prompt).toBe("帮我复查版本发布清单");
    expect(payload.kind).toBe("new_chat_check");
  });
});
