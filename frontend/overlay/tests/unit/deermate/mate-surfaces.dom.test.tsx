import { afterEach, describe, expect, it, rstest } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type {
  AttentionQueueItem,
  DelegationDecision,
  DelegationItem,
} from "@/components/deermate/mate/model";
import {
  MateLiveBoard,
  MateUndoBar,
} from "@/components/deermate/patterns/mate-board-surfaces";
import {
  MateCommandPalette,
  MateShortcutsDialog,
} from "@/components/deermate/patterns/mate-command-palette";
import { MateSplitDelegation } from "@/components/deermate/patterns/mate-delegation-surfaces";
import {
  MateCodeDeliverable,
  MateDecisionActionCard,
  MateDecisionDeliverable,
} from "@/components/deermate/patterns/mate-deliverable-surfaces";
import { MateDetailDrawer } from "@/components/deermate/patterns/mate-detail-drawer";

rstest.mock("next/link", () => ({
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

rstest.mock("@/core/i18n/hooks", () => ({
  useI18n: () => ({ locale: "zh-CN" }),
}));

afterEach(() => cleanup());

const sampleDraftItem: DelegationItem = {
  id: "itm_draft",
  template: "decision",
  title: "任务队列要不要换 Postgres",
  goal: "评估 SQLite 与 Postgres",
  brief_status: "draft",
  item_state: "preparing",
  brief: {
    goal: "评估 SQLite 与 Postgres",
    deliverable_desc: "技术决策：建议 + 3 条理由 + 来源",
    permission_summary: "全部只读，不改文件，不对外发",
    read_only: true,
    has_outbound: false,
    estimated_minutes: 15,
    estimated_calls: 3,
    when_to_ask: "两个方案差不多时请你定",
    assumptions: ["按当前单机部署规模评估"],
    questions: [
      {
        id: "scale",
        prompt: "按什么规模评估？",
        default_key: "single_host",
        options: [
          { key: "single_host", label: "当前单机部署" },
          { key: "multi_host", label: "未来多主机" },
        ],
      },
    ],
  },
  delivery: {},
  steps: [
    {
      id: "stp_1",
      item_id: "itm_draft",
      seq: 1,
      title: "查外部资料",
      kind: "research",
      access_mode: "read_only",
      estimated_calls: 1,
      adapter_id: "research",
      device_name: "云端",
      state: "running",
      logs: ["fetching sqlite docs"],
      executor_visible: false,
      wait_for_device: false,
      revision: 1,
      created_at: 1800000000,
      updated_at: 1800000000,
    },
    {
      id: "stp_2",
      item_id: "itm_draft",
      seq: 2,
      title: "看仓库现状",
      kind: "repo_read",
      access_mode: "read_only",
      estimated_calls: 1,
      adapter_id: "codex",
      device_name: "MacBook Pro",
      state: "pending",
      executor_visible: false,
      wait_for_device: false,
      revision: 1,
      created_at: 1800000000,
      updated_at: 1800000000,
    },
  ],
  decisions: [],
  revision: 1,
  created_at: 1800000000,
  updated_at: 1800000000,
  quarantined: false,
};

const sampleQueue: AttentionQueueItem[] = [
  {
    id: "dec:dec_1",
    kind: "decide",
    title: "两个方案差不多",
    summary: "请选择方向",
    consequence: "超时未回复，Mate 将按建议继续（只读）",
    item_id: "itm_run",
    item_title: "队列评估",
    template: "decision",
    decision_id: "dec_1",
    deadline_at: 1800001200,
    allow_default_continue: true,
    recommended_key: "A",
    options: [
      { key: "A", label: "保持 SQLite", recommended: true },
      { key: "B", label: "迁 Postgres" },
    ],
    created_at: 1800000000,
  },
];

describe("Mate UI surfaces (Slice 2)", () => {
  it("renders MateLiveBoard across loading, empty, error, partial, quarantined, and normal states", () => {
    const baseProps = {
      zh: true,
      timezone: "UTC",
      items: [],
      endedCount: 0,
      attentionQueue: [],
      loading: true,
      itemsError: "",
      queueError: "",
      quarantined: false,
      canMutate: true,
      focusedCardId: null,
      announcement: "",
      onRetry: rstest.fn(),
      onOpenItem: rstest.fn(),
      onOpenPolicyInspect: rstest.fn(),
      onQuickPickOption: rstest.fn(),
      onQueueApprove: rstest.fn(),
      onQueueReject: rstest.fn(),
      onQuickRecover: rstest.fn(),
      onAdoptItem: rstest.fn(),
      onOpenEnvironmentSettings: rstest.fn(),
      onOpenModelSettings: rstest.fn(),
      modelsCount: 0,
    };

    const { rerender } = render(<MateLiveBoard {...baseProps} />);
    expect(screen.getByTestId("mate-board-loading")).toBeTruthy();

    rerender(<MateLiveBoard {...baseProps} loading={false} />);
    expect(screen.getByTestId("mate-board-empty")).toBeTruthy();
    expect(screen.getByText(/还没有交给 Mate 的事/)).toBeTruthy();

    rerender(
      <MateLiveBoard {...baseProps} loading={false} itemsError="读取失败" />,
    );
    expect(screen.getByText("读取失败")).toBeTruthy();

    rerender(
      <MateLiveBoard
        {...baseProps}
        loading={false}
        items={[sampleDraftItem]}
        attentionQueue={sampleQueue}
        queueError="部分失败"
        quarantined
      />,
    );
    expect(screen.getByTestId("mate-quarantine-banner")).toBeTruthy();
    expect(screen.getByTestId("mate-partial-queue-error")).toBeTruthy();
    expect(screen.getByTestId("mate-live-board")).toBeTruthy();
    expect(screen.getByTestId("mate-queue-card-decide")).toBeTruthy();
  });

  it("supports inline brief editing, defaults, adding steps, and admission errors in MateSplitDelegation", () => {
    const onSaveBrief = rstest.fn();
    const onConfirm = rstest.fn();
    const onAbandon = rstest.fn();

    render(
      <MateSplitDelegation
        zh
        item={{
          ...sampleDraftItem,
          brief: {
            ...sampleDraftItem.brief,
            admission_error: "MacBook Pro 离线",
          },
        }}
        open
        busy={false}
        error=""
        onOpenChange={rstest.fn()}
        onSaveBrief={onSaveBrief}
        onConfirm={onConfirm}
        onAbandon={onAbandon}
      />,
    );

    expect(screen.getByTestId("mate-split-admission-error").textContent).toContain(
      "MacBook Pro 离线",
    );
    fireEvent.click(screen.getByText("按默认"));
    expect(onSaveBrief).toHaveBeenCalledWith({ apply_defaults: true });

    fireEvent.click(screen.getByTestId("mate-brief-add-step"));
    expect(onSaveBrief).toHaveBeenCalledWith(
      expect.objectContaining({
        steps: expect.arrayContaining([
          expect.objectContaining({ title: "补充核对一步" }),
        ]),
      }),
    );

    fireEvent.click(screen.getByTestId("mate-split-confirm"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("mate-split-abandon"));
    expect(onAbandon).toHaveBeenCalledTimes(1);
  });

  it("hides executors in Item view, reveals them in Process view, and sends stop once without resend", () => {
    const onStop = rstest.fn();
    const onRecoverStep = rstest.fn();

    const { rerender } = render(
      <MateDetailDrawer
        zh
        item={{
          ...sampleDraftItem,
          brief_status: "admitted",
          item_state: "running",
        }}
        open
        canMutate
        busy={false}
        onOpenChange={rstest.fn()}
        onStop={onStop}
        onRecoverStep={onRecoverStep}
      />,
    );

    expect(screen.queryByTestId("mate-step-executor-1")).toBeNull();
    fireEvent.click(screen.getByTestId("mate-drawer-stop"));
    expect(onStop).toHaveBeenCalledWith("itm_draft");

    // Switch to Process view -> reveals executor, device, and logs
    fireEvent.mouseDown(screen.getByRole("tab", { name: "查看过程" }), {
      button: 0,
      ctrlKey: false,
    });
    const proc = screen.getByTestId("mate-drawer-process-view");
    expect(proc.textContent).toContain("research");
    expect(proc.textContent).toContain("fetching sqlite docs");

    // Stop requested state shows banner and NO resend stop button
    rerender(
      <MateDetailDrawer
        zh
        item={{
          ...sampleDraftItem,
          brief_status: "admitted",
          item_state: "needs_you",
          needs_reason: "stop_requested",
          stop_requested_at: 1800000100,
        }}
        open
        canMutate
        busy={false}
        onOpenChange={rstest.fn()}
        onStop={onStop}
        onRecoverStep={onRecoverStep}
      />,
    );
    fireEvent.mouseDown(screen.getByRole("tab", { name: "事项" }), {
      button: 0,
      ctrlKey: false,
    });
    expect(screen.getByTestId("mate-drawer-stopping-banner")).toBeTruthy();
    expect(screen.queryByTestId("mate-drawer-stop")).toBeNull();

    // Outcome unknown opens explicit reconcile dialog
    rerender(
      <MateDetailDrawer
        zh
        item={{
          ...sampleDraftItem,
          brief_status: "admitted",
          item_state: "needs_you",
          needs_reason: "outcome_unknown",
          steps: [{ ...sampleDraftItem.steps[0]!, state: "outcome_unknown" }],
        }}
        open
        canMutate
        busy={false}
        onOpenChange={rstest.fn()}
        onStop={onStop}
        onRecoverStep={onRecoverStep}
      />,
    );
    fireEvent.click(screen.getByTestId("mate-drawer-reconcile-btn"));
    fireEvent.click(screen.getByTestId("mate-reconcile-done"));
    expect(onRecoverStep).toHaveBeenCalledWith(
      "itm_draft",
      "stp_1",
      "reconcile_done",
    );
  });

  it("supports palette filtering, delegate fallback, shortcuts dialog, and undo bar", () => {
    const onDelegateText = rstest.fn();
    const onUndo = rstest.fn();

    render(
      <>
        <MateCommandPalette
          zh
          open
          items={[sampleDraftItem]}
          onOpenChange={rstest.fn()}
          onDelegateText={onDelegateText}
          onFocusComposer={rstest.fn()}
          onOpenNextNeeds={rstest.fn()}
          onToggleTheme={rstest.fn()}
          onOpenShortcuts={rstest.fn()}
          onOpenItem={rstest.fn()}
        />
        <MateShortcutsDialog zh open onOpenChange={rstest.fn()} />
        <MateUndoBar
          zh
          pending={{
            id: "u1",
            label: "将在 5 秒后批准外发",
            remainingSec: 5,
            kind: "approve",
          }}
          onUndo={onUndo}
        />
      </>,
    );

    const input = screen.getByTestId("mate-palette-input");
    fireEvent.change(input, { target: { value: "排查登录超时" } });
    fireEvent.click(screen.getByTestId("mate-palette-delegate-fallback"));
    expect(onDelegateText).toHaveBeenCalledWith("排查登录超时");

    expect(screen.getByTestId("mate-shortcuts-dialog").textContent).toContain(
      "仅支持点击",
    );
    fireEvent.click(screen.getByTestId("mate-undo-button"));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("renders MateDecisionActionCard across eligible countdown, quiet-paused, and held states", () => {
    const onChoose = rstest.fn();
    const onHold = rstest.fn();
    const onUpdateDeadline = rstest.fn();
    const baseDec: DelegationDecision = {
      id: "dec_1",
      item_id: "itm_draft",
      kind: "choice",
      title: "选哪个方案？",
      prompt: "两个方案接近",
      options: [
        { key: "A", label: "保持 SQLite", recommended: true },
        { key: "B", label: "切换 Postgres" },
      ],
      recommended_key: "A",
      allow_default_continue: true,
      timeout_sec: 1800,
      deadline_at: Math.floor(Date.now() / 1000) + 1800,
      quiet_paused: false,
      user_held: false,
      state: "pending",
      revision: 1,
      created_at: 1800000000,
      updated_at: 1800000000,
    };

    const { rerender } = render(
      <MateDecisionActionCard
        zh
        decision={baseDec}
        timezone="UTC"
        canMutate
        quarantined={false}
        busy={false}
        onChoose={onChoose}
        onHold={onHold}
        onUpdateDeadline={onUpdateDeadline}
      />,
    );
    expect(screen.getByTestId("mate-decision-countdown")).toBeTruthy();
    fireEvent.click(screen.getByTestId("mate-decision-option-A"));
    expect(onChoose).toHaveBeenCalledWith("A");
    fireEvent.click(screen.getByTestId("mate-decision-hold"));
    expect(onHold).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("mate-decision-extend-2h"));
    expect(onUpdateDeadline).toHaveBeenCalledWith(7200);

    // Quiet paused -> hides countdown, shows pause note
    rerender(
      <MateDecisionActionCard
        zh
        decision={{ ...baseDec, quiet_paused: true, deadline_at: 0 }}
        timezone="UTC"
        canMutate
        quarantined={false}
        busy={false}
        onChoose={onChoose}
        onHold={onHold}
        onUpdateDeadline={onUpdateDeadline}
      />,
    );
    expect(screen.getByTestId("mate-decision-quiet-note")).toBeTruthy();
    expect(screen.queryByTestId("mate-decision-countdown")).toBeNull();

    // Non-eligible / user-held -> hides countdown and hold/extend buttons
    rerender(
      <MateDecisionActionCard
        zh
        decision={{
          ...baseDec,
          allow_default_continue: false,
          user_held: true,
          deadline_at: 0,
        }}
        timezone="UTC"
        canMutate
        quarantined={false}
        busy={false}
        onChoose={onChoose}
        onHold={onHold}
        onUpdateDeadline={onUpdateDeadline}
      />,
    );
    expect(screen.getByTestId("mate-decision-no-default")).toBeTruthy();
    expect(screen.queryByTestId("mate-decision-countdown")).toBeNull();
    expect(screen.queryByTestId("mate-decision-hold")).toBeNull();
  });

  it("renders MateDecisionDeliverable with defaulted banner, untrusted external tag, divergences, prior snapshot, and actions", () => {
    const onSwitchChoice = rstest.fn();
    const onRemindNextWeek = rstest.fn();
    const onAdopt = rstest.fn();
    const onRevise = rstest.fn();

    const item: DelegationItem = {
      ...sampleDraftItem,
      brief_status: "admitted",
      item_state: "delivered",
      decisions: [
        {
          id: "dec_1",
          item_id: "itm_draft",
          kind: "choice",
          title: "选哪个方案？",
          prompt: "两个方案接近",
          options: [
            { key: "A", label: "保持 SQLite", recommended: true },
            { key: "B", label: "切换 Postgres" },
          ],
          recommended_key: "A",
          allow_default_continue: true,
          timeout_sec: 1800,
          deadline_at: 0,
          quiet_paused: false,
          user_held: false,
          state: "defaulted",
          chosen_key: "A",
          chosen_by: "timeout_default",
          revision: 2,
          created_at: 1800000000,
          updated_at: 1800000000,
        },
      ],
      delivery: {
        template: "decision",
        conclusion: "建议先保留 SQLite WAL",
        confidence: "medium",
        reasons: ["单机部署足够", "迁移成本高", "回滚简单"],
        sources: [
          {
            kind: "external",
            label: "SQLite WAL Docs",
            url: "https://sqlite.org/wal.html",
            untrusted_reference: true,
          },
          {
            kind: "repo",
            label: "store.go",
            ref: "backend/store.go:10",
            untrusted_reference: false,
          },
        ],
        divergences: [
          {
            summary: "并发写上限估计不一致",
            agents: ["research", "codex"],
          },
        ],
        unknowns: ["未压测 100 并发写入"],
        defaulted_without_confirmation: true,
        defaulted_choice: "A",
        prior_deliverables: [
          {
            version: 1,
            choice_key: "A",
            conclusion: "旧版本结论",
            reasons: ["旧理由"],
            sources: [],
            created_at: 1800000000,
          },
        ],
      },
    };

    render(
      <MateDecisionDeliverable
        zh
        item={item}
        canMutate
        busy={false}
        onSwitchChoice={onSwitchChoice}
        onRemindNextWeek={onRemindNextWeek}
        onAdopt={onAdopt}
        onRevise={onRevise}
      />,
    );

    expect(screen.getByTestId("mate-defaulted-banner").textContent).toContain(
      "未经你确认",
    );
    expect(screen.getByTestId("mate-source-external").textContent).toContain(
      "外部资料，仅供参考",
    );
    expect(screen.getByTestId("mate-deliver-divergences").textContent).toContain(
      "research / codex",
    );

    fireEvent.click(screen.getByTestId("mate-deliver-switch-choice"));
    expect(onSwitchChoice).toHaveBeenCalledWith("dec_1", "B");

    fireEvent.click(screen.getByTestId("mate-deliver-remind"));
    expect(onRemindNextWeek).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("mate-deliver-adopt"));
    expect(onAdopt).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("mate-deliver-revise"));
    expect(onRevise).toHaveBeenCalledTimes(1);
  });

  it("enforces independent verification display in MateCodeDeliverable", () => {
    const onAdopt = rstest.fn();
    const onRevise = rstest.fn();
    const baseCodeItem: DelegationItem = {
      ...sampleDraftItem,
      template: "code_change",
      brief_status: "admitted",
      item_state: "delivered",
      delivery: {
        template: "code_change",
        summary: "补充队列单测",
        files: [{ path: "backend/queue.go", additions: 12, deletions: 3 }],
        diff: "+ return nil",
        validation: {
          verified_by_deermate: false,
          status: "passed",
          command: "go test ./...",
        },
      },
    };

    const { rerender } = render(
      <MateCodeDeliverable
        zh
        item={baseCodeItem}
        canMutate
        busy={false}
        onAdopt={onAdopt}
        onRevise={onRevise}
      />,
    );
    // Executor self-claim (verified_by_deermate=false) MUST NOT show verified passed.
    expect(screen.getByTestId("mate-code-validation").textContent).toContain(
      "尚未完成独立重跑",
    );

    // Real DeerMate independent verification displays passed badge.
    rerender(
      <MateCodeDeliverable
        zh
        item={{
          ...baseCodeItem,
          delivery: {
            ...baseCodeItem.delivery,
            validation: {
              verified_by_deermate: true,
              status: "passed",
              command: "go test ./...",
              exit_code: 0,
            },
          },
        }}
        canMutate
        busy={false}
        onAdopt={onAdopt}
        onRevise={onRevise}
      />,
    );
    expect(screen.getByTestId("mate-code-validation").textContent).toContain(
      "DeerMate 独立重跑通过",
    );
    fireEvent.click(screen.getByTestId("mate-code-adopt"));
    expect(onAdopt).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("mate-code-revise"));
    expect(onRevise).toHaveBeenCalledTimes(1);
  });
});
