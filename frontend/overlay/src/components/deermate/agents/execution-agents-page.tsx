"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as React from "react";

import { useAuth } from "@/core/auth/AuthProvider";
import { useI18n } from "@/core/i18n/hooks";

import { dmCopy } from "../i18n/copy";
import { ExecutionAgentsSurface } from "../patterns/agent-surfaces";

import {
  agentsAPI,
  groupAdaptersByDevice,
  type AdapterRecordView,
} from "./model";

export function ExecutionAgentsPage() {
  const { user } = useAuth();
  const { locale } = useI18n();
  const zh = locale === "zh-CN";
  const isAdmin = user?.system_role === "admin";
  const owner = user?.id ?? "";
  const qc = useQueryClient();

  const [selectedDeviceId, setSelectedDeviceId] = React.useState("");
  const [saveError, setSaveError] = React.useState("");

  const listQuery = useQuery({
    queryKey: ["deermate", "agent-adapters", owner],
    queryFn: () => agentsAPI.list(),
    enabled: Boolean(owner && isAdmin),
    staleTime: 15_000,
    retry: false,
  });

  const groups = React.useMemo(
    () => groupAdaptersByDevice(listQuery.data?.adapters ?? []),
    [listQuery.data?.adapters],
  );

  React.useEffect(() => {
    if (groups.length === 0) return;
    if (!selectedDeviceId || !groups.some((g) => g.device_id === selectedDeviceId)) {
      setSelectedDeviceId(groups[0]!.device_id);
    }
  }, [groups, selectedDeviceId]);

  const updateMutation = useMutation({
    mutationFn: ({
      deviceId,
      adapterId,
      patch,
    }: {
      deviceId: string;
      adapterId: string;
      patch: { enabled?: boolean; is_default?: boolean };
    }) => agentsAPI.update(deviceId, adapterId, patch),
    onMutate: () => setSaveError(""),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["deermate", "agent-adapters", owner] });
    },
    onError: () => {
      setSaveError(dmCopy(zh, "agents.saveError"));
    },
  });

  if (!owner || !isAdmin) return null;

  return (
    <ExecutionAgentsSurface
      zh={zh}
      groups={groups}
      selectedDeviceId={selectedDeviceId}
      onSelectDevice={setSelectedDeviceId}
      quarantined={Boolean(listQuery.data?.quarantined)}
      loading={listQuery.isLoading}
      busy={updateMutation.isPending}
      loadError={listQuery.isError ? dmCopy(zh, "agents.loadError") : ""}
      saveError={saveError}
      onRetry={() => void listQuery.refetch()}
      onToggleEnabled={(item: AdapterRecordView, next: boolean) =>
        updateMutation.mutate({
          deviceId: item.device_id,
          adapterId: item.adapter_id,
          patch: { enabled: next },
        })
      }
      onSetDefault={(item: AdapterRecordView) =>
        updateMutation.mutate({
          deviceId: item.device_id,
          adapterId: item.adapter_id,
          patch: { is_default: true },
        })
      }
    />
  );
}
