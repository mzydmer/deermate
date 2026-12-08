"use client";

import { dmCopy } from "@/components/deermate/i18n/copy";
import { Checkbox, Text } from "@/components/deermate/ui";
import { useI18n } from "@/core/i18n/hooks";

interface RememberSessionOptionProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export function RememberSessionOption({
  checked,
  onCheckedChange,
}: RememberSessionOptionProps) {
  const { locale } = useI18n();
  const zh = locale === "zh-CN";

  return (
    <label className="flex cursor-pointer items-start gap-2.5 py-1">
      <Checkbox
        checked={checked}
        onChange={(event) => onCheckedChange(event.currentTarget.checked)}
        className="mt-0.5 shrink-0"
      />
      <span className="grid gap-0.5">
        <Text tone="ink">{dmCopy(zh, "auth.remember.title")}</Text>
        <Text size="caption" tone="muted">
          {dmCopy(zh, "auth.remember.desc")}
        </Text>
      </span>
    </label>
  );
}
