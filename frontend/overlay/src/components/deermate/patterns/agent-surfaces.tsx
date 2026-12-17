"use client";

import { Cpu, MonitorSmartphone, Plus, ShieldAlert, Star } from "lucide-react";
import * as React from "react";

import {
  adapterDisplayLabel,
  type AdapterHealth,
  type AdapterKind,
  type AdapterRecordView,
  type DeviceAdapterGroup,
} from "../agents/model";
import { type CopyKey, dmCopy } from "../i18n/copy";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Heading,
  MotionTabs,
  SectionHeader,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Switch,
  Text,
} from "../ui";

const HEALTH_KEYS: Record<AdapterHealth, CopyKey> = {
  ready: "agents.health.ready",
  missing_binary: "agents.health.missing_binary",
  version_low: "agents.health.version_low",
  needs_login: "agents.health.needs_login",
  error: "agents.health.error",
};

const HEALTH_VARIANTS: Record<
  AdapterHealth,
  "default" | "info" | "success" | "warning" | "danger"
> = {
  ready: "success",
  missing_binary: "danger",
  version_low: "warning",
  needs_login: "warning",
  error: "danger",
};

const KIND_KEYS: Record<AdapterKind, CopyKey> = {
  coding: "agents.kind.coding",
  research: "agents.kind.research",
  browser: "agents.kind.browser",
  desktop: "agents.kind.desktop",
};

