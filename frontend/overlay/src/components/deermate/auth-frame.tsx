"use client";

import { ArrowLeft, ArrowUpRight, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import { useI18n } from "@/core/i18n/hooks";

import { BrandMarkImage } from "./brand";
import { dmCopy } from "./i18n/copy";
import { AuthShowcase } from "./patterns/auth-showcase";
import { Button, IconButton, Text } from "./ui";

export function AuthFrame({ children }: { children: React.ReactNode }) {
  const { locale, changeLocale } = useI18n();
  const zh = locale === "zh-CN";
  const nextLocale = locale === "zh-CN" ? "en-US" : "zh-CN";
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dark = mounted && resolvedTheme === "dark";

  return (
    <main data-testid="auth" className="dm-auth">
      <div className="dm-auth-pane">
        <header className="dm-auth-bar">
          <Link data-testid="wordmark" prefetch={false} href="/" className="dm-wordmark">
            <BrandMarkImage size={26} />
            <span>DeerMate</span>
          </Link>
          <div className="flex items-center gap-1.5">
            <Button asChild variant="ghost" size="sm">
              <Link prefetch={false} href="/" data-testid="auth-home-link">
                <ArrowLeft className="size-3.5" />
                {dmCopy(zh, "auth.nav.home")}
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={dmCopy(zh, "shell.lang.label")}
              onClick={() => changeLocale?.(nextLocale)}
            >
              {dmCopy(zh, "shell.lang")}
            </Button>
            <IconButton
              label={dmCopy(zh, "common.theme")}
              icon={
                dark ? <Sun className="size-4" /> : <Moon className="size-4" />
              }
              onClick={() => setTheme(dark ? "light" : "dark")}
            />
          </div>
        </header>

        <div className="dm-auth-body">
          <div data-testid="auth-card" className="dm-auth-card">
            {children}
          </div>
        </div>

        <footer className="dm-auth-footer">
          <Text size="caption" mono tone="muted">
            {dmCopy(zh, "auth.footer.brand")}
          </Text>
          <Button asChild variant="ghost" size="sm">
            <Link prefetch={false} href="/docs/guide/overview">
              {dmCopy(zh, "auth.nav.docs")}
              <ArrowUpRight className="size-3.5" />
            </Link>
          </Button>
        </footer>
      </div>

      <AuthShowcase zh={zh} />
    </main>
  );
}
