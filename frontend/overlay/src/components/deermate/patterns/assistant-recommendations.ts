import { dmCopy } from "../i18n/copy";
import type { WorkEpisode } from "../memory/model";

export type RecommendationSourceKind = "habit" | "lesson" | "episode" | "rhythm";
export type RecommendationIconKey =
  | "mail"
  | "coffee"
  | "workout"
  | "lesson"
  | "work"
  | "goal"
  | "sparkle"
  | "moon";
export type RecommendationActionKind = "prefill" | "open_thread" | "check_only";

export type RecommendationMemoryInput = {
  id: string;
  content: string;
  scope: string;
  category?: string;
  expires_at?: number;
};

export type AssistantRecommendation = {
  id: string;
  topic: string;
  sourceKind: RecommendationSourceKind;
  icon: RecommendationIconKey;
  title: string;
  description: string;
  sourceQuote?: string;
  actionKind: RecommendationActionKind;
  prefillPrompt?: string;
  threadId?: string;
  secondaryHabitPrompt?: string;
  score: number;
};

const RE_MAIL = /邮件|邮箱|收件箱|回信|消息|email|inbox|mail/i;
const RE_COFFEE =
  /咖啡|拿铁|美式|手冲|茶歇|喝茶|喝水|歇|休息|coffee|tea|break|stretch|hydrate/i;
const RE_WORKOUT =
  /运动|健身|跑步|散步|拉伸|游泳|瑜伽|锻炼|骑行|workout|exercise|run|gym|walk|yoga/i;
const RE_REVIEW =
  /复盘|周报|日报|总结|计划|阅读|读书|学习|review|journal|reading|study|plan/i;

export function resolveLocalHourAndDate(
  timezone?: string,
  now: Date = new Date(),
): { hour: number; localDate: string } {
  const candidates = timezone ? [timezone, undefined] : [undefined];
  for (const tz of candidates) {
    try {
      const formatter = new Intl.DateTimeFormat("en-CA", {
        ...(tz ? { timeZone: tz } : {}),
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        hourCycle: "h23",
      });
      const parts = formatter.formatToParts(now);
      const map: Record<string, string> = {};
      for (const p of parts) {
        if (p.type !== "literal") map[p.type] = p.value;
      }
      const rawHour = Number(map.hour);
      const hour = Number.isFinite(rawHour) ? rawHour % 24 : NaN;
      if (map.year && map.month && map.day && !Number.isNaN(hour)) {
        return { hour, localDate: `${map.year}-${map.month}-${map.day}` };
      }
    } catch {
      /* Try fallback timezone */
    }
  }
  const iso = now.toISOString();
  return {
    hour: now.getUTCHours(),
    localDate: iso.slice(0, 10),
  };
}

