"use client";

import { AuthRememberRow } from "@/components/deermate/patterns/auth-showcase";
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
    <AuthRememberRow
      zh={zh}
      checked={checked}
      onCheckedChange={onCheckedChange}
    />
  );
}
