"use client";

import {
  ArrowUpRight,
  BookOpen,
  Check,
  Layers,
  MonitorSmartphone,
  Moon,
  Sun,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { BrandMarkImage } from "../brand";
import { dmCopy } from "../i18n/copy";
import { Avatar, Badge, Button, Card, Heading, Text } from "../ui";
import { cn } from "../ui/utils";

export function SettingsSectionSurface({
  className,
  title,
  description,
  children,
}: {
  className?: string;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
}) {
  const hasHeader =
    title !== "" && title !== null && title !== undefined && title !== false;

  if (!hasHeader && !description) {
    return (
      <section className={cn("border-t border-hairline pt-5", className)}>
        {children}
      </section>
    );
  }

  return (
    <section className={cn("grid gap-4", className)}>
      <header className="grid gap-1 border-b border-hairline pb-3">
        {hasHeader && <Heading level={2}>{title}</Heading>}
        {description && (
          <div className="text-body-sm text-body">{description}</div>
        )}
      </header>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

export function SettingsModalFrame({
  header,
  navRef,
  navItems,
  userEmail,
  isAdmin,
  zh,
  activeTitle,
  activeIcon: ActiveIcon,
  content,
}: {
  header: React.ReactNode;
  navRef: React.RefObject<HTMLElement | null>;
  navItems: {
    id: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    onSelect: () => void;
  }[];
  userEmail?: string;
  isAdmin: boolean;
  zh: boolean;
  activeTitle: string;
  activeIcon: React.ComponentType<{ className?: string }>;
  content: React.ReactNode;
}) {
  const displayEmail = userEmail ?? "DeerMate";
  return (
    <div className="grid min-h-0 min-w-0 flex-1 grid-cols-1 grid-rows-[auto_minmax(0,1fr)] min-[960px]:grid-cols-[232px_minmax(0,1fr)] min-[960px]:grid-rows-1">
      <aside className="flex min-h-0 min-w-0 flex-col justify-between border-b border-hairline bg-canvas-soft min-[960px]:border-r min-[960px]:border-b-0">
        <div className="flex min-h-0 flex-col">
          <div className="border-b border-hairline px-4 py-3.5 pr-12 min-[960px]:pr-4">
            {header}
          </div>
          <nav
            ref={navRef}
            className="min-h-0 overflow-x-auto px-2.5 py-2.5 min-[960px]:overflow-y-auto"
          >
            <ul className="flex gap-1.5 min-[960px]:grid min-[960px]:gap-1">
              {navItems.map(({ id, label, icon: Icon, active, onSelect }) => (
                <li key={id} className="shrink-0">
                  <Button
                    type="button"
                    onClick={onSelect}
                    aria-current={active ? "page" : undefined}
                    variant="ghost"
                    size="sm"
                    className={cn(
                      "w-full justify-start gap-2.5 whitespace-nowrap px-3",
                      active
                        ? "border-hairline bg-canvas font-medium text-ink shadow-ds-level-1"
                        : "text-body",
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    <span>{label}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="hidden items-center gap-2.5 border-t border-hairline px-4 py-3 min-[960px]:flex">
          <Avatar name={displayEmail} />
          <div className="grid min-w-0 flex-1">
            <Text size="caption" tone="ink" className="truncate font-medium">
              {displayEmail}
            </Text>
            <Text size="caption" tone="muted" className="truncate">
              {dmCopy(zh, isAdmin ? "shell.role.admin" : "shell.role.member")}
            </Text>
          </div>
        </div>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-col bg-canvas">
        <div className="hidden items-center gap-2.5 border-b border-hairline px-6 py-3.5 pr-14 min-[960px]:flex">
          <span className="flex size-7 items-center justify-center rounded-ds-md border border-hairline bg-canvas-soft">
            <ActiveIcon className="size-4 text-ink" />
          </span>
          <Heading level={2}>{activeTitle}</Heading>
        </div>
        {content}
      </div>
    </div>
  );
}

function ThemeMiniWorkspaceSvg({ mode }: { mode: "system" | "light" | "dark" }) {
  const darkSurface = "var(--ds-colors-ink)";
  const darkPanel = "var(--ds-colors-body)";
  const lightSurface = "var(--ds-colors-canvas)";
  const lightSoft = "var(--ds-colors-canvas-soft-2)";

  if (mode === "system") {
    return (
      <svg
        viewBox="0 0 216 108"
        fill="none"
        aria-hidden="true"
        className="block h-auto w-full rounded-ds-md border border-hairline"
      >
        {/* Left half: Light preview */}
        <rect width="108" height="108" fill={lightSurface} />
        <rect width="34" height="108" fill={lightSoft} />
        <circle cx="12" cy="13" r="4" fill="var(--ds-colors-link)" />
        <rect
          x="8"
          y="25"
          width="18"
          height="5"
          rx="2.5"
          fill="var(--ds-colors-ink)"
        />
        <rect
          x="8"
          y="36"
          width="16"
          height="4"
          rx="2"
          fill="var(--ds-colors-hairline-strong)"
        />
        <rect
          x="8"
          y="45"
          width="14"
          height="4"
          rx="2"
          fill="var(--ds-colors-hairline-strong)"
        />
        <rect
          x="44"
          y="18"
          width="54"
          height="26"
          rx="5"
          fill={lightSoft}
          stroke="var(--ds-colors-hairline)"
        />
        <rect
          x="44"
          y="52"
          width="54"
          height="38"
          rx="6"
          fill={lightSurface}
          stroke="var(--ds-colors-hairline-strong)"
        />
        {/* Right half: Inverted contrast preview */}
        <rect x="108" width="108" height="108" fill={darkSurface} />
        <line
          x1="108"
          y1="0"
          x2="108"
          y2="108"
          stroke="var(--ds-colors-link)"
          strokeWidth="1.5"
        />
        <rect
          x="120"
          y="18"
          width="82"
          height="26"
          rx="5"
          fill={darkPanel}
          fillOpacity="0.45"
        />
        <rect
          x="120"
          y="52"
          width="82"
          height="38"
          rx="6"
          fill={darkPanel}
          fillOpacity="0.3"
          stroke="var(--ds-colors-on-primary)"
          strokeOpacity="0.35"
        />
        <circle cx="192" cy="80" r="5" fill="var(--ds-colors-link)" />
      </svg>
    );
  }

  const isDarkCard = mode === "dark";
  const canvasFill = isDarkCard
    ? "var(--ds-colors-primary)"
    : "var(--ds-colors-canvas)";
  const railFill = isDarkCard
    ? "var(--ds-colors-body)"
    : "var(--ds-colors-canvas-soft-2)";
  const barFill = isDarkCard
    ? "var(--ds-colors-on-primary)"
    : "var(--ds-colors-ink)";

  return (
    <svg
      viewBox="0 0 216 108"
      fill="none"
      aria-hidden="true"
      className="block h-auto w-full rounded-ds-md border border-hairline"
    >
      <rect width="216" height="108" fill={canvasFill} />
      <rect
        width="48"
        height="108"
        fill={railFill}
        fillOpacity={isDarkCard ? "0.35" : "1"}
      />
      <circle cx="14" cy="14" r="4" fill="var(--ds-colors-link)" />
      <rect
        x="22"
        y="12"
        width="18"
        height="4"
        rx="2"
        fill={barFill}
        fillOpacity="0.8"
      />
      <rect
        x="8"
        y="26"
        width="32"
        height="8"
        rx="3"
        fill={barFill}
        fillOpacity="0.85"
      />
      <rect
        x="8"
        y="40"
        width="26"
        height="4"
        rx="2"
        fill={barFill}
        fillOpacity="0.35"
      />
      <rect
        x="8"
        y="49"
        width="22"
        height="4"
        rx="2"
        fill={barFill}
        fillOpacity="0.25"
      />
      <rect
        x="60"
        y="16"
        width="142"
        height="26"
        rx="6"
        fill={railFill}
        fillOpacity={isDarkCard ? "0.32" : "0.8"}
      />
      <rect
        x="68"
        y="25"
        width="64"
        height="4"
        rx="2"
        fill={barFill}
        fillOpacity="0.65"
      />
      <rect
        x="60"
        y="50"
        width="142"
        height="42"
        rx="7"
        fill={canvasFill}
        stroke={barFill}
        strokeOpacity="0.28"
      />
      <rect
        x="70"
        y="60"
        width="84"
        height="4"
        rx="2"
        fill={barFill}
        fillOpacity="0.4"
      />
      <circle cx="190" cy="80" r="5.5" fill="var(--ds-colors-link)" />
    </svg>
  );
}

export function AppearanceSettingsSurface({
  zh,
  currentTheme,
  onSelectTheme,
  locale,
  onSelectLocale,
  labels,
}: {
  zh: boolean;
  currentTheme: "system" | "light" | "dark";
  onSelectTheme: (mode: "system" | "light" | "dark") => void;
  locale: "zh-CN" | "en-US";
  onSelectLocale: (next: "zh-CN" | "en-US") => void;
  labels: {
    themeTitle: string;
    themeDescription: string;
    system: string;
    systemDescription: string;
    light: string;
    lightDescription: string;
    dark: string;
    darkDescription: string;
    languageTitle: string;
    languageDescription: string;
    zhLabel: string;
    enLabel: string;
  };
}) {
  const themeCards: {
    id: "system" | "light" | "dark";
    label: string;
    description: string;
    icon: typeof MonitorSmartphone;
  }[] = [
    {
      id: "system",
      label: labels.system,
      description: labels.systemDescription,
      icon: MonitorSmartphone,
    },
    {
      id: "light",
      label: labels.light,
      description: labels.lightDescription,
      icon: Sun,
    },
    {
      id: "dark",
      label: labels.dark,
      description: labels.darkDescription,
      icon: Moon,
    },
  ];

  const langCards: {
    id: "zh-CN" | "en-US";
    label: string;
    code: string;
    desc: string;
  }[] = [
    {
      id: "zh-CN",
      label: labels.zhLabel,
      code: "zh-CN",
      desc: dmCopy(zh, "settings.appearance.lang.zhDesc"),
    },
    {
      id: "en-US",
      label: labels.enLabel,
      code: "en-US",
      desc: dmCopy(zh, "settings.appearance.lang.enDesc"),
    },
  ];

  return (
    <div className="grid gap-8">
      <SettingsSectionSurface
        title={labels.themeTitle}
        description={labels.themeDescription}
      >
        <div className="grid gap-3 min-[720px]:grid-cols-3">
          {themeCards.map(({ id, label, description, icon: Icon }) => {
            const active = currentTheme === id;
            return (
              <Button
                key={id}
                type="button"
                variant="ghost"
                aria-pressed={active}
                onClick={() => onSelectTheme(id)}
                className={cn(
                  "h-auto w-full flex-col items-stretch justify-between gap-3 rounded-ds-lg border p-3.5 text-left whitespace-normal",
                  active
                    ? "border-primary bg-canvas-soft shadow-ds-level-1"
                    : "border-hairline bg-canvas",
                )}
              >
                <div className="grid gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2">
                      <span className="flex size-7 items-center justify-center rounded-ds-md border border-hairline bg-canvas-soft-2">
                        <Icon className="size-4 text-ink" />
                      </span>
                      <Text tone="ink" className="font-medium">
                        {label}
                      </Text>
                    </span>
                    {active && (
                      <Badge variant="info">
                        {dmCopy(zh, "settings.appearance.active")}
                      </Badge>
                    )}
                  </div>
                  <Text as="p" size="caption" tone="body">
                    {description}
                  </Text>
                </div>
                <ThemeMiniWorkspaceSvg mode={id} />
              </Button>
            );
          })}
        </div>
      </SettingsSectionSurface>

      <SettingsSectionSurface
        title={labels.languageTitle}
        description={labels.languageDescription}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {langCards.map((item) => {
            const active = locale === item.id;
            return (
              <Button
                key={item.id}
                type="button"
                variant="ghost"
                aria-pressed={active}
                onClick={() => onSelectLocale(item.id)}
                className={cn(
                  "h-auto w-full flex-col items-stretch justify-start gap-1.5 rounded-ds-lg border p-4 text-left whitespace-normal",
                  active
                    ? "border-primary bg-canvas-soft shadow-ds-level-1"
                    : "border-hairline bg-canvas",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Text tone="ink" className="font-medium">
                      {item.label}
                    </Text>
                    <Badge>{item.code}</Badge>
                  </div>
                  {active && <Check className="size-4 text-link-deep" />}
                </div>
                <Text as="p" size="caption" tone="body">
                  {item.desc}
                </Text>
              </Button>
            );
          })}
        </div>
      </SettingsSectionSurface>
    </div>
  );
}

export function AboutSettingsSurface({ zh }: { zh: boolean }) {
  const layers = [
    {
      num: "01",
      title: dmCopy(zh, "settings.about.layer1.title"),
      desc: dmCopy(zh, "settings.about.layer1.desc"),
    },
    {
      num: "02",
      title: dmCopy(zh, "settings.about.layer2.title"),
      desc: dmCopy(zh, "settings.about.layer2.desc"),
    },
    {
      num: "03",
      title: dmCopy(zh, "settings.about.layer3.title"),
      desc: dmCopy(zh, "settings.about.layer3.desc"),
    },
    {
      num: "04",
      title: dmCopy(zh, "settings.about.layer4.title"),
      desc: dmCopy(zh, "settings.about.layer4.desc"),
    },
  ];

  return (
    <div className="grid gap-8">
      <Card variant="compact" className="grid gap-4 bg-canvas-soft">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandMarkImage size={40} />
            <div className="grid gap-0.5">
              <Heading level={2}>DeerMate</Heading>
              <Text size="caption" mono tone="muted">
                PRIVATE AI CONTROL PLANE
              </Text>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info">v0.1.0-alpha.1</Badge>
            <Badge>MIT License</Badge>
          </div>
        </div>
        <Text as="p" tone="body">
          {dmCopy(zh, "settings.about.tagline")}
        </Text>
      </Card>

      <SettingsSectionSurface
        title={dmCopy(zh, "settings.about.archTitle")}
        description={dmCopy(zh, "settings.about.archDesc")}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {layers.map((layer) => (
            <Card key={layer.num} variant="compact" className="grid gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Text tone="ink" className="font-medium">
                  {layer.title}
                </Text>
                <Text size="caption" mono tone="muted">
                  {layer.num}
                </Text>
              </div>
              <Text as="p" size="caption" tone="body">
                {layer.desc}
              </Text>
            </Card>
          ))}
        </div>
      </SettingsSectionSurface>

      <SettingsSectionSurface title={dmCopy(zh, "settings.about.linksTitle")}>
        <div className="grid gap-4">
          <Text as="p" tone="body">
            {dmCopy(zh, "settings.about.credits")}
          </Text>
          <div className="flex flex-wrap items-center gap-2.5">
            <Button asChild variant="secondary" size="sm">
              <Link href="/docs/guide/overview">
                <BookOpen className="size-4" />
                {dmCopy(zh, "settings.about.guideBtn")}
              </Link>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <Link href="/docs/technical/architecture">
                <Layers className="size-4" />
                {dmCopy(zh, "settings.about.archBtn")}
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <a
                href="https://github.com/mzydmer/deermate"
                target="_blank"
                rel="noopener noreferrer"
              >
                {dmCopy(zh, "settings.about.githubBtn")}
                <ArrowUpRight className="size-3.5" />
              </a>
            </Button>
          </div>
        </div>
      </SettingsSectionSurface>
    </div>
  );
}
