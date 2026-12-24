"use client";

import { BookOpen, Keyboard, Moon, Search, Settings, Sun } from "lucide-react";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";

import { openSettingsDialog } from "@/components/workspace/settings";
import { WorkspaceSidebarTrigger } from "@/components/workspace/workspace-sidebar-trigger";
import { useI18n } from "@/core/i18n/hooks";

import { dmCopy } from "../i18n/copy";
import { Button, IconButton, Kbd, Spinner, Text } from "../ui";
import { cn } from "../ui/utils";
import { WorkspaceInboxControl } from "../workspace-inbox";

export function TopBar({
  title,
  zh,
  trailing,
}: {
  title: string;
  zh: boolean;
  trailing?: React.ReactNode;
}) {
  return (
    <header data-testid="topbar" data-slot="dm-topbar" className="dm-topbar">
      <div className="flex min-w-0 items-center gap-2.5">
        <WorkspaceSidebarTrigger />
        <Text
          size="caption"
          tone="muted"
          className="hidden shrink-0 min-[600px]:inline"
        >
          {dmCopy(zh, "shell.brand")}
        </Text>
        <Text
          size="caption"
          tone="muted"
          aria-hidden="true"
          className="hidden shrink-0 min-[600px]:inline"
        >
          /
        </Text>
        <Text tone="ink" className="truncate font-medium">
          {title}
        </Text>
        {trailing}
      </div>
      <HeaderActions zh={zh} />
    </header>
  );
}

export function HeaderActions({
  zh,
  className = "",
}: {
  zh: boolean;
  className?: string;
}) {
  const { locale, changeLocale } = useI18n();
  const nextLocale = locale === "zh-CN" ? "en-US" : "zh-CN";
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dark = mounted && resolvedTheme === "dark";

  return (
    <div className={cn("flex shrink-0 items-center gap-1.5", className)}>
      <Button
        variant="ghost"
        size="sm"
        type="button"
        data-testid="topbar-palette-button"
        aria-label={dmCopy(zh, "mate.palette.openLabel")}
        onClick={() => window.dispatchEvent(new CustomEvent("deermate:open-palette"))}
        className="hidden min-[960px]:inline-flex gap-2"
      >
        <Search className="size-3.5" aria-hidden="true" />
        <Kbd>⌘K</Kbd>
      </Button>
      <WorkspaceInboxControl zh={zh} />
      <IconButton
        label={dmCopy(zh, "mate.shortcuts.title")}
        icon={<Keyboard className="size-4" />}
        className="hidden min-[960px]:inline-flex"
        onClick={() => window.dispatchEvent(new CustomEvent("deermate:open-shortcuts"))}
      />
      <Button
        variant="ghost"
        size="sm"
        aria-label={dmCopy(zh, "shell.lang.label")}
        className="hidden min-[600px]:inline-flex"
        onClick={() => changeLocale?.(nextLocale)}
      >
        {dmCopy(zh, "shell.lang")}
      </Button>
      <IconButton
        label={dmCopy(zh, "shell.settings")}
        icon={<Settings className="size-4" />}
        onClick={() => openSettingsDialog("appearance")}
      />
      <IconButton
        label={dmCopy(zh, "common.docs")}
        icon={<BookOpen className="size-4" />}
        href="/docs/guide/overview"
        prefetch={false}
      />
      <IconButton
        label={dmCopy(zh, "common.theme")}
        icon={
          <span
            className="dm-theme-icon relative inline-flex size-4 items-center justify-center"
            data-theme-dark={dark ? "true" : "false"}
            aria-hidden="true"
          >
            <Sun className="dm-theme-sun size-4" />
            <Moon className="dm-theme-moon size-4" />
          </span>
        }
        onClick={() => setTheme(dark ? "light" : "dark")}
      />
    </div>
  );
}

export function AppShell({
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  const pathname = usePathname();
  const prevPath = useRef(pathname);
  const [entering, setEntering] = useState(false);

  useEffect(() => {
    if (prevPath.current === pathname) return;
    prevPath.current = pathname;
    setEntering(true);
    const timer = window.setTimeout(() => setEntering(false), 280);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  return (
    <div
      {...props}
      data-testid="desk assistant"
      data-slot="dm-app-shell"
      data-entering={entering ? "true" : "false"}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget) setEntering(false);
      }}
      className="dm-desk dm-assistant"
    >
      {children}
    </div>
  );
}

export function RouteProgress() {
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setBusy(false);
  }, [path]);
  useEffect(() => {
    const start = (e: MouseEvent) => {
      const anchor = (e.target as Element).closest("a");
      if (
        anchor?.origin === location.origin &&
        anchor.pathname !== location.pathname &&
        !e.metaKey &&
        !e.ctrlKey
      )
        setBusy(true);
    };
    document.addEventListener("click", start);
    return () => document.removeEventListener("click", start);
  }, []);
  return busy ? (
    <div
      data-testid="route-progress"
      role="progressbar"
      aria-label="Loading page"
      className="dm-route-progress"
    />
  ) : null;
}

export function LoadingRow({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2">
      <Spinner label={label} />
      <Text size="caption">{label}</Text>
    </div>
  );
}
