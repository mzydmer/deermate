import { describe, expect, it } from "@rstest/core";

import {
  buildCronFromPreset,
  computeQuickFireAt,
  detectPresetFromCron,
  formatScheduleSummary,
  validateTriggerForm,
} from "@/components/deermate/triggers/model";

describe("triggers model helpers", () => {
  it("builds and detects friendly recurring cron presets", () => {
    expect(buildCronFromPreset("daily", "08:30", "")).toBe("30 8 * * *");
    expect(buildCronFromPreset("weekdays", "09:00", "")).toBe("0 9 * * 1-5");
    expect(buildCronFromPreset("weekly_fri", "17:15", "")).toBe("15 17 * * 5");
    expect(buildCronFromPreset("custom", "09:00", "*/15 * * * *")).toBe(
      "*/15 * * * *",
    );

    expect(detectPresetFromCron("0 9 * * 1-5")).toEqual({
      preset: "weekdays",
      hhmm: "09:00",
    });
    expect(detectPresetFromCron("*/15 * * * *").preset).toBe("custom");
  });

  it("formats Chinese and English schedule summaries", () => {
    expect(
      formatScheduleSummary(
        { schedule_type: "one_off", cron_expr: "", fire_at: 1800000000 },
        true,
      ),
    ).toBe("一次");
    expect(
      formatScheduleSummary(
        { schedule_type: "cron", cron_expr: "0 9 * * 1-5", fire_at: 0 },
        true,
      ),
    ).toBe("工作日 09:00");
    expect(
      formatScheduleSummary(
        { schedule_type: "cron", cron_expr: "0 9 * * 1-5", fire_at: 0 },
        false,
      ),
    ).toBe("Weekdays 09:00");
  });

  it("validates title, future one_off time, and 5-field cron", () => {
    const now = 1_800_000_000;
    expect(
      validateTriggerForm(
        { title: "", schedule_type: "one_off", fire_at: now + 120 },
        true,
        now,
      ),
    ).toContain("要做的事");
    expect(
      validateTriggerForm(
        { title: "提醒", schedule_type: "one_off", fire_at: now + 5 },
        true,
        now,
      ),
    ).toContain("30 秒");
    expect(
      validateTriggerForm(
        { title: "检查", schedule_type: "cron", cron_expr: "0 9 ? * 1-5" },
        true,
        now,
      ),
    ).toContain("Cron");
    expect(
      validateTriggerForm(
        { title: "晨间汇总", schedule_type: "cron", cron_expr: "0 9 * * 1-5" },
        true,
        now,
      ),
    ).toBeNull();
    expect(computeQuickFireAt("30m", now * 1000)).toBe(now + 1800);
  });
});
