import { workspaceAPI } from "../workspace-api";

export type TriggerKind = "reminder_only" | "new_chat_check" | "resume_thread";
export type TriggerScheduleType = "one_off" | "cron";
export type TriggerState =
  | "active"
  | "paused"
  | "completed"
  | "expired"
  | "error";
export type MisfirePolicy = "skip" | "catch_up_once";
export type AutonomyLevel = "L0" | "L1" | "L2";

export type TriggerRecord = {
  id: string;
  title: string;
  prompt: string;
  kind: TriggerKind;
  schedule_type: TriggerScheduleType;
  fire_at: number;
  cron_expr: string;
  timezone: string;
  min_interval_sec: number;
  start_at: number;
  end_at: number;
  misfire_policy: MisfirePolicy;
  skip_if_running: boolean;
  autonomy_level: AutonomyLevel;
  origin: "user_ui" | "router_tool";
  target_thread_id?: string;
  target_work_id?: string;
  state: TriggerState;
  next_fire_at: number;
  last_fired_at: number;
  consecutive_errors: number;
  last_error_code?: string;
  last_error_message?: string;
  revision: number;
  created_at: number;
  updated_at: number;
  upcoming_preview?: number[];
};

export type TriggerRunRecord = {
  id: string;
  trigger_id: string;
  scheduled_slot: string;
  state:
    | "admitted"
    | "running"
    | "uncertain"
    | "succeeded"
    | "skipped_misfire"
    | "skipped_running"
    | "skipped_quiet"
    | "skipped_budget"
    | "failed";
  operation_id?: string;
  inbox_item_id?: string;
  thread_id?: string;
  runtime_run_id?: string;
  summary?: string;
  error_code?: string;
  error_message?: string;
  started_at: number;
  finished_at: number;
};

export type TriggersListResponse = {
  items: TriggerRecord[];
  active_count: number;
  max_active: number;
  daily_model_used: number;
  daily_model_limit: number;
  daily_reminder_used: number;
  daily_reminder_limit: number;
  timezone: string;
  quarantined: boolean;
};

export type TriggerDetailResponse = {
  trigger: TriggerRecord;
  runs: TriggerRunRecord[];
};

export type ProactiveInboxItem = {
  id: string;
  source_kind:
    | "trigger_reminder"
    | "trigger_run"
    | "task_attention"
    | "verification_result"
    | "source_change"
    | "approval_request"
    | "lease_expiring";
  source_ref_id: string;
  priority: "urgent" | "normal" | "low";
  title: string;
  summary: string;
  evidence: Record<string, unknown>;
  suggested_action: Record<string, unknown>;
  state:
    | "unread"
    | "read"
    | "snoozed"
    | "done"
    | "dismissed"
    | "deferred_quiet";
  snoozed_until: number;
  deliver_after: number;
  occurred_at: number;
  created_at: number;
  updated_at: number;
};

export type InboxListResponse = {
  items: ProactiveInboxItem[];
  unread_count: number;
  deferred_quiet_count: number;
  quiet_mode_active: boolean;
  next_quiet_release_at: number;
  checked_at: number;
};

export type NotificationPrefs = {
  quiet_hours_enabled: boolean;
  quiet_start_local: string;
  quiet_end_local: string;
  allow_urgent_during_quiet: boolean;
  daily_proactive_cap: number;
  digest_enabled: boolean;
  digest_hour_local: number;
  revision: number;
  updated_at: number;
};

export type NotificationPrefsResponse = {
  preferences: NotificationPrefs;
  timezone: string;
  quiet_mode_active: boolean;
  next_quiet_release_at: number;
};

export type CreateTriggerPayload = {
  title: string;
  prompt: string;
  kind: TriggerKind;
  schedule_type: TriggerScheduleType;
  fire_at?: number;
  cron_expr?: string;
  timezone?: string;
  misfire_policy?: MisfirePolicy;
  skip_if_running?: boolean;
  autonomy_level?: AutonomyLevel;
  target_thread_id?: string;
};

export type PatchTriggerPayload = Partial<{
  title: string;
  prompt: string;
  kind: TriggerKind;
  fire_at: number;
  cron_expr: string;
  timezone: string;
  misfire_policy: MisfirePolicy;
  skip_if_running: boolean;
  autonomy_level: AutonomyLevel;
  state: "active" | "paused";
  expected_revision: number;
}>;

export type RecurringPreset = "daily" | "weekdays" | "weekly_fri" | "custom";

export function buildCronFromPreset(
  preset: RecurringPreset,
  hhmm: string,
  customCron: string,
): string {
  if (preset === "custom") return customCron.trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  const hour = match ? Number(match[1]) : 9;
  const minute = match ? Number(match[2]) : 0;
  if (preset === "daily") return `${minute} ${hour} * * *`;
  if (preset === "weekdays") return `${minute} ${hour} * * 1-5`;
  return `${minute} ${hour} * * 5`;
}

export function detectPresetFromCron(cron: string): {
  preset: RecurringPreset;
  hhmm: string;
} {
  const parts = cron.trim().split(/\s+/);
  if (parts.length !== 5) return { preset: "custom", hhmm: "09:00" };
  const [m, h, dom, mon, dow] = parts;
  if (
    /^\d{1,2}$/.test(m!) &&
    /^\d{1,2}$/.test(h!) &&
    dom === "*" &&
    mon === "*"
  ) {
    const hhmm = `${h!.padStart(2, "0")}:${m!.padStart(2, "0")}`;
    if (dow === "*") return { preset: "daily", hhmm };
    if (dow === "1-5") return { preset: "weekdays", hhmm };
    if (dow === "5") return { preset: "weekly_fri", hhmm };
  }
  return { preset: "custom", hhmm: "09:00" };
}

