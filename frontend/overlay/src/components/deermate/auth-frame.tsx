"use client";
import { Moon, Sun } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import { useI18n } from "@/core/i18n/hooks";

import { BrandMarkImage } from "./brand";
import { dmCopy } from "./i18n/copy";
import { Button, Card, IconButton } from "./ui";
export function AuthFrame({ children }: { children: React.ReactNode }) {
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dark = mounted && resolvedTheme === "dark";
  return (
    <main data-testid="auth" className="dm-auth">
      <Card data-testid="auth-card" className="dm-auth-card grid gap-6">
        <Link data-testid="wordmark" href="/" className="dm-wordmark justify-center">
          <BrandMarkImage size={28} />
          DeerMate
        </Link>
        {children}
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button asChild variant="ghost">
            <Link href="/" data-testid="auth-home-link">
              {dmCopy(zh, "common.home")}
            </Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/docs">{dmCopy(zh, "common.docs")}</Link>
          </Button>
          <IconButton
            label={dmCopy(zh, "common.theme")}
            icon={dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            onClick={() => setTheme(dark ? "light" : "dark")}
          />
        </div>
      </Card>
    </main>
  );
}
