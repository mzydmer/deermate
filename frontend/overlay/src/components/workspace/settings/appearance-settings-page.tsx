"use client";

import { useTheme } from "next-themes";

import { AppearanceSettingsSurface } from "@/components/deermate/patterns/settings-surfaces";
import { enUS, isLocale, zhCN } from "@/core/i18n";
import { useI18n } from "@/core/i18n/hooks";

export function AppearanceSettingsPage() {
  const { t, locale, changeLocale } = useI18n();
  const { theme, setTheme } = useTheme();
  const currentTheme = (theme ?? "system") as "system" | "light" | "dark";
  const activeLocale = locale === "zh-CN" ? "zh-CN" : "en-US";

  return (
    <AppearanceSettingsSurface
      zh={activeLocale === "zh-CN"}
      currentTheme={currentTheme}
      onSelectTheme={(next) => setTheme(next)}
      locale={activeLocale}
      onSelectLocale={(next) => {
        if (isLocale(next)) {
          changeLocale?.(next);
        }
      }}
      labels={{
        themeTitle: t.settings.appearance.themeTitle,
        themeDescription: t.settings.appearance.themeDescription,
        system: t.settings.appearance.system,
        systemDescription: t.settings.appearance.systemDescription,
        light: t.settings.appearance.light,
        lightDescription: t.settings.appearance.lightDescription,
        dark: t.settings.appearance.dark,
        darkDescription: t.settings.appearance.darkDescription,
        languageTitle: t.settings.appearance.languageTitle,
        languageDescription: t.settings.appearance.languageDescription,
        zhLabel: zhCN.locale.localName,
        enLabel: enUS.locale.localName,
      }}
    />
  );
}
