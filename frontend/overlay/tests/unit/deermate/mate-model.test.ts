import { describe, expect, it } from "@rstest/core";

import {
  formatDeadlineText,
  mapItemToBoardColumn,
  resolveShortcutAction,
  shouldShowExecutor,
  stepProgressClass,
  type DelegationItem,
  type DelegationStep,
} from "@/components/deermate/mate/model";

const baseStep: DelegationStep = {
  id: "stp_1",
  item_id: "itm_1",
  seq: 1,
  title: "查外部资料",
  kind: "research",
  access_mode: "read_only",
  estimated_calls: 1,
  adapter_id: "research",
  device_name: "云端",
  state: "running",
  executor_visible: false,
  wait_for_device: false,
  revision: 1,
  created_at: 1800000000,
  updated_at: 1800000000,
};

const baseItem: DelegationItem = {
  id: "itm_1",
  template: "decision",
  title: "任务队列要不要换 Postgres",
  goal: "评估 SQLite 与 Postgres",
  brief_status: "admitted",
  item_state: "running",
  brief: {
    goal: "评估 SQLite 与 Postgres",
    deliverable_desc: "技术决策",
    permission_summary: "全部只读",
    read_only: true,
    has_outbound: false,
    estimated_minutes: 15,
    estimated_calls: 3,
    when_to_ask: "两个方案差不多时",
    assumptions: [],
    questions: [],
  },
  delivery: {},
  steps: [baseStep],
  decisions: [],
  revision: 1,
  created_at: 1800000000,
  updated_at: 1800000000,
  quarantined: false,
};

describe("mate model pure helpers", () => {
  it("maps 5 item states to 3 live board columns plus ended", () => {
    expect(mapItemToBoardColumn({ item_state: "preparing" })).toBe("active");
    expect(mapItemToBoardColumn({ item_state: "running" })).toBe("active");
    expect(mapItemToBoardColumn({ item_state: "needs_you" })).toBe("needs_you");
    expect(mapItemToBoardColumn({ item_state: "delivered" })).toBe("delivered");
    expect(mapItemToBoardColumn({ item_state: "ended" })).toBe("ended");
  });

  it("enforces FR-DL-11 executor visibility rules", () => {
    expect(shouldShowExecutor(baseItem, baseStep, "item")).toBe(false);
    expect(shouldShowExecutor(baseItem, baseStep, "process")).toBe(true);
    expect(
      shouldShowExecutor(
        { ...baseItem, brief: { ...baseItem.brief, explicit_executor: "codex" } },
        baseStep,
        "item",
      ),
    ).toBe(true);
    expect(
      shouldShowExecutor(baseItem, { ...baseStep, state: "failed" }, "item"),
    ).toBe(true);
    expect(
      shouldShowExecutor(
        baseItem,
        { ...baseStep, access_mode: "outbound" },
        "item",
      ),
    ).toBe(true);
    expect(
      shouldShowExecutor(
        {
          ...baseItem,
          delivery: { divergences: [{ summary: "conflict", agents: ["research", "codex"] }] },
        },
        baseStep,
        "item",
      ),
    ).toBe(true);
  });

  it("formats default-continue deadline in minutes, never seconds", () => {
    const now = Date.UTC(2026, 11, 24, 9, 0, 0);
    const deadline = Math.floor(now / 1000) + 20 * 60;
    const zh = formatDeadlineText(deadline, "UTC", true, now);
    expect(zh.clockText).toBe("09:20");
    expect(zh.remainingText).toBe("还剩 20 分钟");
    expect(zh.expired).toBe(false);

    const en = formatDeadlineText(deadline + 90 * 60, "UTC", false, now);
    expect(en.remainingText).toContain("1h 50m");
    expect(en.remainingText).not.toMatch(/\d+s/);

    const due = formatDeadlineText(Math.floor(now / 1000) - 10, "UTC", true, now);
    expect(due.expired).toBe(true);
  });

  it("computes discrete progress classes without inline styles", () => {
    expect(stepProgressClass([])).toBe("w-0");
    expect(stepProgressClass([{ ...baseStep, state: "running" }])).toBe("w-1/2");
    expect(stepProgressClass([{ ...baseStep, state: "completed" }])).toBe("w-full");
  });

  it("routes keyboard shortcuts safely without single-key approve", () => {
    const idleCtx = {
      isTyping: false,
      paletteOpen: false,
      splitOpen: false,
      drawerOpen: false,
      shortcutsOpen: false,
      drawerHasDecision: false,
    };
    expect(resolveShortcutAction({ key: "k", metaKey: true }, idleCtx)).toEqual({
      type: "open_palette",
    });
    expect(resolveShortcutAction({ key: "/" }, idleCtx)).toEqual({
      type: "focus_composer",
    });
    expect(resolveShortcutAction({ key: "j" }, idleCtx)).toEqual({
      type: "move_focus",
      delta: 1,
    });
    expect(resolveShortcutAction({ key: "k" }, idleCtx)).toEqual({
      type: "move_focus",
      delta: -1,
    });
    // Single keys blocked while typing
    expect(resolveShortcutAction({ key: "j" }, { ...idleCtx, isTyping: true })).toBeNull();
    expect(resolveShortcutAction({ key: "1" }, { ...idleCtx, isTyping: true })).toBeNull();
    // Cmd/Ctrl+Enter confirms split brief
    expect(
      resolveShortcutAction({ key: "Enter", metaKey: true }, { ...idleCtx, splitOpen: true }),
    ).toEqual({ type: "confirm_brief" });
    // 1 / 2 selects options only when drawer shows a decision
    expect(
      resolveShortcutAction(
        { key: "1" },
        { ...idleCtx, drawerOpen: true, drawerHasDecision: true },
      ),
    ).toEqual({ type: "choose_option", optionIndex: 0 });
    expect(
      resolveShortcutAction(
        { key: "1" },
        { ...idleCtx, drawerOpen: true, drawerHasDecision: false },
      ),
    ).toBeNull();
    // No single-key shortcut maps to approve
    expect(resolveShortcutAction({ key: "a" }, { ...idleCtx, drawerOpen: true })).toBeNull();
    expect(resolveShortcutAction({ key: "p" }, { ...idleCtx, drawerOpen: true })).toBeNull();
    expect(resolveShortcutAction({ key: "y" }, { ...idleCtx, drawerOpen: true })).toBeNull();
  });
});
