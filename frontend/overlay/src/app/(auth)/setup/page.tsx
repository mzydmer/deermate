"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { RememberSessionOption } from "@/components/auth/remember-session-option";
import { dmCopy } from "@/components/deermate/i18n/copy";
import { LoadingRow } from "@/components/deermate/patterns/shell";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Field,
  Heading,
  Input,
  Text,
} from "@/components/deermate/ui";
import { getCsrfHeaders } from "@/core/api/fetcher";
import { useAuth } from "@/core/auth/AuthProvider";
import { loadRememberLoginPreference } from "@/core/auth/remember-login";
import {
  fetchSetupStatus,
  isSystemAlreadyInitializedError,
} from "@/core/auth/setup";
import { parseAuthError } from "@/core/auth/types";
import { useI18n } from "@/core/i18n/hooks";

type SetupMode = "loading" | "init_admin" | "change_password" | "unavailable";

export default function SetupPage() {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const { user, isAuthenticated } = useAuth();
  const { locale, t } = useI18n();
  const zh = locale === "zh-CN";
  const [mode, setMode] = useState<SetupMode>("loading");
  const [setupStatusAttempt, setSetupStatusAttempt] = useState(0);

  // --- Shared state ---
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [rememberMe, setRememberMe] = useState(
    () => loadRememberLoginPreference().rememberMe,
  );

  // --- Change-password mode only ---
  const [currentPassword, setCurrentPassword] = useState("");

  useEffect(() => {
    let cancelled = false;

    if (isAuthenticated && user?.needs_setup) {
      setMode("change_password");
    } else if (!isAuthenticated) {
      // Check if the system has no users yet. A slow Gateway must not leave the
      // setup page in an infinite loading state or silently redirect away.
      setMode("loading");
      void fetchSetupStatus()
        .then((data: { needs_setup?: boolean }) => {
          if (cancelled) return;
          if (data.needs_setup) {
            setMode("init_admin");
          } else {
            // System already set up and user is not logged in — go to login
            router.replace("/login");
          }
        })
        .catch(() => {
          if (!cancelled) setMode("unavailable");
        });
    } else {
      // Authenticated but needs_setup is false — already set up
      router.replace("/workspace");
    }

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, user, router, setupStatusAttempt]);

  // ── Init-admin handler ─────────────────────────────────────────────
  const handleInitAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (newPassword !== confirmPassword) {
      setError(dmCopy(zh, "setup.error.mismatch"));
      return;
    }
    if (newPassword.length < 8) {
      setError(dmCopy(zh, "setup.error.short"));
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/initialize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          email,
          password: newPassword,
          remember_me: rememberMe,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        if (isSystemAlreadyInitializedError(data)) {
          router.replace("/login");
          return;
        }
        const authError = parseAuthError(data);
        setError(authError.message);
        return;
      }

      router.push("/workspace");
    } catch {
      setError(dmCopy(zh, "setup.error.network"));
    } finally {
      setLoading(false);
    }
  };

  // ── Change-password handler ────────────────────────────────────────
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (newPassword !== confirmPassword) {
      setError(dmCopy(zh, "setup.error.mismatch"));
      return;
    }
    if (newPassword.length < 8) {
      setError(dmCopy(zh, "setup.error.short"));
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/change-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...getCsrfHeaders(),
        },
        credentials: "include",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          new_email: email || undefined,
          remember_me: rememberMe,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        const authError = parseAuthError(data);
        setError(authError.message);
        return;
      }

      router.push("/workspace");
    } catch {
      setError(dmCopy(zh, "setup.error.network"));
    } finally {
      setLoading(false);
    }
  };

  if (mode === "loading") {
    return (
      <div className="flex items-center justify-center py-8">
        <LoadingRow label={dmCopy(zh, "setup.loading")} />
      </div>
    );
  }

  if (mode === "unavailable") {
    return (
      <Card variant="compact" className="grid gap-4">
        <div className="grid gap-1">
          <Heading level={2}>{t.login.serviceUnavailableTitle}</Heading>
          <Text as="p" tone="body">
            {t.login.serviceUnavailableDescription}
          </Text>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="primary"
            onClick={() => {
              setMode("loading");
              setSetupStatusAttempt((attempt) => attempt + 1);
            }}
          >
            {t.login.retry}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => router.replace("/login")}
          >
            {t.login.signIn}
          </Button>
        </div>
      </Card>
    );
  }

  // ── Admin initialization form ──────────────────────────────────────
  if (mode === "init_admin") {
    return (
      <div className="grid w-full gap-6">
        <div className="grid gap-2">
          <div>
            <Badge variant="info">{dmCopy(zh, "setup.badge.init")}</Badge>
          </div>
          <Heading level={1}>{dmCopy(zh, "setup.init.title")}</Heading>
          <Text as="p" tone="body">
            {dmCopy(zh, "setup.init.subtitle")}
          </Text>
        </div>
        <form onSubmit={handleInitAdmin} className="grid gap-4">
          <Field label={dmCopy(zh, "setup.email")} htmlFor="email">
            <Input
              disabled={!hydrated}
              id="email"
              type="email"
              placeholder={dmCopy(zh, "setup.email.placeholder")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={dmCopy(zh, "setup.newPassword")} htmlFor="password">
              <Input
                disabled={!hydrated}
                id="password"
                type="password"
                placeholder={dmCopy(zh, "setup.newPassword.placeholder")}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={8}
              />
            </Field>
            <Field
              label={dmCopy(zh, "setup.confirmPassword")}
              htmlFor="confirmPassword"
            >
              <Input
                disabled={!hydrated}
                id="confirmPassword"
                type="password"
                placeholder={dmCopy(zh, "setup.confirmPassword.placeholder")}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={8}
              />
            </Field>
          </div>
          <RememberSessionOption
            checked={rememberMe}
            onCheckedChange={setRememberMe}
          />
          {error && <ErrorBanner>{error}</ErrorBanner>}
          <Button
            variant="primary"
            type="submit"
            className="w-full"
            disabled={loading || !hydrated}
          >
            {loading
              ? dmCopy(zh, "setup.submit.creating")
              : dmCopy(zh, "setup.submit.init")}
          </Button>
        </form>
        <div className="flex flex-wrap items-center justify-center gap-1">
          <Text size="caption" tone="muted">
            {dmCopy(zh, "setup.haveAdmin")}
          </Text>
          <Button asChild variant="link" size="sm">
            <Link href="/login">{dmCopy(zh, "setup.goLogin")}</Link>
          </Button>
        </div>
      </div>
    );
  }

  // ── Change-password form (needs_setup after login) ─────────────────
  return (
    <div className="grid w-full gap-6">
      <div className="grid gap-2">
        <div>
          <Badge variant="info">{dmCopy(zh, "setup.badge.password")}</Badge>
        </div>
        <Heading level={1}>{dmCopy(zh, "setup.password.title")}</Heading>
        <Text as="p" tone="body">
          {dmCopy(zh, "setup.password.subtitle")}
        </Text>
      </div>
      <form onSubmit={handleChangePassword} className="grid gap-4">
        <Field label={dmCopy(zh, "setup.yourEmail")} htmlFor="setupEmail">
          <Input
            id="setupEmail"
            disabled={!hydrated}
            type="email"
            placeholder={dmCopy(zh, "setup.email.placeholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <Field
          label={dmCopy(zh, "setup.currentPassword")}
          htmlFor="currentPassword"
        >
          <Input
            id="currentPassword"
            disabled={!hydrated}
            type="password"
            placeholder={dmCopy(zh, "setup.currentPassword")}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            required
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={dmCopy(zh, "setup.newPassword")} htmlFor="newPassword">
            <Input
              id="newPassword"
              disabled={!hydrated}
              type="password"
              placeholder={dmCopy(zh, "setup.newPassword.placeholder")}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              minLength={8}
            />
          </Field>
          <Field
            label={dmCopy(zh, "setup.confirmPassword")}
            htmlFor="confirmNewPassword"
          >
            <Input
              id="confirmNewPassword"
              disabled={!hydrated}
              type="password"
              placeholder={dmCopy(zh, "setup.confirmPassword.placeholder")}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              minLength={8}
            />
          </Field>
        </div>
        <RememberSessionOption
          checked={rememberMe}
          onCheckedChange={setRememberMe}
        />
        {error && <ErrorBanner>{error}</ErrorBanner>}
        <Button
          variant="primary"
          type="submit"
          className="w-full"
          disabled={loading || !hydrated}
        >
          {loading
            ? dmCopy(zh, "setup.submit.completing")
            : dmCopy(zh, "setup.submit.complete")}
        </Button>
      </form>
    </div>
  );
}