export function buildAssistantRecommendations({
  zh,
  memories,
  episodes,
  memoryEnabled,
  hour,
  dismissedIds,
}: {
  zh: boolean;
  memories: RecommendationMemoryInput[];
  episodes: WorkEpisode[];
  memoryEnabled: boolean;
  hour: number;
  dismissedIds?: Iterable<string>;
}): AssistantRecommendation[] {
  const dismissed = new Set(dismissedIds ?? []);
  const candidates: AssistantRecommendation[] = [];
  const coveredTopics = new Set<string>();

  const isMailWindow = (hour >= 8 && hour <= 12) || (hour >= 13 && hour <= 16);
  const isCoffeeWindow =
    (hour >= 10 && hour <= 11) || (hour >= 13 && hour <= 17);
  const isWorkoutWindow =
    (hour >= 6 && hour <= 9) || (hour >= 17 && hour <= 22);
  const isReviewWindow =
    (hour >= 8 && hour <= 10) || (hour >= 17 && hour <= 21);

  if (memoryEnabled) {
    for (const mem of memories) {
      const text = mem.content.trim();
      if (!text) continue;

      const options: AssistantRecommendation[] = [];

      if (mem.category === "lesson" && !coveredTopics.has("lesson")) {
        options.push({
          id: "lesson-check",
          topic: "lesson",
          sourceKind: "lesson",
          icon: "lesson",
          title: dmCopy(zh, "assistant.rec.lesson.title"),
          description: dmCopy(zh, "assistant.rec.lesson.desc"),
          sourceQuote: text,
          actionKind: "prefill",
          prefillPrompt: `${dmCopy(zh, "assistant.rec.lesson.promptPrefix")}${text}${dmCopy(zh, "assistant.rec.lesson.promptSuffix")}`,
          score: 86,
        });
      }

      if (RE_MAIL.test(text) && !coveredTopics.has("mail")) {
        options.push({
          id: "habit-mail",
          topic: "mail",
          sourceKind: "habit",
          icon: "mail",
          title: dmCopy(zh, "assistant.rec.mail.title"),
          description: dmCopy(zh, "assistant.rec.mail.habitDesc"),
          sourceQuote: text,
          actionKind: "prefill",
          prefillPrompt: dmCopy(zh, "assistant.rec.mail.prompt"),
          score: 75 + (isMailWindow ? 25 : 5),
        });
      }

      if (RE_COFFEE.test(text) && !coveredTopics.has("coffee")) {
        options.push({
          id: "habit-coffee",
          topic: "coffee",
          sourceKind: "habit",
          icon: "coffee",
          title: dmCopy(zh, "assistant.rec.coffee.title"),
          description: dmCopy(zh, "assistant.rec.coffee.habitDesc"),
          sourceQuote: text,
          actionKind: "check_only",
          score: 75 + (isCoffeeWindow ? 25 : 5),
        });
      }

      if (RE_WORKOUT.test(text) && !coveredTopics.has("workout")) {
        options.push({
          id: "habit-workout",
          topic: "workout",
          sourceKind: "habit",
          icon: "workout",
          title: dmCopy(zh, "assistant.rec.workout.title"),
          description: dmCopy(zh, "assistant.rec.workout.habitDesc"),
          sourceQuote: text,
          actionKind: "prefill",
          prefillPrompt: dmCopy(zh, "assistant.rec.workout.prompt"),
          score: 75 + (isWorkoutWindow ? 25 : 5),
        });
      }

      if (RE_REVIEW.test(text) && !coveredTopics.has("review")) {
        options.push({
          id: "habit-review",
          topic: "review",
          sourceKind: "habit",
          icon: "sparkle",
          title: dmCopy(zh, "assistant.rec.review.title"),
          description: dmCopy(zh, "assistant.rec.review.habitDesc"),
          sourceQuote: text,
          actionKind: "prefill",
          prefillPrompt: dmCopy(zh, "assistant.rec.review.prompt"),
          score: 70 + (isReviewWindow ? 22 : 4),
        });
      }

      if (
        mem.category === "goal" &&
        !coveredTopics.has("goal") &&
        options.length === 0
      ) {
        options.push({
          id: "goal-step",
          topic: "goal",
          sourceKind: "habit",
          icon: "goal",
          title: dmCopy(zh, "assistant.rec.goal.title"),
          description: dmCopy(zh, "assistant.rec.goal.desc"),
          sourceQuote: text,
          actionKind: "prefill",
          prefillPrompt: `${dmCopy(zh, "assistant.rec.goal.promptPrefix")}${text}${dmCopy(zh, "assistant.rec.goal.promptSuffix")}`,
          score: 82,
        });
      }

      if (options.length > 0) {
        options.sort((a, b) => b.score - a.score);
        const best = options[0];
        if (best) {
          coveredTopics.add(best.topic);
          candidates.push(best);
        }
      }
    }
  }

  const latestEpisode = episodes[0];
  if (latestEpisode) {
    const needsVerify =
      Boolean(latestEpisode.open_issues) ||
      latestEpisode.validation_status !== "passed";
    const quote = latestEpisode.project_label
      ? `${latestEpisode.project_label} · ${latestEpisode.title}`
      : latestEpisode.title;
    coveredTopics.add("episode");
    candidates.push({
      id: `episode-${latestEpisode.id}`,
      topic: "episode",
      sourceKind: "episode",
      icon: "work",
      title: dmCopy(
        zh,
        needsVerify
          ? "assistant.rec.episodeVerify.title"
          : "assistant.rec.episodeFollow.title",
      ),
      description: dmCopy(
        zh,
        needsVerify
          ? "assistant.rec.episodeVerify.desc"
          : "assistant.rec.episodeFollow.desc",
      ),
      sourceQuote: quote,
      actionKind: needsVerify && latestEpisode.thread_id ? "open_thread" : "prefill",
      threadId: needsVerify && latestEpisode.thread_id ? latestEpisode.thread_id : undefined,
      prefillPrompt:
        !needsVerify || !latestEpisode.thread_id
          ? `${dmCopy(zh, "assistant.rec.episode.promptPrefix")}${latestEpisode.title}${dmCopy(zh, "assistant.rec.episode.promptSuffix")}`
          : undefined,
      score: needsVerify ? 92 : 84,
    });
  }

  const rhythmFallbacks: AssistantRecommendation[] = [];
  if (hour >= 5 && hour <= 11) {
    rhythmFallbacks.push(
      {
        id: "rhythm-mail",
        topic: "mail",
        sourceKind: "rhythm",
        icon: "mail",
        title: dmCopy(zh, "assistant.rec.mail.title"),
        description: dmCopy(zh, "assistant.rec.mail.rhythmDesc"),
        actionKind: "prefill",
        prefillPrompt: dmCopy(zh, "assistant.rec.mail.prompt"),
        secondaryHabitPrompt: dmCopy(zh, "assistant.rec.mail.saveHabit"),
        score: 68,
      },
      {
        id: "rhythm-coffee",
        topic: "coffee",
        sourceKind: "rhythm",
        icon: "coffee",
        title: dmCopy(zh, "assistant.rec.coffee.title"),
        description: dmCopy(zh, "assistant.rec.coffee.rhythmDesc"),
        actionKind: "check_only",
        secondaryHabitPrompt: dmCopy(zh, "assistant.rec.coffee.saveHabit"),
        score: 62,
      },
    );
  } else if (hour >= 12 && hour <= 16) {
    rhythmFallbacks.push(
      {
        id: "rhythm-coffee",
        topic: "coffee",
        sourceKind: "rhythm",
        icon: "coffee",
        title: dmCopy(zh, "assistant.rec.coffee.title"),
        description: dmCopy(zh, "assistant.rec.coffee.rhythmDesc"),
        actionKind: "check_only",
        secondaryHabitPrompt: dmCopy(zh, "assistant.rec.coffee.saveHabit"),
        score: 68,
      },
      {
        id: "rhythm-mail",
        topic: "mail",
        sourceKind: "rhythm",
        icon: "mail",
        title: dmCopy(zh, "assistant.rec.mail.title"),
        description: dmCopy(zh, "assistant.rec.mail.rhythmDesc"),
        actionKind: "prefill",
        prefillPrompt: dmCopy(zh, "assistant.rec.mail.prompt"),
        secondaryHabitPrompt: dmCopy(zh, "assistant.rec.mail.saveHabit"),
        score: 62,
      },
    );
  } else if (hour >= 17 && hour <= 22) {
    rhythmFallbacks.push(
      {
        id: "rhythm-workout",
        topic: "workout",
        sourceKind: "rhythm",
        icon: "workout",
        title: dmCopy(zh, "assistant.rec.workout.title"),
        description: dmCopy(zh, "assistant.rec.workout.rhythmDesc"),
        actionKind: "prefill",
        prefillPrompt: dmCopy(zh, "assistant.rec.workout.prompt"),
        secondaryHabitPrompt: dmCopy(zh, "assistant.rec.workout.saveHabit"),
        score: 68,
      },
      {
        id: "rhythm-mail",
        topic: "mail",
        sourceKind: "rhythm",
        icon: "mail",
        title: dmCopy(zh, "assistant.rec.mail.title"),
        description: dmCopy(zh, "assistant.rec.mail.rhythmDesc"),
        actionKind: "prefill",
        prefillPrompt: dmCopy(zh, "assistant.rec.mail.prompt"),
        secondaryHabitPrompt: dmCopy(zh, "assistant.rec.mail.saveHabit"),
        score: 62,
      },
    );
  } else {
    rhythmFallbacks.push(
      {
        id: "rhythm-winddown",
        topic: "winddown",
        sourceKind: "rhythm",
        icon: "moon",
        title: dmCopy(zh, "assistant.rec.winddown.title"),
        description: dmCopy(zh, "assistant.rec.winddown.rhythmDesc"),
        actionKind: "prefill",
        prefillPrompt: dmCopy(zh, "assistant.rec.winddown.prompt"),
        score: 68,
      },
      {
        id: "rhythm-workout",
        topic: "workout",
        sourceKind: "rhythm",
        icon: "workout",
        title: dmCopy(zh, "assistant.rec.workout.title"),
        description: dmCopy(zh, "assistant.rec.workout.rhythmDesc"),
        actionKind: "prefill",
        prefillPrompt: dmCopy(zh, "assistant.rec.workout.prompt"),
        secondaryHabitPrompt: dmCopy(zh, "assistant.rec.workout.saveHabit"),
        score: 58,
      },
    );
  }

  for (const fallback of rhythmFallbacks) {
    if (!coveredTopics.has(fallback.topic)) {
      candidates.push(fallback);
    }
  }

  return candidates
    .filter((item) => !dismissed.has(item.id))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}
