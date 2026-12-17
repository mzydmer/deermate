"use client";

import { AlertTriangle, Check, ChevronDown, Cpu, ShieldCheck, Terminal, X } from "lucide-react";
import * as React from "react";

import {
  adapterDisplayLabel,
  isAdapterDispatchable,
  type AdapterHealth,
  type AdapterRecordView,
  type DispatchDecision,
} from "../agents/model";
import { type CopyKey, dmCopy, dmFormat } from "../i18n/copy";
import {
  Badge,
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Text,
} from "../ui";

const HEALTH_KEYS: Record<AdapterHealth, CopyKey> = {
  ready: "agents.health.ready",
  missing_binary: "agents.health.missing_binary",
  version_low: "agents.health.version_low",
  needs_login: "agents.health.needs_login",
  error: "agents.health.error",
};

export function ExecutorSwitcherMenu({
  zh,
  adapters,
  preferredAdapterId,
  preferredDeviceId,
  defaultAdapter,
  disabled = false,
  quarantined = false,
  loading = false,
  onSelect,
}: {
  zh: boolean;
  adapters: AdapterRecordView[];
  preferredAdapterId: string;
  preferredDeviceId: string;
  defaultAdapter: AdapterRecordView | null;
  disabled?: boolean;
  quarantined?: boolean;
  loading?: boolean;
  onSelect: (adapterId: string, deviceId: string) => void;
}) {
  const selected =
    adapters.find(
      (a) =>
        a.adapter_id === preferredAdapterId &&
        (!preferredDeviceId || a.device_id === preferredDeviceId),
    ) ?? null;

  const activeName = selected
    ? adapterDisplayLabel(selected.manifest.display_name || selected.adapter_id)
    : defaultAdapter
      ? adapterDisplayLabel(
          defaultAdapter.manifest.display_name || defaultAdapter.adapter_id,
        )
      : "DeerFlow";

  const buttonLabel = loading
    ? dmCopy(zh, "chat.executor.loading")
    : selected
      ? dmFormat(zh, "chat.executor.selected", { name: activeName })
      : dmFormat(zh, "chat.executor.auto", { name: activeName });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="composer-executor-switcher"
          aria-label={dmCopy(zh, "chat.executor.button")}
          disabled={disabled || quarantined}
          className="inline-flex max-w-48 items-center gap-1.5 text-caption"
        >
          <Cpu className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{buttonLabel}</span>
          <ChevronDown className="size-3 shrink-0" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel>{dmCopy(zh, "chat.executor.menuTitle")}</DropdownMenuLabel>
        <DropdownMenuItem
          data-testid="executor-option-auto"
          onSelect={() => onSelect("", "")}
        >
          <div className="flex w-full items-center justify-between gap-2">
            <span>
              {dmFormat(zh, "chat.executor.auto", {
                name: defaultAdapter
                  ? adapterDisplayLabel(
                      defaultAdapter.manifest.display_name ||
                        defaultAdapter.adapter_id,
                    )
                  : "DeerFlow",
              })}
            </span>
            {!preferredAdapterId && (
              <Check className="size-3.5 shrink-0" aria-hidden="true" />
            )}
          </div>
        </DropdownMenuItem>
        {adapters.length > 0 && <DropdownMenuSeparator />}
        {adapters.map((item) => {
          const ready = isAdapterDispatchable(item);
          const isCurrent =
            preferredAdapterId === item.adapter_id &&
            preferredDeviceId === item.device_id;
          return (
            <DropdownMenuItem
              key={`${item.device_id}:${item.adapter_id}`}
              data-testid={`executor-option-${item.device_id}-${item.adapter_id}`}
              disabled={!ready}
              onSelect={() => onSelect(item.adapter_id, item.device_id)}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <div className="grid min-w-0">
                  <span className="truncate font-medium">
                    {adapterDisplayLabel(
                      item.manifest.display_name || item.adapter_id,
                    )}
                  </span>
                  <span className="truncate text-caption text-muted">
                    {item.device_name} · {dmCopy(zh, HEALTH_KEYS[item.health])}
                  </span>
                </div>
                {isCurrent && (
                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                )}
              </div>
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <div className="px-2 py-1.5">
          <Text size="caption" tone="muted">
            {dmCopy(zh, "chat.executor.menuHint")}
          </Text>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ExecutorFallbackNotice({
  zh,
  decision,
}: {
  zh: boolean;
  decision: DispatchDecision | null;
}) {
  if (!decision) return null;
  const hasFallback = Boolean(decision.fallback_from);
  const blocked = !decision.admitted;
  if (!hasFallback && !blocked) return null;

  const actualName = decision.chosen
    ? adapterDisplayLabel(decision.chosen.display_name || decision.chosen.adapter_id)
    : "DeerFlow";

  return (
    <Card
      variant="compact"
      data-testid="executor-fallback-notice"
      className="mb-2 flex items-start gap-2 bg-canvas-soft px-3 py-2 text-caption"
    >
      <AlertTriangle
        className="mt-0.5 size-3.5 shrink-0 text-warning-deep"
        aria-hidden="true"
      />
      <div className="grid min-w-0 gap-0.5">
        <Text size="caption" tone="ink">
          {hasFallback
            ? dmFormat(zh, "chat.executor.fallbackNotice", {
                wanted: adapterDisplayLabel(decision.fallback_from ?? ""),
                actual: actualName,
              })
            : decision.message}
        </Text>
        {decision.reason && (
          <Text size="caption" tone="muted">
            {dmFormat(zh, "chat.executor.reason.fallback", {
              reason: decision.message || decision.reason,
            })}
          </Text>
        )}
      </div>
    </Card>
  );
}

export function CommandPermissionCard({
  zh,
  command,
  adapterName,
  status = "pending",
  busy = false,
  onDecide,
}: {
  zh: boolean;
  command: string;
  adapterName: string;
  status?: "pending" | "allow_once" | "allow_session" | "deny";
  busy?: boolean;
  onDecide: (choice: "allow_once" | "allow_session" | "deny") => void;
}) {
  const resolvedKey: CopyKey | null =
    status === "allow_once"
      ? "permission.resolved.allow_once"
      : status === "allow_session"
        ? "permission.resolved.allow_session"
        : status === "deny"
          ? "permission.resolved.deny"
          : null;

  return (
    <Card
      variant="compact"
      data-testid="command-permission-card"
      className="grid gap-3 bg-canvas p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Terminal className="size-4 text-link-deep" aria-hidden="true" />
          <Text size="sm" tone="ink" className="font-medium">
            {dmCopy(zh, "permission.cardTitle")}
          </Text>
        </div>
        <Badge variant="default" icon={ShieldCheck}>
          {adapterDisplayLabel(adapterName)}
        </Badge>
      </div>

      <div className="grid gap-1">
        <Text size="caption" tone="muted">
          {dmCopy(zh, "permission.commandLabel")}
        </Text>
        <pre className="overflow-x-auto rounded-ds-md border border-hairline bg-canvas-soft px-3 py-2 font-mono text-caption text-ink">
          {command}
        </pre>
      </div>

      {resolvedKey ? (
        <div>
          <Badge variant={status === "deny" ? "default" : "success"}>
            {dmCopy(zh, resolvedKey)}
          </Badge>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            data-testid="permission-allow-once"
            disabled={busy}
            onClick={() => onDecide("allow_once")}
          >
            <Check className="size-3.5" aria-hidden="true" />
            {dmCopy(zh, "permission.allowOnce")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            data-testid="permission-allow-session"
            disabled={busy}
            onClick={() => onDecide("allow_session")}
          >
            {dmCopy(zh, "permission.allowSession")}
          </Button>
          <Button
            size="sm"
            variant="danger"
            data-testid="permission-deny"
            disabled={busy}
            onClick={() => onDecide("deny")}
          >
            <X className="size-3.5" aria-hidden="true" />
            {dmCopy(zh, "permission.deny")}
          </Button>
        </div>
      )}
    </Card>
  );
}
