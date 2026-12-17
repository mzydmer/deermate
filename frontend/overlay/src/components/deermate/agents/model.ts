import { fetch as authFetch } from "@/core/api/fetcher";
import { getBackendBaseURL } from "@/core/config";

export type AdapterHealth =
  | "ready"
  | "missing_binary"
  | "version_low"
  | "needs_login"
  | "error";

export type AdapterKind = "coding" | "research" | "browser" | "desktop";

export type AdapterEvidence = {
  diff: boolean;
  transcript: string;
  validation_hook: boolean;
};

export type AdapterRuntime = {
  binary: string | null;
  min_version: string | null;
};

export type AdapterManifest = {
  id: string;
  display_name: string;
  contract_version: number;
  kind: AdapterKind;
  capabilities: string[];
  write_scope: "none" | "worktree";
  session_model: "native_root" | "stateless";
  interrupt: "confirmed" | "best_effort" | "none";
  outbound_actions: string[];
  evidence: AdapterEvidence;
  runtime: AdapterRuntime;
};

export type AdapterRecordView = {
  device_id: string;
  device_name: string;
  device_online: boolean;
  grant_valid: boolean;
  adapter_id: string;
  health: AdapterHealth;
  detected_version?: string;
  health_reason?: string;
  enabled: boolean;
  is_default: boolean;
  updated_at: number;
  manifest: AdapterManifest;
};

export type AgentAdaptersResponse = {
  adapters: AdapterRecordView[];
  quarantined?: boolean;
};

export type DeviceAdapterGroup = {
  device_id: string;
  device_name: string;
  device_online: boolean;
  grant_valid: boolean;
  adapters: AdapterRecordView[];
};

export type DispatchRequest = {
  thread_id: string;
  goal: string;
  capabilities: string[];
  prefer?: string;
  current_adapter?: string;
  current_device?: string;
};

export type DispatchedTarget = {
  device_id: string;
  device_name: string;
  adapter_id: string;
  display_name: string;
  kind: AdapterKind;
  write_scope: string;
  capabilities: string[];
};

export type DispatchDecision = {
  decision_id?: string;
  status: string;
  admitted: boolean;
  chosen?: DispatchedTarget | null;
  reason: string;
  message: string;
  fallback_from?: string;
  required_capability?: string;
};

const DISPLAY_NAMES: Record<string, string> = {
  codex: "Codex",
  claude_code: "Claude Code",
  "claude-code": "Claude Code",
  gemini_cli: "Gemini CLI",
  "gemini-cli": "Gemini CLI",
  gemini: "Gemini CLI",
  qoder_cli: "Qoder CLI",
  "qoder-cli": "Qoder CLI",
  qoder: "Qoder CLI",
  deerflow: "DeerFlow",
};

export function adapterDisplayLabel(idOrName: string): string {
  const key = idOrName.trim().toLowerCase();
  if (!key) return "DeerFlow";
  return DISPLAY_NAMES[key] ?? idOrName;
}

export function isAdapterDispatchable(item: AdapterRecordView): boolean {
  return (
    item.enabled &&
    item.health === "ready" &&
    item.device_online &&
    item.grant_valid
  );
}

export function groupAdaptersByDevice(
  adapters: AdapterRecordView[],
): DeviceAdapterGroup[] {
  const byId = new Map<string, DeviceAdapterGroup>();
  for (const item of adapters) {
    const existing = byId.get(item.device_id);
    if (existing) {
      existing.adapters.push(item);
      existing.device_online = existing.device_online || item.device_online;
      existing.grant_valid = existing.grant_valid || item.grant_valid;
    } else {
      byId.set(item.device_id, {
        device_id: item.device_id,
        device_name: item.device_name || item.device_id,
        device_online: item.device_online,
        grant_valid: item.grant_valid,
        adapters: [item],
      });
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.device_online !== b.device_online) return a.device_online ? -1 : 1;
    const aSynth = a.device_id === "builtin" || a.device_id === "local";
    const bSynth = b.device_id === "builtin" || b.device_id === "local";
    if (aSynth !== bSynth) return aSynth ? 1 : -1;
    return a.device_name.localeCompare(b.device_name);
  });
}

export function pickDefaultAdapter(
  adapters: AdapterRecordView[],
): AdapterRecordView | null {
  return (
    adapters.find((a) => a.is_default && isAdapterDispatchable(a)) ??
    adapters.find((a) => isAdapterDispatchable(a)) ??
    adapters.find((a) => a.is_default) ??
    adapters[0] ??
    null
  );
}

async function adapterRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await authFetch(`${getBackendBaseURL()}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    throw Object.assign(new Error("agent_adapter_request_failed"), {
      status: response.status,
    });
  }
  return (await response.json()) as T;
}

export const agentsAPI = {
  list: () => adapterRequest<AgentAdaptersResponse>("/api/agent-adapters"),
  update: (
    deviceId: string,
    adapterId: string,
    patch: { enabled?: boolean; is_default?: boolean },
  ) =>
    adapterRequest<AdapterRecordView>(
      `/api/agent-adapters/${encodeURIComponent(deviceId)}/${encodeURIComponent(adapterId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(patch),
      },
    ),
  dispatch: (payload: DispatchRequest) =>
    adapterRequest<DispatchDecision>("/api/agent-adapters/dispatch", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
};
