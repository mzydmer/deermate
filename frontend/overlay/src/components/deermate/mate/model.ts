import type { PolicyDecision } from "../policy/model";
import { workspaceAPI } from "../workspace-api";

export type MateTemplate = "decision" | "code_change";
export type MateBriefStatus = "draft" | "admitted" | "abandoned";
export type MateItemState =
  | "preparing"
  | "running"
  | "needs_you"
  | "delivered"
  | "ended";
export type MateNeedsReason =
  | ""
  | "decide"
  | "approve"
  | "answer"
  | "outcome_unknown"
  | "step_failed"
  | "stop_requested"
  | "lease_expiring";

export type MateStepKind =
  | "research"
  | "repo_read"
  | "synthesize"
  | "code_write"
  | "verify"
  | "outbound";

export type MateStepAccessMode = "read_only" | "write_worktree" | "outbound";

export type MateStepState =
  | "pending"
  | "queued"
  | "running"
  | "waiting_user"
  | "completed"
  | "failed"
  | "outcome_unknown"
  | "cancel_requested"
  | "cancelled"
  | "skipped";

export type DelegationQuestionOption = {
  key: string;
  label: string;
  summary?: string;
};

export type DelegationQuestion = {
  id: string;
  prompt: string;
  options: DelegationQuestionOption[];
  default_key: string;
  answer_key?: string;
};

export type DelegationBrief = {
  goal: string;
  deliverable_desc: string;
  permission_summary: string;
  read_only: boolean;
  has_outbound: boolean;
  estimated_minutes: number;
  estimated_calls: number;
  when_to_ask: string;
  assumptions: string[];
  questions: DelegationQuestion[];
  explicit_executor?: string;
  admission_error?: string;
};

export type DelegationSource = {
  kind: "external" | "repo" | "command";
  label: string;
  ref?: string;
  url?: string;
  untrusted_reference: boolean;
  exit_code?: number;
};

export type DelegationDivergence = {
  summary: string;
  agents: string[];
};

export type DelegationDiffFile = {
  path: string;
  additions: number;
  deletions: number;
};

export type DelegationValidation = {
  verified_by_deermate: boolean;
  status: "passed" | "failed" | "not_checked";
  command?: string;
  exit_code?: number;
  output_excerpt?: string;
};

export type DelegationDeliverableSnapshot = {
  version: number;
  choice_key?: string;
  conclusion: string;
  confidence?: string;
  reasons: string[];
  sources: DelegationSource[];
  created_at: number;
};

export type DelegationDeliverable = {
  template?: MateTemplate | "";
  conclusion?: string;
  confidence?: "high" | "medium" | "low" | "";
  reasons?: string[];
  sources?: DelegationSource[];
  divergences?: DelegationDivergence[];
  unknowns?: string[];
  summary?: string;
  files?: DelegationDiffFile[];
  diff?: string;
  validation?: DelegationValidation;
  outbound_operation_id?: string;
  defaulted_without_confirmation?: boolean;
  defaulted_choice?: string;
  prior_deliverables?: DelegationDeliverableSnapshot[];
  adopted_at?: number;
};

export type DelegationStep = {
  id: string;
  item_id: string;
  seq: number;
  title: string;
  kind: MateStepKind;
  access_mode: MateStepAccessMode;
  estimated_calls: number;
  adapter_id?: string;
  device_id?: string;
  device_name?: string;
  project_id?: string;
  grant_id?: string;
  work_id?: string;
  policy_operation_id?: string;
  state: MateStepState;
  summary?: string;
  error_code?: string;
  error_message?: string;
  logs?: string[];
  evidence?: Record<string, unknown>;
  executor_visible: boolean;
  wait_for_device: boolean;
  revision: number;
  created_at: number;
  updated_at: number;
};

export type DelegationDecisionOption = {
  key: string;
  label: string;
  summary?: string;
  action_kind?: string;
  recommended?: boolean;
};

