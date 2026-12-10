"use client";
import { useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";

import { dmCopy } from "@/components/deermate/i18n/copy";
import {
  MemoryProfileSettingsSurface,
  type MemorySettingSwitchItem,
} from "@/components/deermate/patterns/memory-governance-surfaces";
import {
  Button,
  ErrorBanner,
  Field,
  Input,
  Select,
} from "@/components/deermate/ui";

import { invalidateHome, personalAPI, type Profile } from "./model";
export function ProfileForm({
  profile,
  zh,
}: {
  profile: Profile;
  zh: boolean;
}) {
  const cache = useQueryClient();
  const baseId = useId();
  const [name, setName] = useState(profile.display_name);
  const [zone, setZone] = useState(profile.timezone);
  const [enabled, setEnabled] = useState(profile.memory_enabled);
  const [capture, setCapture] = useState(profile.auto_capture_enabled);
  const [suggest, setSuggest] = useState(profile.proactive_enabled);
  const [episodeRecall, setEpisodeRecall] = useState(
    profile.episode_recall_enabled ?? true,
  );
  const [schedule, setSchedule] = useState<"off" | "daily" | "weekly">(
    profile.consolidation_schedule ?? "off",
  );
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFeedback("");
    try {
      await personalAPI<Profile>("personal-profile", profile.owner, {
        method: "PATCH",
        body: JSON.stringify({
          display_name: name.trim(),
          timezone: zone.trim(),
          memory_enabled: enabled,
          auto_capture_enabled: capture,
          proactive_enabled: suggest,
          episode_recall_enabled: episodeRecall,
          consolidation_schedule: schedule,
          expected_revision: profile.revision,
        }),
      });
      invalidateHome(cache, profile.owner);
      await cache.invalidateQueries({
        queryKey: ["deermate", "personal-profile", profile.owner],
      });
      await cache.invalidateQueries({
        queryKey: ["deermate", "personal-memory", profile.owner],
      });
    } catch {
      setFeedback(
        dmCopy(
          zh,
          "personal-memory.settings.were.not.saved.check.the.timezone.or.re.3a4648",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  const timezoneId = `${baseId}-timezone`;
  const switchItems: MemorySettingSwitchItem[] = [
    {
      id: `${baseId}-enabled`,
      label: dmCopy(zh, "personal-memory.use.saved.memory.in.answers.3833f0"),
      description: dmCopy(
        zh,
        "personal-memory.turning.this.off.excludes.saved.facts.from.answe.7f811f",
      ),
      checked: enabled,
      disabled: busy,
      onCheckedChange: setEnabled,
    },
    {
      id: `${baseId}-capture`,
      label: dmCopy(
        zh,
        "personal-memory.automatically.capture.preferences.and.requiremen.339be2",
      ),
      description: dmCopy(
        zh,
        "personal-memory.no.special.phrase.is.required.authentication.sec.85765d",
      ),
      checked: capture,
      disabled: busy,
      onCheckedChange: setCapture,
    },
    {
      id: `${baseId}-suggest`,
      label: dmCopy(
        zh,
        "personal-memory.suggest.topics.from.saved.goals.5359f1",
      ),
      description: dmCopy(
        zh,
        "personal-memory.suggests.questions.from.your.valid.saved.goals.a.4b454c",
      ),
      checked: suggest,
      disabled: busy || !enabled,
      onCheckedChange: setSuggest,
    },
    {
      id: `${baseId}-episode`,
      label: dmCopy(zh, "memory.settings.episodeRecall"),
      description: dmCopy(zh, "memory.settings.episodeRecallDesc"),
      checked: episodeRecall,
      disabled: busy || !enabled,
      onCheckedChange: setEpisodeRecall,
    },
  ];
  return (
    <form
      data-testid="memory-form"
      className="dm-memory-form"
      onSubmit={(event) => void save(event)}
    >
      <MemoryProfileSettingsSurface
        zh={zh}
        nameField={
          <Field
            label={dmCopy(
              zh,
              "personal-memory.what.should.i.call.you..457d67",
            )}
          >
            <Input
              value={name}
              maxLength={80}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
        }
        timezoneId={timezoneId}
        timezoneLabel={dmCopy(zh, "personal-memory.timezone.571d45")}
        timezoneInput={
          <Input
            id={timezoneId}
            value={zone}
            maxLength={80}
            disabled={busy}
            onChange={(e) => setZone(e.target.value)}
            placeholder="Asia/Shanghai"
          />
        }
        timezoneAutoButton={
          <Button
            variant="secondary"
            type="button"
            onClick={() =>
              setZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
            }
            disabled={busy}
          >
            {dmCopy(zh, "personal-memory.use.device.timezone.31d11f")}
          </Button>
        }
        switchItems={switchItems}
        scheduleLabel={dmCopy(zh, "memory.settings.consolidationSchedule")}
        scheduleDescription={dmCopy(
          zh,
          "memory.settings.consolidationScheduleDesc",
        )}
        scheduleControl={
          <Select
            aria-label={dmCopy(zh, "memory.settings.consolidationSchedule")}
            value={schedule}
            disabled={busy}
            onChange={(e) =>
              setSchedule(e.target.value as "off" | "daily" | "weekly")
            }
          >
            <option value="off">
              {dmCopy(zh, "memory.settings.schedule.off")}
            </option>
            <option value="daily">
              {dmCopy(zh, "memory.settings.schedule.daily")}
            </option>
            <option value="weekly">
              {dmCopy(zh, "memory.settings.schedule.weekly")}
            </option>
          </Select>
        }
        saveAction={
          <Button loading={busy} variant="primary" type="submit" disabled={busy}>
            {busy
              ? dmCopy(zh, "personal-memory.saving..4c8592")
              : dmCopy(zh, "personal-memory.save.personal.settings.05031f")}
          </Button>
        }
      />
      {feedback && <ErrorBanner role="alert">{feedback}</ErrorBanner>}
    </form>
  );
}