export function ExecutionAgentsSurface({
  zh,
  groups,
  selectedDeviceId,
  onSelectDevice,
  quarantined,
  loading,
  busy,
  loadError,
  saveError,
  onRetry,
  onToggleEnabled,
  onSetDefault,
}: {
  zh: boolean;
  groups: DeviceAdapterGroup[];
  selectedDeviceId: string;
  onSelectDevice: (id: string) => void;
  quarantined: boolean;
  loading: boolean;
  busy: boolean;
  loadError: string;
  saveError: string;
  onRetry: () => void;
  onToggleEnabled: (item: AdapterRecordView, next: boolean) => void;
  onSetDefault: (item: AdapterRecordView) => void;
}) {
  const [connectOpen, setConnectOpen] = React.useState(false);

  const activeGroup =
    groups.find((g) => g.device_id === selectedDeviceId) ?? groups[0] ?? null;

  return (
    <div data-testid="settings-agents-page" className="grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionHeader
          icon={Cpu}
          title={dmCopy(zh, "agents.title")}
          description={dmCopy(zh, "agents.desc")}
        />
        <Button
          variant="secondary"
          size="sm"
          data-testid="agents-connect-button"
          onClick={() => setConnectOpen(true)}
        >
          <Plus className="size-4" aria-hidden="true" />
          {dmCopy(zh, "agents.connectBtn")}
        </Button>
      </div>

      {quarantined && (
        <div
          data-testid="agents-quarantine-banner"
          className="flex items-start gap-2 rounded-ds-md border border-hairline bg-warning-soft px-3.5 py-2.5 text-body-sm text-warning-deep"
        >
          <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{dmCopy(zh, "agents.quarantine")}</span>
        </div>
      )}

      {saveError && <ErrorBanner role="alert">{saveError}</ErrorBanner>}

      {loading ? (
        <div className="grid gap-3">
          <Skeleton label={dmCopy(zh, "agents.title")} />
          <Skeleton label={dmCopy(zh, "agents.title")} />
        </div>
      ) : loadError ? (
        <ErrorBanner retryLabel={dmCopy(zh, "common.retry")} onRetry={onRetry}>
          {loadError}
        </ErrorBanner>
      ) : groups.length === 0 ? (
        <Card
          variant="compact"
          data-testid="agents-empty-state"
          className="grid gap-3 bg-canvas-soft p-5"
        >
          <Heading level={3}>{dmCopy(zh, "agents.emptyTitle")}</Heading>
          <Text as="p" size="sm" tone="body">
            {dmCopy(zh, "agents.emptyDesc")}
          </Text>
          <div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConnectOpen(true)}
            >
              {dmCopy(zh, "agents.connectBtn")}
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4">
          <MotionTabs
            label={dmCopy(zh, "agents.deviceTabsLabel")}
            value={activeGroup?.device_id ?? ""}
            onChange={onSelectDevice}
            panelId="dm-agent-device-panel"
            idPrefix="dm-device-tab"
            items={groups.map((g) => ({
              id: g.device_id,
              label: `${g.device_name} (${g.adapters.length})`,
            }))}
          />

          {activeGroup && (
            <div
              id="dm-agent-device-panel"
              role="tabpanel"
              data-testid={`agents-device-panel-${activeGroup.device_id}`}
              className="grid gap-3"
            >
              <div className="flex flex-wrap items-center gap-2 text-caption">
                <MonitorSmartphone className="size-3.5 text-body" aria-hidden="true" />
                <Text size="caption" tone="ink" className="font-medium">
                  {activeGroup.device_name}
                </Text>
                <Badge
                  variant={activeGroup.device_online ? "success" : "default"}
                >
                  {dmCopy(
                    zh,
                    activeGroup.device_online
                      ? "agents.deviceOnline"
                      : "agents.deviceOffline",
                  )}
                </Badge>
                {!activeGroup.grant_valid && (
                  <Badge variant="warning">
                    {dmCopy(zh, "agents.grantRevoked")}
                  </Badge>
                )}
              </div>

              <ul className="grid gap-3">
                {activeGroup.adapters.map((item) => {
                  const displayName = adapterDisplayLabel(
                    item.manifest.display_name || item.adapter_id,
                  );
                  const canSetDefault =
                    item.enabled &&
                    item.device_online &&
                    item.grant_valid &&
                    !quarantined &&
                    !busy;

                  return (
                    <li
                      key={`${item.device_id}:${item.adapter_id}`}
                      data-testid={`agent-card-${item.device_id}-${item.adapter_id}`}
                    >
                      <Card
                        variant="compact"
                        className="flex flex-wrap items-start justify-between gap-4 bg-canvas p-4"
                      >
                        <div className="grid min-w-0 flex-1 gap-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <Heading level={3}>{displayName}</Heading>
                            {item.is_default && (
                              <Badge variant="info" icon={Star}>
                                {dmCopy(zh, "agents.defaultBadge")}
                              </Badge>
                            )}
                            <Badge variant={HEALTH_VARIANTS[item.health]}>
                              {dmCopy(zh, HEALTH_KEYS[item.health])}
                            </Badge>
                            <Badge variant="default">
                              {dmCopy(
                                zh,
                                KIND_KEYS[item.manifest.kind] ?? "agents.kind.coding",
                              )}
                            </Badge>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-caption text-body">
                            <span>
                              {dmCopy(
                                zh,
                                item.manifest.write_scope === "worktree"
                                  ? "agents.writeScope.worktree"
                                  : "agents.writeScope.none",
                              )}
                            </span>
                            {item.detected_version && (
                              <span className="font-mono tabular-nums">
                                {dmCopy(zh, "agents.versionPrefix")}
                                {item.detected_version}
                              </span>
                            )}
                          </div>

                          {item.health_reason && (
                            <Text as="p" size="caption" tone="danger">
                              {item.health_reason}
                            </Text>
                          )}

                          {item.manifest.capabilities.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {item.manifest.capabilities.map((cap) => (
                                <Badge key={cap} variant="default">
                                  <span className="font-mono">{cap}</span>
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {!item.is_default && (
                            <Button
                              variant="secondary"
                              size="sm"
                              data-testid={`agent-default-${item.device_id}-${item.adapter_id}`}
                              disabled={!canSetDefault}
                              onClick={() => onSetDefault(item)}
                            >
                              {dmCopy(zh, "agents.setDefault")}
                            </Button>
                          )}
                          <Switch
                            aria-label={displayName}
                            data-testid={`agent-toggle-${item.device_id}-${item.adapter_id}`}
                            checked={item.enabled}
                            disabled={quarantined || busy}
                            onCheckedChange={(next) =>
                              onToggleEnabled(item, next)
                            }
                          />
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      <Sheet open={connectOpen} onOpenChange={setConnectOpen}>
        <SheetContent
          data-testid="agents-connect-sheet"
          className="flex w-full max-w-md flex-col gap-4 p-5 sm:p-6"
        >
          <SheetHeader className="p-0">
            <SheetTitle>{dmCopy(zh, "agents.connectTitle")}</SheetTitle>
            <SheetDescription>{dmCopy(zh, "agents.connectDesc")}</SheetDescription>
          </SheetHeader>
          <Card variant="compact" className="grid gap-3 bg-canvas-soft p-4">
            <Text as="p" size="sm" tone="ink">
              {dmCopy(zh, "agents.connectStep1")}
            </Text>
            <Text as="p" size="sm" tone="ink">
              {dmCopy(zh, "agents.connectStep2")}
            </Text>
            <Text as="p" size="sm" tone="ink">
              {dmCopy(zh, "agents.connectStep3")}
            </Text>
          </Card>
        </SheetContent>
      </Sheet>
    </div>
  );
}
