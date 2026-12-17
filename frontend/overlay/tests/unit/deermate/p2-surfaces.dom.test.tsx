import { afterEach, describe, expect, it, rstest } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { AdapterRecordView, DispatchDecision } from "@/components/deermate/agents/model";
import { ExecutionAgentsSurface } from "@/components/deermate/patterns/agent-surfaces";
import {
  CommandPermissionCard,
  ExecutorFallbackNotice,
  ExecutorSwitcherMenu,
} from "@/components/deermate/patterns/chat-agent-surfaces";
import { InboxDrawer } from "@/components/deermate/patterns/inbox-surfaces";
import { OutboundRulesSurface } from "@/components/deermate/patterns/policy-surfaces";
import { TriggerFormDialog } from "@/components/deermate/patterns/trigger-surfaces";
import type { PolicyDecision } from "@/components/deermate/policy/model";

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

afterEach(() => cleanup());

const sampleAdapters: AdapterRecordView[] = [
  {
    device_id: "dev_mac",
    device_name: "Mac Studio",
    device_online: true,
    grant_valid: true,
    adapter_id: "claude_code",
    health: "ready",
    detected_version: "2.1.4",
    enabled: true,
    is_default: true,
    updated_at: 1800000000,
    manifest: {
      id: "claude_code",
      display_name: "Claude Code",
      contract_version: 1,
      kind: "coding",
      capabilities: ["code.read", "code.write.worktree"],
      write_scope: "worktree",
      session_model: "native_root",
      interrupt: "confirmed",
      outbound_actions: ["vcs.push_branch", "vcs.open_pr"],
      evidence: { diff: true, transcript: "summary", validation_hook: true },
      runtime: { binary: "claude", min_version: "1.0.0" },
    },
  },
  {
    device_id: "dev_mac",
    device_name: "Mac Studio",
    device_online: true,
    grant_valid: true,
    adapter_id: "gemini_cli",
    health: "needs_login",
    health_reason: "Run `gemini auth` on Mac Studio",
    detected_version: "0.4.0",
    enabled: true,
    is_default: false,
    updated_at: 1800000000,
    manifest: {
      id: "gemini_cli",
      display_name: "Gemini CLI",
      contract_version: 1,
      kind: "coding",
      capabilities: ["code.read"],
      write_scope: "worktree",
      session_model: "stateless",
      interrupt: "best_effort",
      outbound_actions: [],
      evidence: { diff: true, transcript: "summary", validation_hook: true },
      runtime: { binary: "gemini", min_version: "0.3.0" },
    },
  },
  {
    device_id: "dev_linux",
    device_name: "Ubuntu DevBox",
    device_online: true,
    grant_valid: true,
    adapter_id: "qoder_cli",
    health: "ready",
    detected_version: "1.2.0",
    enabled: true,
    is_default: false,
    updated_at: 1800000000,
    manifest: {
      id: "qoder_cli",
      display_name: "Qoder CLI",
      contract_version: 1,
      kind: "coding",
      capabilities: ["code.read", "code.write.worktree"],
      write_scope: "worktree",
      session_model: "stateless",
      interrupt: "best_effort",
      outbound_actions: ["vcs.push_branch"],
      evidence: { diff: true, transcript: "summary", validation_hook: true },
      runtime: { binary: "qoder", min_version: "1.0.0" },
    },
  },
];

const pendingPushDecision: PolicyDecision = {
  operation_id: "pop_push_1",
  action_kind: "vcs.push_branch",
  adapter: "claude_code",
  intent: {
    action_kind: "vcs.push_branch",
    repository: "mzydmer/deermate",
    branch: "deermate/fix-ui",
    base_branch: "main",
    diff_summary: "1 file changed",
  },
  rule_verdict: "require_approval",
  review_verdict: "require_approval",
  review_reason: "请确认推送分支。",
  state: "pending_approval",
  expires_at: 1800003600,
  revision: 2,
  created_at: 1800000000,
  updated_at: 1800000000,
};

const unknownDecision: PolicyDecision = {
  operation_id: "pop_unknown_2",
  action_kind: "vcs.open_pr",
  adapter: "codex",
  intent: {
    action_kind: "vcs.open_pr",
    repository: "mzydmer/deermate",
    branch: "deermate/pr-x",
    base_branch: "main",
    title: "Add P2 UI",
  },
  rule_verdict: "require_approval",
  state: "outcome_unknown",
  expires_at: 1800003600,
  revision: 3,
  created_at: 1800000000,
  updated_at: 1800000000,
};