export type DelegationDecision = {
  id: string;
  item_id: string;
  step_id?: string;
  kind: "choice" | "question";
  title: string;
  prompt: string;
  options: DelegationDecisionOption[];
  recommended_key?: string;
  allow_default_continue: boolean;
  default_disallow_reason?: string;
  timeout_sec: number;
  deadline_at: number;
  quiet_paused: boolean;
  user_held: boolean;
  state: "pending" | "chosen_by_user" | "defaulted" | "cancelled";
  chosen_key?: string;
  chosen_by?: string;
  answer_text?: string;
  revision: number;
  created_at: number;
  updated_at: number;
};

export type DelegationItem = {
  id: string;
  source_thread_id?: string;
  parent_item_id?: string;
  template: MateTemplate;
  title: string;
  goal: string;
  brief_status: MateBriefStatus;
  item_state: MateItemState;
  needs_reason?: MateNeedsReason;
  brief: DelegationBrief;
  delivery: DelegationDeliverable;
  steps: DelegationStep[];
  decisions: DelegationDecision[];
  stop_requested_at?: number;
  stop_confirmed_at?: number;
  revision: number;
  created_at: number;
  updated_at: number;
  quarantined: boolean;
};

export type AttentionQueueKind =
  | "decide"
  | "approve"
  | "answer"
  | "outcome_unknown"
  | "step_failed"
  | "stop_requested"
  | "lease_expiring";

export type AttentionQueueItem = {
  id: string;
  kind: AttentionQueueKind;
  title: string;
  summary: string;
  consequence: string;
  item_id?: string;
  item_title?: string;
  template?: MateTemplate | "";
  step_id?: string;
  decision_id?: string;
  inbox_item_id?: string;
  deadline_at?: number;
  quiet_paused?: boolean;
  allow_default_continue?: boolean;
  recommended_key?: string;
  executor_visible?: boolean;
  adapter_id?: string;
  device_name?: string;
  access_mode?: MateStepAccessMode | "";
  options?: DelegationDecisionOption[];
  policy_decision?: PolicyDecision;
  created_at: number;
};

export type ItemsListResponse = {
  items: DelegationItem[];
  ended_count: number;
  quarantined: boolean;
};

export type AttentionQueueResponse = {
  items: AttentionQueueItem[];
  count: number;
  quiet_mode_active: boolean;
  next_quiet_release_at: number;
  timezone: string;
  quarantined: boolean;
  checked_at: number;
};

export type BoardColumn = "needs_you" | "active" | "delivered" | "ended";

export function mapItemToBoardColumn(
  item: Pick<DelegationItem, "item_state">,
): BoardColumn {
  switch (item.item_state) {
    case "needs_you":
      return "needs_you";
    case "delivered":
      return "delivered";
    case "ended":
      return "ended";
    case "preparing":
    case "running":
    default:
      return "active";
  }
}

export function stepProgressClass(steps: DelegationStep[]): string {
  if (!steps.length) return "w-0";
  const done = steps.filter((s) =>
    ["completed", "skipped", "cancelled"].includes(s.state),
  ).length;
  const active = steps.some((s) => s.state === "running") ? 0.5 : 0;
  const ratio = (done + active) / steps.length;
  if (ratio <= 0.12) return "w-0";
  if (ratio <= 0.37) return "w-1/4";
  if (ratio <= 0.62) return "w-1/2";
  if (ratio <= 0.87) return "w-3/4";
  return "w-full";
}

/**
 * FR-DL-11: Executor/device stays hidden unless one of the 5 allowed cases holds:
 * 1) authorization or explicit user choice
 * 2) failure / stop / unknown needing user handling
 * 3) conflicting conclusions across steps
 * 4) user switched into the "查看过程" audit tab
 * 5) user explicitly named an executor in the brief
 */
