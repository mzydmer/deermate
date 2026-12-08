"use client";

import {
  BookOpen,
  ChevronUp,
  LogOut,
  Moon,
  Settings,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";

import { dmCopy } from "@/components/deermate/i18n/copy";
import {
  Avatar,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Text,
} from "@/components/deermate/ui";
import { useAuth } from "@/core/auth/AuthProvider";
import { useI18n } from "@/core/i18n/hooks";

import { useSettingsDialog } from "./settings";
import { useWorkspaceSidebarExpanded } from "./workspace-sidebar-frame";

export function WorkspaceNavMenu() {
  const { user, logout } = useAuth();
  const { locale, t } = useI18n();
  const { resolvedTheme, setTheme } = useTheme();
  const { openSettings } = useSettingsDialog();
  const expanded = useWorkspaceSidebarExpanded();
  const name = user?.email ?? "DeerMate";
  const isAdmin = user?.system_role === "admin";
  const zh = locale === "zh-CN";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          aria-label={name}
          className={
            expanded
              ? "h-auto w-full justify-start py-1.5"
              : "w-full justify-center px-0"
          }
        >
          <Avatar name={name} />
          {expanded && (
            <>
              <span className="grid min-w-0 flex-1 text-left">
                <Text tone="ink" className="truncate">
                  {name}
                </Text>
                <Text size="caption" tone="muted" className="truncate">
                  {dmCopy(
                    zh,
                    isAdmin ? "shell.role.admin" : "shell.role.member",
                  )}
                </Text>
              </span>
              <ChevronUp className="size-4 shrink-0" />
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start">
        <DropdownMenuItem onSelect={() => openSettings("appearance")}>
          <Settings className="size-4" />
          {t.common.settings}
        </DropdownMenuItem>
        {isAdmin && (
          <DropdownMenuItem asChild>
            <Link href="/admin" prefetch={false}>
              <ShieldCheck className="size-4" />
              {dmCopy(zh, "shell.adminConsole")}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link href="/docs/guide/overview">
            <BookOpen className="size-4" />
            {dmCopy(zh, "common.docs")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          <Moon className="size-4" />
          {dmCopy(zh, "common.theme")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void logout()}>
          <LogOut className="size-4" />
          {dmCopy(zh, "common.logout")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