describe("P2 UI governance & adapter surfaces", () => {
  it("renders ExecutionAgentsSurface with device tabs, default toggle, and quarantine lock", () => {
    const onSelectDevice = rstest.fn();
    const onToggleEnabled = rstest.fn();
    const onSetDefault = rstest.fn();

    const groups = [
      {
        device_id: "dev_mac",
        device_name: "Mac Studio",
        device_online: true,
        grant_valid: true,
        adapters: sampleAdapters.slice(0, 2),
      },
      {
        device_id: "dev_linux",
        device_name: "Ubuntu DevBox",
        device_online: true,
        grant_valid: true,
        adapters: [sampleAdapters[2]!],
      },
    ];

    const { rerender } = render(
      <ExecutionAgentsSurface
        zh={true}
        groups={groups}
        selectedDeviceId="dev_mac"
        onSelectDevice={onSelectDevice}
        quarantined={false}
        loading={false}
        busy={false}
        loadError=""
        saveError=""
        onRetry={rstest.fn()}
        onToggleEnabled={onToggleEnabled}
        onSetDefault={onSetDefault}
      />,
    );

    expect(screen.getByText("Claude Code")).toBeTruthy();
    expect(screen.getByText("Gemini CLI")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: /Ubuntu DevBox/ }));
    expect(onSelectDevice).toHaveBeenCalledWith("dev_linux");

    rerender(
      <ExecutionAgentsSurface
        zh={true}
        groups={groups}
        selectedDeviceId="dev_linux"
        onSelectDevice={onSelectDevice}
        quarantined={false}
        loading={false}
        busy={false}
        loadError=""
        saveError=""
        onRetry={rstest.fn()}
        onToggleEnabled={onToggleEnabled}
        onSetDefault={onSetDefault}
      />,
    );

    expect(screen.getByText("Qoder CLI")).toBeTruthy();
    fireEvent.click(screen.getByTestId("agent-default-dev_linux-qoder_cli"));
    expect(onSetDefault).toHaveBeenCalledWith(sampleAdapters[2]);

    rerender(
      <ExecutionAgentsSurface
        zh={true}
        groups={groups}
        selectedDeviceId="dev_linux"
        onSelectDevice={onSelectDevice}
        quarantined={true}
        loading={false}
        busy={false}
        loadError=""
        saveError=""
        onRetry={rstest.fn()}
        onToggleEnabled={onToggleEnabled}
        onSetDefault={onSetDefault}
      />,
    );

    expect(screen.getByTestId("agents-quarantine-banner")).toBeTruthy();
    expect(
      screen
        .getByTestId("agent-default-dev_linux-qoder_cli")
        .hasAttribute("disabled"),
    ).toBe(true);
  });

  it("hides L3 in OutboundRulesSurface and keeps GitHub revoke enabled in quarantine", () => {
    const onSaveSettings = rstest.fn();
    const onClearGitHubToken = rstest.fn();

    render(
      <OutboundRulesSurface
        zh={true}
        settings={{
          review_model_enabled: true,
          allowed_repositories: ["mzydmer/deermate"],
          branch_prefix: "deermate/",
          approval_ttl_sec: 86400,
          updated_at: 1800000000,
        }}
        rules={[
          {
            id: "rule_1",
            action_kind: "vcs.push_branch",
            target_pattern: "mzydmer/deermate:*",
            level: "L2",
            daily_limit: 5,
            enabled: true,
            created_at: 1800000000,
            updated_at: 1800000000,
          },
        ]}
        githubConfigured={true}
        githubSource="owner_store"
        quarantined={true}
        loading={false}
        busy={false}
        loadError=""
        saveError=""
        savedNotice={false}
        onRetry={rstest.fn()}
        onSaveSettings={onSaveSettings}
        onSaveGitHubToken={rstest.fn()}
        onClearGitHubToken={onClearGitHubToken}
        onAddRule={rstest.fn()}
        onToggleRule={rstest.fn()}
        onDeleteRule={rstest.fn()}
      />,
    );

    expect(screen.getByTestId("policy-quarantine-banner")).toBeTruthy();
    const options = Array.from(document.querySelectorAll("option")).map((o) =>
      o.getAttribute("value"),
    );
    expect(options).not.toContain("L3");

    const clearBtn = screen.getByTestId("policy-github-clear");
    expect(clearBtn.hasAttribute("disabled")).toBe(false);
    fireEvent.click(clearBtn);
    expect(onClearGitHubToken).toHaveBeenCalledTimes(1);
    expect(
      screen.getByTestId("policy-save-settings").hasAttribute("disabled"),
    ).toBe(true);
  });

  it("pins pending approvals and outcome_unknown resolution inside InboxDrawer", () => {
    const onDecideApproval = rstest.fn();
    const onResolveApproval = rstest.fn();

    render(
      <InboxDrawer
        zh={true}
        open={true}
        onOpenChange={rstest.fn()}
        tab="actionable"
        onTabChange={rstest.fn()}
        items={[
          {
            id: "inb_dup",
            source_kind: "approval_request",
            source_ref_id: "pop_push_1",
            priority: "urgent",
            title: "duplicate raw card",
            summary: "should be deduped",
            evidence: {},
            suggested_action: {},
            state: "unread",
            snoozed_until: 0,
            deliver_after: 0,
            occurred_at: 1800000000,
            created_at: 1800000000,
            updated_at: 1800000000,
          },
          {
            id: "inb_l2",
            source_kind: "trigger_run",
            source_ref_id: "run_1",
            priority: "normal",
            title: "晨报草稿",
            summary: "请确认发送",
            evidence: { autonomy_level: "L2", draft_ready_for_approval: true },
            suggested_action: {},
            state: "unread",
            snoozed_until: 0,
            deliver_after: 0,
            occurred_at: 1800000000,
            created_at: 1800000000,
            updated_at: 1800000000,
          },
        ]}
        pendingDecisions={[pendingPushDecision, unknownDecision]}
        unreadCount={2}
        deferredQuietCount={0}
        quietModeActive={false}
        timezone="Asia/Shanghai"
        loading={false}
        error=""
        onRetry={rstest.fn()}
        onMarkAllRead={rstest.fn()}
        onItemAction={rstest.fn()}
        onDecideApproval={onDecideApproval}
        onResolveApproval={onResolveApproval}
      />,
    );

    expect(screen.getByTestId("inbox-approvals-section")).toBeTruthy();
    expect(screen.queryByTestId("inbox-item-inb_dup")).toBeNull();
    expect(screen.getByText("草稿已就绪 · 待你批准")).toBeTruthy();

    fireEvent.click(screen.getByTestId("approval-approve-pop_push_1"));
    expect(onDecideApproval).toHaveBeenCalledWith(
      pendingPushDecision,
      "approve",
      true,
    );

    expect(screen.getByTestId("approval-unknown-pop_unknown_2")).toBeTruthy();
    fireEvent.click(screen.getByTestId("approval-mark-done-pop_unknown_2"));
    expect(onResolveApproval).toHaveBeenCalledWith(unknownDecision, "mark_done");
  });

  it("renders exactly 3 permission options and executor fallback notice", () => {
    const onDecide = rstest.fn();
    render(
      <CommandPermissionCard
        zh={true}
        command="git status --short"
        adapterName="claude_code"
        onDecide={onDecide}
      />,
    );

    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([
      "允许这一次",
      "本任务内都允许这条命令",
      "拒绝",
    ]);
    fireEvent.click(screen.getByTestId("permission-allow-session"));
    expect(onDecide).toHaveBeenCalledWith("allow_session");

    const fallback: DispatchDecision = {
      status: "admitted",
      admitted: true,
      fallback_from: "gemini_cli",
      reason: "selected_missing_capability_fallback",
      message: "Gemini CLI 缺少 worktree 写入能力，已切换至 Claude Code。",
      chosen: {
        device_id: "dev_mac",
        device_name: "Mac Studio",
        adapter_id: "claude_code",
        display_name: "Claude Code",
        kind: "coding",
        write_scope: "worktree",
        capabilities: ["code.read", "code.write.worktree"],
      },
    };
    render(
      <>
        <ExecutorFallbackNotice zh={true} decision={fallback} />
        <ExecutorSwitcherMenu
          zh={true}
          adapters={sampleAdapters}
          preferredAdapterId=""
          preferredDeviceId=""
          defaultAdapter={sampleAdapters[0]!}
          onSelect={rstest.fn()}
        />
      </>,
    );
    expect(screen.getByTestId("executor-fallback-notice").textContent).toContain(
      "Gemini CLI",
    );
    expect(screen.getByTestId("composer-executor-switcher")).toBeTruthy();
  });

  it("exposes L2 autonomy option in TriggerFormDialog and never L3", () => {
    render(
      <TriggerFormDialog
        zh={true}
        open={true}
        onOpenChange={rstest.fn()}
        editing={null}
        initialDraft={null}
        timezone="Asia/Shanghai"
        busy={false}
        error=""
        onSubmitCreate={rstest.fn()}
        onSubmitPatch={rstest.fn()}
      />,
    );
    const triggers = screen.getAllByRole("button");
    const advancedBtn = triggers.find((b) =>
      b.getAttribute("aria-expanded") !== null,
    );
    expect(advancedBtn).toBeTruthy();
    fireEvent.click(advancedBtn!);
    const values = Array.from(document.querySelectorAll("option")).map((o) =>
      o.getAttribute("value"),
    );
    expect(values).toContain("L2");
    expect(values).not.toContain("L3");
  });
});