export function shouldShowExecutor(
  item: DelegationItem,
  step: DelegationStep,
  viewMode: "item" | "process",
): boolean {
  if (viewMode === "process") return true;
  if (step.executor_visible) return true;
  if (item.brief.explicit_executor?.trim()) return true;
  if ((item.delivery.divergences?.length ?? 0) > 0) return true;
  if (
    step.access_mode === "outbound" ||
    step.state === "failed" ||
    step.state === "cancel_requested" ||
    step.state === "outcome_unknown"
  ) {
    return true;
  }
  return item.decisions.some(
    (d) => d.state === "pending" && d.step_id === step.id,
  );
}

/**
 * Formats a default-continue deadline as wall-clock time plus minute-level
 * remaining text (never a ticking second stopwatch per spec §14).
 */
export function formatDeadlineText(
  deadlineAt: number,
  timezone: string,
  zh: boolean,
  nowMs: number = Date.now(),
): { clockText: string; remainingText: string; expired: boolean } {
  if (!deadlineAt || deadlineAt <= 0) {
    return { clockText: "", remainingText: "", expired: false };
  }
  let clockText = "";
  try {
    clockText = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: timezone || "UTC",
    }).format(new Date(deadlineAt * 1000));
  } catch {
    clockText = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(deadlineAt * 1000));
  }
  const diffSec = deadlineAt - Math.floor(nowMs / 1000);
  if (diffSec <= 0) {
    return {
      clockText,
      remainingText: zh ? "已到时间" : "Due now",
      expired: true,
    };
  }
  const mins = Math.max(1, Math.ceil(diffSec / 60));
  if (mins >= 60) {
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return {
      clockText,
      remainingText: zh
        ? remMins > 0
          ? `还剩 ${hours} 小时 ${remMins} 分钟`
          : `还剩 ${hours} 小时`
        : remMins > 0
          ? `${hours}h ${remMins}m left`
          : `${hours}h left`,
      expired: false,
    };
  }
  return {
    clockText,
    remainingText: zh ? `还剩 ${mins} 分钟` : `${mins}m left`,
    expired: false,
  };
}

export type ShortcutAction =
  | { type: "open_palette" }
  | { type: "focus_composer" }
  | { type: "move_focus"; delta: 1 | -1 }
  | { type: "open_focused" }
  | { type: "choose_option"; optionIndex: 0 | 1 }
  | { type: "confirm_brief" }
  | { type: "close_overlay" }
  | { type: "open_shortcuts" }
  | null;

export type ShortcutContext = {
  isTyping: boolean;
  paletteOpen: boolean;
  splitOpen: boolean;
  drawerOpen: boolean;
  shortcutsOpen: boolean;
  drawerHasDecision: boolean;
};

/**
 * Pure keyboard shortcut router (spec §20.4).
 * Outbound approve/reject intentionally has NO single-key shortcut to prevent
 * accidental external side effects.
 */
export function resolveShortcutAction(
  event: {
    key: string;
    metaKey?: boolean;
    ctrlKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
  },
  ctx: ShortcutContext,
): ShortcutAction {
  const mod = Boolean(event.metaKey) || Boolean(event.ctrlKey);
  const k = event.key;

  if (k === "Escape") {
    return { type: "close_overlay" };
  }
  if (mod && k.toLowerCase() === "k") {
    return { type: "open_palette" };
  }
  if (mod && k === "Enter" && ctx.splitOpen) {
    return { type: "confirm_brief" };
  }
  if (ctx.isTyping || ctx.paletteOpen || mod || event.altKey) {
    return null;
  }
  if (k === "?") {
    return { type: "open_shortcuts" };
  }
  if (ctx.drawerOpen) {
    if (ctx.drawerHasDecision && (k === "1" || k === "2")) {
      return { type: "choose_option", optionIndex: k === "1" ? 0 : 1 };
    }
    return null;
  }
  if (ctx.splitOpen || ctx.shortcutsOpen) {
    return null;
  }
  if (k === "/" || k.toLowerCase() === "n") {
    return { type: "focus_composer" };
  }
  if (k.toLowerCase() === "j") {
    return { type: "move_focus", delta: 1 };
  }
  if (k.toLowerCase() === "k") {
    return { type: "move_focus", delta: -1 };
  }
  if (k === "Enter") {
    return { type: "open_focused" };
  }
  return null;
}

