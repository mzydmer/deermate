import { describe, expect, it } from "@rstest/core";

import type { TriggerRecord } from "@/components/deermate/triggers/model";
import {
  deriveTitle,
  formatRelativeFire,
  fromZonedInputValue,
  groupTriggersByDay,
  parseQuickSentence,
  previewNextFires,
  toZonedInputValue,
  wallParts,
  wallToUnix,
} from "@/components/deermate/triggers/schedule";

const TZ = "Asia/Shanghai";
// Monday 2027-01-04 08:00 in Asia/Shanghai.
const NOW = wallToUnix(2027, 1, 4, 8, 0, TZ);

function trig(partial: Partial<TriggerRecord>): TriggerRecord {
  return {
    id: "t",
    title: "t",
    prompt: "",
    kind: "reminder_only",
    schedule_type: "one_off",
    fire_at: 0,
    cron_expr: "",
    timezone: TZ,
    min_interval_sec: 900,
    start_at: 0,
    end_at: 0,
    misfire_policy: "skip",
    skip_if_running: true,
    autonomy_level: "L1",
    origin: "user_ui",
    state: "active",
    next_fire_at: 0,
    last_fired_at: 0,
    consecutive_errors: 0,
    revision: 1,
    created_at: 0,
    updated_at: 0,
    ...partial,
  };
}

describe("schedule helpers", () => {
  it("round-trips wall clock times through the configured timezone", () => {
    const p = wallParts(NOW, TZ);
    expect([p.y, p.m, p.d, p.h, p.mi, p.dow]).toEqual([2027, 1, 4, 8, 0, 1]);
    expect(toZonedInputValue(NOW, TZ)).toBe("2027-01-04T08:00");
    expect(fromZonedInputValue("2027-01-04T08:00", TZ)).toBe(NOW);
    expect(fromZonedInputValue("2027-01-04T08:00", "UTC")).toBe(NOW + 8 * 3600);
  });

  it("formats relative day labels", () => {
    expect(formatRelativeFire(NOW + 3600, TZ, true, NOW)).toBe("今天 09:00");
    expect(formatRelativeFire(NOW + 86400 + 3600, TZ, true, NOW)).toBe("明天 09:00");
    expect(formatRelativeFire(NOW + 3 * 86400, TZ, true, NOW)).toBe("周四 08:00");
    expect(formatRelativeFire(NOW + 86400, TZ, false, NOW)).toBe("Tomorrow 08:00");
  });

  it("previews upcoming weekday fires", () => {
    const fires = previewNextFires(
      { schedule_type: "cron", cron_expr: "0 9 * * 1-5" },
      TZ,
      NOW,
      3,
    );
    expect(fires.map((f) => toZonedInputValue(f, TZ))).toEqual([
      "2027-01-04T09:00",
      "2027-01-05T09:00",
      "2027-01-06T09:00",
    ]);
    expect(previewNextFires({ schedule_type: "cron", cron_expr: "*/15 * * * *" }, TZ, NOW)).toEqual(
      [],
    );
  });

  it("groups by day and separates paused and failed reminders", () => {
    const g = groupTriggersByDay(
      [
        trig({ id: "later", next_fire_at: NOW + 10 * 86400 }),
        trig({ id: "today", next_fire_at: NOW + 60 }),
        trig({ id: "tomorrow", next_fire_at: NOW + 86400 }),
        trig({ id: "week", next_fire_at: NOW + 3 * 86400 }),
        trig({ id: "paused", state: "paused", next_fire_at: NOW + 60 }),
        trig({ id: "broken", state: "error" }),
      ],
      TZ,
      NOW,
    );
    expect(g.groups.map((x) => [x.bucket, x.items.map((i) => i.id)])).toEqual([
      ["today", ["today"]],
      ["tomorrow", ["tomorrow"]],
      ["week", ["week"]],
      ["later", ["later"]],
    ]);
    expect(g.inactive.map((i) => i.id)).toEqual(["paused"]);
    expect(g.errors.map((i) => i.id)).toEqual(["broken"]);
  });

  it("parses a recurring assistant task sentence", () => {
    const p = parseQuickSentence("工作日早上 9 点帮我梳理今天的重点待办", TZ, NOW);
    expect(p?.schedule_type).toBe("cron");
    expect(p?.cron_expr).toBe("0 9 * * 1-5");
    expect(p?.kind).toBe("new_chat_check");
    expect(p?.prompt).toBe("帮我梳理今天的重点待办");
    expect(p?.title).toBe("梳理今天的重点待办");
  });

  it("parses weekly afternoon and daily sentences", () => {
    const weekly = parseQuickSentence("每周五下午 5 点帮我做周总结", TZ, NOW);
    expect(weekly?.cron_expr).toBe("0 17 * * 5");
    expect(weekly?.preset).toBe("weekly_fri");
    const daily = parseQuickSentence("每天 8 点半提醒我喝水", TZ, NOW);
    expect(daily?.cron_expr).toBe("30 8 * * *");
    expect(daily?.kind).toBe("reminder_only");
    expect(daily?.prompt).toBe("喝水");
  });

  it("parses relative and next-day one-off reminders", () => {
    const rel = parseQuickSentence("1 小时后提醒我回消息", TZ, NOW);
    expect(rel?.schedule_type).toBe("one_off");
    expect(rel?.fire_at).toBe(NOW + 3600);
    expect(rel?.kind).toBe("reminder_only");
    expect(rel?.title).toBe("回消息");
    const tomorrow = parseQuickSentence("明天下午 3 点提醒我开周会", TZ, NOW);
    expect(toZonedInputValue(tomorrow!.fire_at!, TZ)).toBe("2027-01-05T15:00");
    const earlier = parseQuickSentence("7 点提醒我出门", TZ, NOW);
    expect(toZonedInputValue(earlier!.fire_at!, TZ)).toBe("2027-01-05T07:00");
  });

  it("parses English sentences and returns null without a time", () => {
    const en = parseQuickSentence("tomorrow at 9am remind me to call Alex", TZ, NOW);
    expect(toZonedInputValue(en!.fire_at!, TZ)).toBe("2027-01-05T09:00");
    expect(en?.kind).toBe("reminder_only");
    expect(parseQuickSentence("梳理今天的重点待办", TZ, NOW)).toBeNull();
    expect(parseQuickSentence("", TZ, NOW)).toBeNull();
  });

  it("derives short titles", () => {
    expect(deriveTitle("帮我整理本周完成的关键工作、遗留问题，以及下周一最先要跟进的三件事")).toBe(
      "整理本周完成的关键工作、遗留问题，以及下…",
    );
  });
});
