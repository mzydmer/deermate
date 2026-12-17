import { describe, expect, it } from "@rstest/core";

import {
  adapterDisplayLabel,
  groupAdaptersByDevice,
  isAdapterDispatchable,
  pickDefaultAdapter,
  type AdapterRecordView,
} from "@/components/deermate/agents/model";
import {
  decisionNeedsUserAction,
  decisionTargetSummary,
  formatAllowedReposInput,
  isLeaseOnlyPush,
  parseAllowedReposInput,
  type PolicyDecision,
} from "@/components/deermate/policy/model";

function makeAdapter(
  overrides: Partial<AdapterRecordView> = {},
): AdapterRecordView {
  return {
    device_id: "dev_1",
    device_name: "DevBox",
    device_online: true,
    grant_valid: true,
    adapter_id: "codex",
    health: "ready",
    detected_version: "0.9.1",
    enabled: true,
    is_default: false,
    updated_at: 1800000000,
    manifest: {
      id: "codex",
      display_name: "Codex",
      contract_version: 1,
      kind: "coding",
      capabilities: ["code.read", "code.write.worktree"],
      write_scope: "worktree",
      session_model: "native_root",
      interrupt: "confirmed",
      outbound_actions: ["vcs.push_branch"],
      evidence: { diff: true, transcript: "summary", validation_hook: true },
      runtime: { binary: "codex", min_version: "0.5.0" },
    },
    ...overrides,
  };
}

describe("P2 agents & policy pure models", () => {
  it("groups adapters by device with online remote hosts first and builtin/local last", () => {
    const groups = groupAdaptersByDevice([
      makeAdapter({
        device_id: "builtin",
        device_name: "内置服务",
        adapter_id: "deerflow",
        device_online: true,
      }),
      makeAdapter({
        device_id: "dev_offline",
        device_name: "OldLaptop",
        device_online: false,
        adapter_id: "gemini_cli",
      }),
      makeAdapter({
        device_id: "dev_online",
        device_name: "Mac Studio",
        device_online: true,
        adapter_id: "claude_code",
      }),
    ]);

    expect(groups.map((g) => g.device_id)).toEqual([
      "dev_online",
      "builtin",
      "dev_offline",
    ]);
  });

  it("checks adapter dispatchability and selects best default adapter", () => {
    const broken = makeAdapter({
      adapter_id: "claude_code",
      is_default: true,
      health: "needs_login",
    });
    const healthy = makeAdapter({
      adapter_id: "gemini_cli",
      is_default: false,
      health: "ready",
    });

    expect(isAdapterDispatchable(broken)).toBe(false);
    expect(isAdapterDispatchable(healthy)).toBe(true);
    expect(pickDefaultAdapter([broken, healthy])?.adapter_id).toBe(
      "gemini_cli",
    );
    expect(adapterDisplayLabel("claude_code")).toBe("Claude Code");
    expect(adapterDisplayLabel("qoder_cli")).toBe("Qoder CLI");
    expect(adapterDisplayLabel("gemini_cli")).toBe("Gemini CLI");
  });

  it("parses and formats repository allowlists cleanly", () => {
    const parsed = parseAllowedReposInput(
      "mzydmer/deermate, owner/other\nmzydmer/deermate ; foo/bar ",
    );
    expect(parsed).toEqual(["mzydmer/deermate", "owner/other", "foo/bar"]);
    expect(formatAllowedReposInput(parsed)).toBe(
      "mzydmer/deermate\nowner/other\nfoo/bar",
    );
  });

  it("detects actionable policy decisions, lease-only pushes, and target summaries", () => {
    const leasePush: PolicyDecision = {
      operation_id: "pop_1",
      action_kind: "vcs.push_branch",
      intent: {
        action_kind: "vcs.push_branch",
        repository: "mzydmer/deermate",
        branch: "deermate/fix-p2",
        base_branch: "main",
      },
      rule_verdict: "require_approval",
      state: "pending_approval",
      expires_at: 1800001000,
      revision: 1,
      created_at: 1800000000,
      updated_at: 1800000000,
    };
    expect(decisionNeedsUserAction(leasePush)).toBe(true);
    expect(isLeaseOnlyPush(leasePush)).toBe(true);
    expect(decisionTargetSummary(leasePush)).toBe(
      "mzydmer/deermate · deermate/fix-p2 -> main",
    );

    const unknownComment: PolicyDecision = {
      ...leasePush,
      operation_id: "pop_2",
      action_kind: "vcs.comment",
      intent: {
        action_kind: "vcs.comment",
        repository: "mzydmer/deermate",
        issue_number: 42,
      },
      state: "outcome_unknown",
    };
    expect(decisionNeedsUserAction(unknownComment)).toBe(true);
    expect(isLeaseOnlyPush(unknownComment)).toBe(false);
    expect(decisionTargetSummary(unknownComment)).toBe("mzydmer/deermate #42");
    expect(decisionNeedsUserAction({ ...unknownComment, state: "done" })).toBe(
      false,
    );
  });
});