export type BriefStepPatchInput = {
  id?: string;
  title: string;
  kind: MateStepKind;
  access_mode: MateStepAccessMode;
  estimated_calls?: number;
  adapter_id?: string;
  device_id?: string;
  device_name?: string;
  project_id?: string;
  grant_id?: string;
  wait_for_device?: boolean;
};

export const mateAPI = {
  listItems(owner: string, state?: MateItemState) {
    const qs = state ? `?state=${encodeURIComponent(state)}` : "";
    return workspaceAPI<ItemsListResponse>(owner, `items${qs}`);
  },
  getItem(owner: string, id: string) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(id)}`,
    );
  },
  createDraft(
    owner: string,
    body: {
      goal: string;
      title?: string;
      template?: MateTemplate;
      source_thread_id?: string;
      explicit_executor?: string;
      operation_id?: string;
    },
  ) {
    return workspaceAPI<{ item: DelegationItem }>(owner, "items/draft", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },
  updateBrief(
    owner: string,
    id: string,
    body: {
      expected_revision: number;
      title?: string;
      goal?: string;
      deliverable_desc?: string;
      permission_summary?: string;
      when_to_ask?: string;
      estimated_minutes?: number;
      estimated_calls?: number;
      assumptions?: string[];
      explicit_executor?: string;
      apply_defaults?: boolean;
      answers?: Record<string, string>;
      steps?: BriefStepPatchInput[];
    },
  ) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(id)}/brief`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    );
  },
  confirmItem(
    owner: string,
    id: string,
    body: { operation_id: string; expected_revision: number },
  ) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(id)}/confirm`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  },
  abandonItem(
    owner: string,
    id: string,
    body: { operation_id?: string; expected_revision?: number },
  ) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(id)}/abandon`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  },
  stopItem(
    owner: string,
    id: string,
    body: { operation_id?: string; expected_revision?: number },
  ) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(id)}/stop`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  },
  recoverStep(
    owner: string,
    itemId: string,
    stepId: string,
    body: {
      action:
        | "wait_device"
        | "fallback_research"
        | "skip_step"
        | "reconcile_done"
        | "reconcile_retry";
      operation_id?: string;
      expected_revision?: number;
    },
  ) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(itemId)}/steps/${encodeURIComponent(stepId)}/recover`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  },
  listAttentionQueue(owner: string) {
    return workspaceAPI<AttentionQueueResponse>(owner, "attention-queue");
  },
  chooseDecision(
    owner: string,
    itemId: string,
    decId: string,
    body: {
      choice_key: string;
      answer_text?: string;
      operation_id: string;
      expected_revision?: number;
    },
  ) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(itemId)}/decisions/${encodeURIComponent(decId)}/choose`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  },
  holdDecision(
    owner: string,
    itemId: string,
    decId: string,
    body: { expected_revision?: number },
  ) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(itemId)}/decisions/${encodeURIComponent(decId)}/hold`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  },
  updateDecisionDeadline(
    owner: string,
    itemId: string,
    decId: string,
    body: { timeout_sec: number; expected_revision?: number },
  ) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(itemId)}/decisions/${encodeURIComponent(decId)}/deadline`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    );
  },
  adoptItem(owner: string, itemId: string) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(itemId)}/adopt`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    );
  },
  unadoptItem(owner: string, itemId: string) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(itemId)}/unadopt`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    );
  },
  reviseItem(
    owner: string,
    itemId: string,
    body: { operation_id: string; expected_revision?: number },
  ) {
    return workspaceAPI<{ item: DelegationItem }>(
      owner,
      `items/${encodeURIComponent(itemId)}/revise`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    );
  },
};
