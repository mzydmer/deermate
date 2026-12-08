"use client";

import { AboutSettingsSurface } from "@/components/deermate/patterns/settings-surfaces";
import { useI18n } from "@/core/i18n/hooks";

export function AboutSettingsPage() {
  const { locale } = useI18n();
  return <AboutSettingsSurface zh={locale === "zh-CN"} />;
}
