import {
  EN_WEEKDAYS,
  ZH_WEEKDAYS,
  detectPresetFromCron,
  type RecurringPreset,
  type TriggerKind,
  type TriggerRecord,
  type TriggerScheduleType,
} from "./model";

/* ------------------------------------------------------------------ */
/* Timezone primitives (Intl only, no dependency)                      */
/* ------------------------------------------------------------------ */

type WallParts = {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
  dow: number;
};

const fmtCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(tz: string): Intl.DateTimeFormat {
  const key = tz || "UTC";
  let fmt = fmtCache.get(key);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: key,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        weekday: "short",
      });
    } catch {
      fmt = formatterFor("UTC");
    }
    fmtCache.set(key, fmt);
  }
  return fmt;
}

export function wallParts(unixSec: number, tz: string): WallParts {
  const parts = formatterFor(tz).formatToParts(new Date(unixSec * 1000));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  const wd = get("weekday");
  return {
    y: Number(get("year")),
    m: Number(get("month")),
    d: Number(get("day")),
    h: Number(get("hour")) % 24,
    mi: Number(get("minute")),
    dow: Math.max(0, EN_WEEKDAYS.indexOf(wd as (typeof EN_WEEKDAYS)[number])),
  };
}

function offsetMs(utcMs: number, tz: string): number {
  const p = wallParts(Math.floor(utcMs / 1000), tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
  return asUtc - Math.floor(utcMs / 60_000) * 60_000;
}

/** Converts a wall-clock time in `tz` to unix seconds. */
export function wallToUnix(
  y: number,
  m: number,
  d: number,
  h: number,
  mi: number,
  tz: string,
): number {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const first = offsetMs(guess, tz);
  let ts = guess - first;
  const second = offsetMs(ts, tz);
  if (second !== first) ts = guess - second;
  return Math.floor(ts / 1000);
}

function dayNumber(p: Pick<WallParts, "y" | "m" | "d">): number {
  return Math.floor(Date.UTC(p.y, p.m - 1, p.d) / 86_400_000);
}

function addDays(p: Pick<WallParts, "y" | "m" | "d">, n: number) {
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return {
    y: dt.getUTCFullYear(),
    m: dt.getUTCMonth() + 1,
    d: dt.getUTCDate(),
    dow: dt.getUTCDay(),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DDTHH:MM" in tz, for <input type="datetime-local">. */
export function toZonedInputValue(unixSec: number, tz: string): string {
  const p = wallParts(unixSec, tz);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.h)}:${pad(p.mi)}`;
}

export function fromZonedInputValue(value: string, tz: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return 0;
  return wallToUnix(
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
    Number(m[4]),
    Number(m[5]),
    tz,
  );
}

export function formatTimezoneLabel(tz: string): string {
  const zone = tz || "UTC";
  try {
    const name = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "shortOffset",
    })
      .formatToParts(new Date())
      .find((p) => p.type === "timeZoneName")?.value;
    if (!name || zone === "UTC" || name === zone) return zone;
    return `${zone} (${name})`;
  } catch {
    return zone;
  }
}

/* ------------------------------------------------------------------ */
/* Labels                                                              */
/* ------------------------------------------------------------------ */

export function formatClock(unixSec: number, tz: string): string {
  const p = wallParts(unixSec, tz);
  return `${pad(p.h)}:${pad(p.mi)}`;
}

/** 今天 / 明天 / 后天 / 周三 / 12月24日 (or English equivalents). */
export function formatDayLabel(
  unixSec: number,
  tz: string,
  zh: boolean,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const p = wallParts(unixSec, tz);
  const diff = dayNumber(p) - dayNumber(wallParts(nowSec, tz));
  if (diff === 0) return zh ? "今天" : "Today";
  if (diff === 1) return zh ? "明天" : "Tomorrow";
  if (diff === 2 && zh) return "后天";
  if (diff > 0 && diff < 7)
    return zh ? `周${ZH_WEEKDAYS[p.dow]}` : EN_WEEKDAYS[p.dow]!;
  return zh ? `${p.m}月${p.d}日` : `${p.m}/${p.d}`;
}

export function formatRelativeFire(
  unixSec: number,
  tz: string,
  zh: boolean,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  if (!unixSec) return zh ? "暂不提醒" : "Not scheduled";
  return `${formatDayLabel(unixSec, tz, zh, nowSec)} ${formatClock(unixSec, tz)}`;
}

export function formatFullFire(unixSec: number, tz: string): string {
  if (!unixSec) return "";
  const p = wallParts(unixSec, tz);
  return `${p.y}-${pad(p.m)}-${pad(p.d)} ${pad(p.h)}:${pad(p.mi)} · ${tz || "UTC"}`;
}

/** Human repeat phrase for a cron: 每天 / 每个工作日 / 每周五. */
export function describeRepeat(cron: string, zh: boolean): string {
  const norm = cron.trim().replace(/\s+/g, " ");
  const { preset } = detectPresetFromCron(norm);
  if (preset === "daily") return zh ? "每天" : "every day";
  if (preset === "weekdays") return zh ? "每个工作日" : "every weekday";
  const weekly = /^\d{1,2} \d{1,2} \* \* ([0-6])$/.exec(norm);
  if (weekly) {
    const d = Number(weekly[1]);
    return zh ? `每周${ZH_WEEKDAYS[d]}` : `every ${EN_WEEKDAYS[d]}`;
  }
  return zh ? "按自定义规则" : "on a custom schedule";
}

/* ------------------------------------------------------------------ */
/* Next-fire preview (simple cron only; server stays authoritative)    */
/* ------------------------------------------------------------------ */

function parseDowField(field: string): Set<number> | null {
  if (field === "*") return new Set([0, 1, 2, 3, 4, 5, 6]);
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const range = /^([0-7])-([0-7])$/.exec(part);
    if (range) {
      for (let i = Number(range[1]); i <= Number(range[2]); i++) out.add(i % 7);
      continue;
    }
    if (/^[0-7]$/.test(part)) {
      out.add(Number(part) % 7);
      continue;
    }
    return null;
  }
  return out;
}

export function previewNextFires(
  spec: { schedule_type: TriggerScheduleType; fire_at?: number; cron_expr?: string },
  tz: string,
  nowSec = Math.floor(Date.now() / 1000),
  count = 3,
): number[] {
  if (spec.schedule_type === "one_off") {
    return spec.fire_at && spec.fire_at > nowSec ? [spec.fire_at] : [];
  }
  const parts = (spec.cron_expr ?? "").trim().split(/\s+/);
  if (parts.length !== 5) return [];
  const [mi, h, dom, mon, dowField] = parts as [string, string, string, string, string];
  if (!/^\d{1,2}$/.test(mi) || !/^\d{1,2}$/.test(h) || dom !== "*" || mon !== "*")
    return [];
  const dows = parseDowField(dowField);
  if (!dows) return [];
  const today = wallParts(nowSec, tz);
  const out: number[] = [];
  for (let i = 0; i < 21 && out.length < count; i++) {
    const day = addDays(today, i);
    if (!dows.has(day.dow)) continue;
    const ts = wallToUnix(day.y, day.m, day.d, Number(h), Number(mi), tz);
    if (ts > nowSec) out.push(ts);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Timeline grouping                                                   */
/* ------------------------------------------------------------------ */

export type TimelineBucket = "today" | "tomorrow" | "week" | "later";

export type TimelineGroups = {
  groups: { bucket: TimelineBucket; items: TriggerRecord[] }[];
  inactive: TriggerRecord[];
  errors: TriggerRecord[];
};

export function groupTriggersByDay(
  items: TriggerRecord[],
  tz: string,
  nowSec = Math.floor(Date.now() / 1000),
): TimelineGroups {
  const buckets: Record<TimelineBucket, TriggerRecord[]> = {
    today: [],
    tomorrow: [],
    week: [],
    later: [],
  };
  const inactive: TriggerRecord[] = [];
  const errors: TriggerRecord[] = [];
  const today = dayNumber(wallParts(nowSec, tz));
  for (const item of items) {
    if (item.state === "error") {
      errors.push(item);
      continue;
    }
    if (item.state !== "active" || !item.next_fire_at) {
      inactive.push(item);
      continue;
    }
    const diff = dayNumber(wallParts(item.next_fire_at, tz)) - today;
    const bucket: TimelineBucket =
      diff <= 0 ? "today" : diff === 1 ? "tomorrow" : diff < 7 ? "week" : "later";
    buckets[bucket].push(item);
  }
  const order: TimelineBucket[] = ["today", "tomorrow", "week", "later"];
  return {
    groups: order
      .map((bucket) => ({
        bucket,
        items: buckets[bucket].sort((a, b) => a.next_fire_at - b.next_fire_at),
      }))
      .filter((g) => g.items.length > 0),
    inactive: inactive.sort((a, b) => b.updated_at - a.updated_at),
    errors,
  };
}

/* ------------------------------------------------------------------ */
/* One-sentence quick parser (deterministic, no model call)            */
/* ------------------------------------------------------------------ */

export type QuickParse = {
  prompt: string;
  title: string;
  kind: TriggerKind;
  schedule_type: TriggerScheduleType;
  fire_at?: number;
  cron_expr?: string;
  preset?: RecurringPreset;
  hhmm: string;
};

const CN_DIGITS: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  两: 2,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function cnNumber(raw: string): number | null {
  const s = raw.trim();
  if (/^\d+$/.test(s)) return Number(s);
  if (s === "十") return 10;
  const tens = /^([一二两三四五]?)十([一二三四五六七八九]?)$/.exec(s);
  if (tens) {
    const t = tens[1] ? CN_DIGITS[tens[1]]! : 1;
    const u = tens[2] ? CN_DIGITS[tens[2]]! : 0;
    return t * 10 + u;
  }
  if (s.length === 1 && s in CN_DIGITS) return CN_DIGITS[s]!;
  return null;
}

const CN_NUM = "(?:\\d{1,2}|[零〇一二两三四五六七八九十]{1,3})";
const WEEKDAY_CHAR: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

const MODEL_HINT =
  /帮我|帮忙|梳理|汇总|总结|整理|分析|检查|看看|查一下|起草|写一|规划|复盘|summar|draft|review|check|research|prepare|plan|analy[sz]e|collect|write/i;

function cleanup(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/^[\s，,。.、:：;；的在到]+/, "")
    .replace(/[\s，,。.、;；]+$/, "")
    .trim();
}

export function deriveTitle(prompt: string, max = 20): string {
  const base = cleanup(
    prompt.replace(/^(请|帮我|帮忙|提醒我|提醒一下|叫我|remind me to|please)\s*/i, ""),
  );
  const text = base || prompt.trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function applyPeriod(hour: number, period: string | undefined): number {
  if (!period) return hour;
  if (/下午|晚上|傍晚|今晚|pm/i.test(period) && hour < 12) return hour + 12;
  if (period.includes("中午") && hour < 11) return hour + 12;
  if (/am/i.test(period) && hour === 12) return 0;
  return hour;
}

export function parseQuickSentence(
  input: string,
  tz: string,
  nowSec = Math.floor(Date.now() / 1000),
): QuickParse | null {
  let text = ` ${input.trim()} `;
  if (!input.trim()) return null;

  let repeat: { dow: string; preset: RecurringPreset } | null = null;
  let relativeSec = 0;
  let dayOffset: number | null = null;
  let weekdayTarget: number | null = null;
  let hour: number | null = null;
  let minute = 0;

  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(text);
    if (m) text = text.slice(0, m.index) + " " + text.slice(m.index + m[0].length);
    return m;
  };

  // Repeat
  let m: RegExpExecArray | null;
  if ((m = take(/(?:每个?)?工作日|周一到周五|every weekday|weekdays?/i))) {
    repeat = { dow: "1-5", preset: "weekdays" };
  } else if ((m = take(/每个?(?:周|星期|礼拜)([一二三四五六日天])/))) {
    const d = WEEKDAY_CHAR[m[1]!]!;
    repeat = { dow: String(d), preset: d === 5 ? "weekly_fri" : "custom" };
  } else if (
    (m = take(/every (sunday|monday|tuesday|wednesday|thursday|friday|saturday)/i))
  ) {
    const names = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    const d = names.indexOf(m[1]!.toLowerCase());
    repeat = { dow: String(d), preset: d === 5 ? "weekly_fri" : "custom" };
  } else if ((m = take(/每天|每日|天天|every ?day|daily/i))) {
    repeat = { dow: "*", preset: "daily" };
  }

  // Relative: N 分钟后 / N 小时后 / 半小时后 / in N minutes
  if ((m = take(new RegExp(`(${CN_NUM}|半)\\s*个?\\s*(分钟|小时|钟头)(?:之|以)?后`)))) {
    const n = m[1] === "半" ? 0.5 : cnNumber(m[1]!) ?? 0;
    relativeSec = Math.round(n * (m[2] === "分钟" ? 60 : 3600));
  } else if ((m = take(/in (\d+|an?|half an?) (minutes?|mins?|hours?|hrs?)/i))) {
    const raw = m[1]!.toLowerCase();
    const n = raw.startsWith("half") ? 0.5 : /^an?$/.test(raw) ? 1 : Number(raw);
    relativeSec = Math.round(n * (/^m/i.test(m[2]!) ? 60 : 3600));
  }

  // Time (optionally preceded by a day word / period)
  const zhTime = new RegExp(
    `(今天|明天|后天|大后天|今晚|(?:下)?(?:周|星期)[一二三四五六日天])?\\s*(上午|早上|早晨|早|中午|下午|傍晚|晚上|凌晨)?\\s*(${CN_NUM})\\s*(?:点|时|[:：])\\s*(半|${CN_NUM})?\\s*分?`,
  );
  const enTime =
    /(today|tomorrow|tonight)?\s*(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|(today|tomorrow)?\s*at\s*(\d{1,2})(?::(\d{2}))?/i;
  if (!relativeSec) {
    if ((m = take(zhTime))) {
      const dayWord = m[1];
      const period = m[2] ?? (dayWord === "今晚" ? "晚上" : undefined);
      const h = cnNumber(m[3]!);
      if (h !== null && h <= 24) {
        hour = applyPeriod(h % 24, period);
        minute = m[4] === "半" ? 30 : m[4] ? cnNumber(m[4]) ?? 0 : 0;
      }
      if (dayWord) {
        const wd = /(下)?(?:周|星期)([一二三四五六日天])/.exec(dayWord);
        if (wd) {
          weekdayTarget = WEEKDAY_CHAR[wd[2]!]!;
          if (wd[1]) weekdayTarget += 7;
        } else {
          dayOffset = { 今天: 0, 今晚: 0, 明天: 1, 后天: 2, 大后天: 3 }[dayWord] ?? 0;
        }
      }
    } else if ((m = take(enTime))) {
      const dayWord = (m[1] ?? m[5] ?? "").toLowerCase();
      const h = Number(m[2] ?? m[6]);
      if (h <= 24) {
        hour = applyPeriod(h % 24, m[4] ?? (dayWord === "tonight" ? "pm" : undefined));
        minute = Number(m[3] ?? m[7] ?? 0);
      }
      if (dayWord) dayOffset = dayWord === "tomorrow" ? 1 : 0;
    } else if ((m = take(/(^|\s)(今天|明天|后天|tomorrow)(?=\S)/i))) {
      dayOffset = /明天|tomorrow/i.test(m[2]!) ? 1 : m[2] === "后天" ? 2 : 0;
    }
  }

  if (minute > 59) minute = 0;
  if (!repeat && !relativeSec && hour === null && dayOffset === null && weekdayTarget === null)
    return null;

  const rest = cleanup(text);
  const prompt = rest || input.trim();
  const remindLead = /^(提醒我|提醒一下|叫我|别忘了|remind me)/i.test(prompt);
  const kind: TriggerKind =
    MODEL_HINT.test(prompt) && !(remindLead && !/帮我|帮忙/.test(prompt))
      ? "new_chat_check"
      : "reminder_only";
  const finalPrompt =
    kind === "reminder_only"
      ? cleanup(prompt.replace(/^(提醒我|提醒一下|叫我|别忘了|remind me to|remind me)\s*/i, "")) ||
        prompt
      : prompt;
  const title = deriveTitle(finalPrompt);

  const h = hour ?? 9;
  const hhmm = `${pad(h)}:${pad(minute)}`;

  if (repeat) {
    return {
      prompt: finalPrompt,
      title,
      kind,
      schedule_type: "cron",
      cron_expr: `${minute} ${h} * * ${repeat.dow}`,
      preset: repeat.preset,
      hhmm,
    };
  }

  let fireAt: number;
  if (relativeSec) {
    fireAt = nowSec + relativeSec;
  } else {
    const today = wallParts(nowSec, tz);
    let offset = dayOffset ?? 0;
    if (weekdayTarget !== null) {
      const base = weekdayTarget % 7;
      offset = (base - today.dow + 7) % 7;
      if (weekdayTarget >= 7) offset += 7;
    }
    let day = addDays(today, offset);
    fireAt = wallToUnix(day.y, day.m, day.d, h, minute, tz);
    if (fireAt <= nowSec + 30 && dayOffset === null && weekdayTarget === null) {
      day = addDays(today, 1);
      fireAt = wallToUnix(day.y, day.m, day.d, h, minute, tz);
    } else if (fireAt <= nowSec + 30 && weekdayTarget !== null) {
      day = addDays(today, offset + 7);
      fireAt = wallToUnix(day.y, day.m, day.d, h, minute, tz);
    }
  }
  return {
    prompt: finalPrompt,
    title,
    kind,
    schedule_type: "one_off",
    fire_at: fireAt,
    hhmm,
  };
}