export function formatScheduleSummary(
  trigger: Pick<TriggerRecord, "schedule_type" | "cron_expr" | "fire_at">,
  zh: boolean,
): string {
  if (trigger.schedule_type === "one_off") {
    return zh ? "一次" : "Once";
  }
  const { preset, hhmm } = detectPresetFromCron(trigger.cron_expr);
  if (preset === "daily") return zh ? `每天 ${hhmm}` : `Daily ${hhmm}`;
  if (preset === "weekdays") return zh ? `工作日 ${hhmm}` : `Weekdays ${hhmm}`;
  if (preset === "weekly_fri")
    return zh ? `每周五 ${hhmm}` : `Fridays ${hhmm}`;
  const weekly = /^(\d{1,2}) (\d{1,2}) \* \* ([0-6])$/.exec(
    trigger.cron_expr.trim().replace(/\s+/g, " "),
  );
  if (weekly) {
    const time = `${weekly[2]!.padStart(2, "0")}:${weekly[1]!.padStart(2, "0")}`;
    const d = Number(weekly[3]);
    return zh
      ? `每周${ZH_WEEKDAYS[d]} ${time}`
      : `${EN_WEEKDAYS[d]}s ${time}`;
  }
  return trigger.cron_expr;
}

export const ZH_WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"] as const;
export const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function formatLocalDateTime(
  unixSec: number,
  timezone: string,
  zh: boolean,
): string {
  if (!unixSec) return zh ? "暂不触发" : "Not scheduled";
  try {
    return new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", {
      timeZone: timezone || undefined,
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(new Date(unixSec * 1000));
  } catch {
    return new Date(unixSec * 1000).toLocaleString(zh ? "zh-CN" : "en-US");
  }
}

export function toDatetimeLocalValue(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function computeQuickFireAt(
  kind: "30m" | "2h" | "tomorrow9",
  nowMs = Date.now(),
): number {
  if (kind === "30m") return Math.floor((nowMs + 30 * 60_000) / 1000);
  if (kind === "2h") return Math.floor((nowMs + 120 * 60_000) / 1000);
  const d = new Date(nowMs);
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

export function validateTriggerForm(
  input: {
    title: string;
    schedule_type: TriggerScheduleType;
    fire_at?: number;
    cron_expr?: string;
  },
  zh: boolean,
  nowSec = Math.floor(Date.now() / 1000),
): string | null {
  const title = input.title.trim();
  if (!title) {
    return zh ? "请先写下要做的事。" : "Write down what needs to happen first.";
  }
  if (title.length > 120) {
    return zh ? "名称请控制在 120 字以内。" : "Keep the name under 120 characters.";
  }
  if (input.schedule_type === "one_off") {
    if (!input.fire_at || input.fire_at < nowSec + 30) {
      return zh
        ? "触发时间至少需要晚于当前时间 30 秒。"
        : "Trigger time must be at least 30 seconds from now.";
    }
  } else {
    const cron = (input.cron_expr ?? "").trim();
    const parts = cron.split(/\s+/);
    if (parts.length !== 5 || cron.includes("?")) {
      return zh
        ? "请输入标准 5 段 Cron 表达式（不支持 ?）。"
        : "Enter a standard 5-field cron expression ('?' is not supported).";
    }
  }
  return null;
}

export const triggersAPI = {
  list: (owner: string, state = "all") =>
    workspaceAPI<TriggersListResponse>(
      owner,
      `triggers?state=${encodeURIComponent(state)}`,
    ),
  detail: (owner: string, id: string) =>
    workspaceAPI<TriggerDetailResponse>(owner, `triggers/${id}`),
  create: (owner: string, payload: CreateTriggerPayload) =>
    workspaceAPI<{ trigger: TriggerRecord }>(owner, "triggers", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  patch: (owner: string, id: string, payload: PatchTriggerPayload) =>
    workspaceAPI<{ trigger: TriggerRecord }>(owner, `triggers/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  remove: (owner: string, id: string) =>
    workspaceAPI<{ deleted: boolean }>(owner, `triggers/${id}`, {
      method: "DELETE",
    }),
  runNow: (owner: string, id: string) =>
    workspaceAPI<{ run: TriggerRunRecord }>(owner, `triggers/${id}/run-now`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  inboxList: (owner: string, tab: "actionable" | "snoozed" | "done" = "actionable") =>
    workspaceAPI<InboxListResponse>(owner, `inbox?tab=${tab}&limit=30`),
  inboxAction: (
    owner: string,
    id: string,
    action: "read" | "done" | "dismiss" | "snooze_2h" | "snooze_tomorrow",
  ) =>
    workspaceAPI<{ item: ProactiveInboxItem; unread_count: number }>(
      owner,
      `inbox/${id}/action`,
      {
        method: "POST",
        body: JSON.stringify({ action }),
      },
    ),
  inboxMarkAllRead: (owner: string) =>
    workspaceAPI<{ marked_read: number; unread_count: number }>(
      owner,
      "inbox/mark-all-read",
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    ),
  getNotificationPrefs: (owner: string) =>
    workspaceAPI<NotificationPrefsResponse>(owner, "notification-preferences"),
  patchNotificationPrefs: (
    owner: string,
    payload: Partial<NotificationPrefs> & { expected_revision?: number },
  ) =>
    workspaceAPI<NotificationPrefsResponse>(owner, "notification-preferences", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
};
