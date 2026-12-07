"use client";

import { useState } from "react";

import { dmCopy, type CopyKey } from "@/components/deermate/i18n/copy";
import { Badge, Button, Card, Text } from "@/components/deermate/ui";

export type WorkflowTabId = "dual" | "bound" | "memory";
export type ArchNodeId = "you" | "router" | "go" | "mem" | "worker";

const ARCH_NODE_KEYS: Record<
  ArchNodeId,
  { label: string; spec: CopyKey; tag: CopyKey }
> = {
  you: {
    label: "Owner",
    spec: "landing.arch.youSpec",
    tag: "landing.arch.youTag",
  },
  router: {
    label: "DeerFlow",
    spec: "landing.arch.routerSpec",
    tag: "landing.arch.routerTag",
  },
  go: {
    label: "Go Control",
    spec: "landing.arch.goSpec",
    tag: "landing.arch.goTag",
  },
  mem: {
    label: "DeerMem",
    spec: "landing.arch.memSpec",
    tag: "landing.arch.memTag",
  },
  worker: {
    label: "Worker",
    spec: "landing.arch.workerSpec",
    tag: "landing.arch.workerTag",
  },
};

export function CapabilityIconDiagram({
  kind,
}: {
  kind: "work" | "scope" | "memory";
}) {
  if (kind === "work") {
    return (
      <svg viewBox="0 0 88 44" width="88" height="44" aria-hidden="true">
        <rect
          x="2"
          y="6"
          width="36"
          height="14"
          rx="4"
          fill="var(--ds-colors-canvas-soft-2)"
          stroke="var(--ds-colors-hairline-strong)"
          strokeWidth="1.2"
        />
        <rect
          x="2"
          y="26"
          width="84"
          height="12"
          rx="4"
          fill="var(--ds-colors-link-bg-soft)"
          stroke="var(--ds-colors-link)"
          strokeWidth="1.2"
        />
        <circle cx="52" cy="13" r="4" fill="var(--ds-colors-ink)" />
        <line
          x1="40"
          y1="13"
          x2="47"
          y2="13"
          stroke="var(--ds-colors-ink)"
          strokeWidth="1.2"
        />
        <line
          x1="57"
          y1="13"
          x2="84"
          y2="13"
          stroke="var(--ds-colors-hairline-strong)"
          strokeWidth="1.2"
          strokeDasharray="3 3"
        />
      </svg>
    );
  }
  if (kind === "scope") {
    return (
      <svg viewBox="0 0 88 44" width="88" height="44" aria-hidden="true">
        <rect
          x="2"
          y="8"
          width="24"
          height="28"
          rx="5"
          fill="var(--ds-colors-canvas-soft-2)"
          stroke="var(--ds-colors-hairline-strong)"
          strokeWidth="1.2"
        />
        <rect
          x="34"
          y="4"
          width="22"
          height="36"
          rx="5"
          fill="var(--ds-colors-link-bg-soft)"
          stroke="var(--ds-colors-link)"
          strokeWidth="1.3"
        />
        <rect
          x="64"
          y="10"
          width="22"
          height="24"
          rx="5"
          fill="var(--ds-colors-canvas)"
          stroke="var(--ds-colors-hairline-strong)"
          strokeWidth="1.2"
        />
        <line
          x1="26"
          y1="22"
          x2="34"
          y2="22"
          stroke="var(--ds-colors-ink)"
          strokeWidth="1.2"
        />
        <line
          x1="56"
          y1="22"
          x2="64"
          y2="22"
          stroke="var(--ds-colors-link)"
          strokeWidth="1.2"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 88 44" width="88" height="44" aria-hidden="true">
      <circle
        cx="16"
        cy="22"
        r="12"
        fill="var(--ds-colors-canvas-soft-2)"
        stroke="var(--ds-colors-hairline-strong)"
        strokeWidth="1.2"
      />
      <path
        d="M34 22H52"
        stroke="var(--ds-colors-link)"
        strokeWidth="1.4"
        strokeDasharray="3 3"
      />
      <rect
        x="56"
        y="6"
        width="30"
        height="13"
        rx="4"
        fill="var(--ds-colors-link-bg-soft)"
        stroke="var(--ds-colors-link)"
        strokeWidth="1.2"
      />
      <rect
        x="56"
        y="25"
        width="30"
        height="13"
        rx="4"
        fill="var(--ds-colors-canvas)"
        stroke="var(--ds-colors-hairline-strong)"
        strokeWidth="1.2"
      />
    </svg>
  );
}

export function WorkflowStageIllustration({
  tab,
  zh,
}: {
  tab: WorkflowTabId;
  zh: boolean;
}) {
  if (tab === "dual") {
    return (
      <svg
        viewBox="0 0 680 210"
        width="100%"
        role="img"
        aria-label={dmCopy(zh, "landing.stage.tab1")}
      >
        <rect
          x="18"
          y="22"
          width="124"
          height="54"
          rx="10"
          fill="var(--ds-colors-canvas-soft)"
          stroke="var(--ds-colors-hairline-strong)"
          strokeWidth="1.4"
        />
        <text
          x="80"
          y="46"
          textAnchor="middle"
          fill="var(--ds-colors-ink)"
          fontSize="13"
          fontWeight="600"
        >
          {dmCopy(zh, "landing.svg.you")}
        </text>
        <text
          x="80"
          y="64"
          textAnchor="middle"
          fill="var(--ds-colors-mute)"
          fontSize="11"
        >
          {dmCopy(zh, "landing.svg.router")}
        </text>

        <line
          x1="142"
          y1="49"
          x2="656"
          y2="49"
          stroke="var(--ds-colors-hairline-strong)"
          strokeWidth="1.5"
        />
        <circle cx="320" cy="49" r="5" fill="var(--ds-colors-ink)" />
        <circle cx="510" cy="49" r="5" fill="var(--ds-colors-link)" />

        <rect
          x="96"
          y="112"
          width="118"
          height="58"
          rx="10"
          fill="var(--ds-colors-canvas)"
          stroke="var(--ds-colors-hairline-strong)"
          strokeWidth="1.4"
        />
        <text
          x="155"
          y="138"
          textAnchor="middle"
          fill="var(--ds-colors-ink)"
          fontSize="12"
          fontWeight="600"
        >
          {dmCopy(zh, "landing.svg.goGate")}
        </text>
        <text
          x="155"
          y="156"
          textAnchor="middle"
          fill="var(--ds-colors-mute)"
          fontSize="10.5"
        >
          operation_id
        </text>

        <rect
          x="234"
          y="112"
          width="116"
          height="58"
          rx="10"
          fill="var(--ds-colors-canvas)"
          stroke="var(--ds-colors-hairline-strong)"
          strokeWidth="1.4"
        />
        <text
          x="292"
          y="138"
          textAnchor="middle"
          fill="var(--ds-colors-ink)"
          fontSize="12"
          fontWeight="600"
        >
          {dmCopy(zh, "landing.svg.tunnel")}
        </text>
        <text
          x="292"
          y="156"
          textAnchor="middle"
          fill="var(--ds-colors-mute)"
          fontSize="10.5"
        >
          SSH · MCP
        </text>

        <rect
          x="370"
          y="112"
          width="154"
          height="58"
          rx="10"
          fill="var(--ds-colors-link-bg-soft)"
          stroke="var(--ds-colors-link)"
          strokeWidth="1.5"
        />
        <text
          x="447"
          y="138"
          textAnchor="middle"
          fill="var(--ds-colors-link-deep)"
          fontSize="12"
          fontWeight="600"
        >
          {dmCopy(zh, "landing.svg.scopedAgent")}
        </text>
        <text
          x="447"
          y="156"
          textAnchor="middle"
          fill="var(--ds-colors-body)"
          fontSize="10.5"
        >
          {dmCopy(zh, "landing.svg.authDevice")}
        </text>

        <rect
          x="544"
          y="112"
          width="116"
          height="58"
          rx="10"
          fill="var(--ds-colors-canvas-soft)"
          stroke="var(--ds-colors-link)"
          strokeWidth="1.4"
        />
        <text
          x="602"
          y="145"
          textAnchor="middle"
          fill="var(--ds-colors-link-deep)"
          fontSize="12"
          fontWeight="600"
        >
          {dmCopy(zh, "landing.svg.verify")}
        </text>

        <line
          x1="214"
          y1="141"
          x2="234"
          y2="141"
          stroke="var(--ds-colors-hairline-strong)"
          strokeWidth="1.4"
        />
        <line
          x1="350"
          y1="141"
          x2="370"
          y2="141"
          stroke="var(--ds-colors-link)"
          strokeWidth="1.4"
        />
        <line
          x1="524"
          y1="141"
          x2="544"
          y2="141"
          stroke="var(--ds-colors-link)"
          strokeWidth="1.4"
        />
      </svg>
    );
  }
  if (tab === "bound") {
    return (
      <svg
        viewBox="0 0 640 210"
        width="100%"
        role="img"
        aria-label={dmCopy(zh, "landing.stage.tab2")}
      >
        <rect
          x="24"
          y="34"
          width="176"
          height="136"
          rx="12"
          fill="var(--ds-colors-canvas-soft)"
          stroke="var(--ds-colors-hairline-strong)"
          strokeWidth="1.4"
        />
        <text
          x="112"
          y="74"
          textAnchor="middle"
          fill="var(--ds-colors-ink)"
          fontSize="13"
          fontWeight="600"
        >
          Go Control Plane
        </text>
        <text
          x="112"
          y="102"
          textAnchor="middle"
          fill="var(--ds-colors-mute)"
          fontSize="11.5"
        >
          op_7c22d109
        </text>
        <text
          x="112"
          y="128"
          textAnchor="middle"
          fill="var(--ds-colors-link-deep)"
          fontSize="12"
          fontWeight="600"
        >
          {dmCopy(zh, "landing.svg.noReplay")}
        </text>

        <line
          x1="200"
          y1="102"
          x2="386"
          y2="102"
          stroke="var(--ds-colors-error-deep)"
          strokeWidth="1.8"
          strokeDasharray="6 5"
        />
        <rect
          x="236"
          y="56"
          width="116"
          height="28"
          rx="6"
          fill="var(--ds-colors-error-soft)"
          stroke="var(--ds-colors-error-deep)"
          strokeWidth="1.2"
        />
        <text
          x="294"
          y="74"
          textAnchor="middle"
          fill="var(--ds-colors-error-deep)"
          fontSize="11"
          fontWeight="600"
        >
          outcome_unknown
        </text>

        <rect
          x="386"
          y="34"
          width="228"
          height="136"
          rx="12"
          fill="var(--ds-colors-canvas)"
          stroke="var(--ds-colors-link)"
          strokeWidth="1.6"
        />
        <text
          x="500"
          y="76"
          textAnchor="middle"
          fill="var(--ds-colors-ink)"
          fontSize="13"
          fontWeight="600"
        >
          Native Session Root
        </text>
        <text
          x="500"
          y="104"
          textAnchor="middle"
          fill="var(--ds-colors-mute)"
          fontSize="11.5"
        >
          {dmCopy(zh, "landing.svg.sameRoot")}
        </text>
        <text
          x="500"
          y="132"
          textAnchor="middle"
          fill="var(--ds-colors-link-deep)"
          fontSize="12"
          fontWeight="600"
        >
          {dmCopy(zh, "landing.svg.verify")}
        </text>
      </svg>
    );
  }
  return (
    <svg
      viewBox="0 0 640 210"
      width="100%"
      role="img"
      aria-label={dmCopy(zh, "landing.stage.tab3")}
    >
      <rect
        x="24"
        y="34"
        width="210"
        height="58"
        rx="10"
        fill="var(--ds-colors-canvas-soft)"
        stroke="var(--ds-colors-link)"
        strokeWidth="1.4"
      />
      <text
        x="129"
        y="68"
        textAnchor="middle"
        fill="var(--ds-colors-ink)"
        fontSize="12.5"
        fontWeight="500"
      >
        {dmCopy(zh, "landing.svg.mem1")}
      </text>

      <rect
        x="24"
        y="116"
        width="210"
        height="58"
        rx="10"
        fill="var(--ds-colors-canvas)"
        stroke="var(--ds-colors-error-deep)"
        strokeWidth="1.4"
        strokeDasharray="4 4"
      />
      <text
        x="129"
        y="150"
        textAnchor="middle"
        fill="var(--ds-colors-mute)"
        fontSize="12"
      >
        {dmCopy(zh, "landing.svg.mem2")}
      </text>

      <line
        x1="312"
        y1="26"
        x2="312"
        y2="184"
        stroke="var(--ds-colors-hairline-strong)"
        strokeWidth="2"
        strokeDasharray="5 5"
      />
      <rect
        x="266"
        y="86"
        width="92"
        height="32"
        rx="6"
        fill="var(--ds-colors-canvas-soft-2)"
        stroke="var(--ds-colors-hairline-strong)"
        strokeWidth="1.2"
      />
      <text
        x="312"
        y="106"
        textAnchor="middle"
        fill="var(--ds-colors-ink)"
        fontSize="11"
        fontWeight="600"
      >
        {dmCopy(zh, "landing.svg.barrier")}
      </text>

      <rect
        x="404"
        y="46"
        width="210"
        height="116"
        rx="12"
        fill="var(--ds-colors-link-bg-soft)"
        stroke="var(--ds-colors-link)"
        strokeWidth="1.5"
      />
      <text
        x="509"
        y="94"
        textAnchor="middle"
        fill="var(--ds-colors-link-deep)"
        fontSize="13"
        fontWeight="600"
      >
        SQLite FTS5 Context
      </text>
      <text
        x="509"
        y="122"
        textAnchor="middle"
        fill="var(--ds-colors-body)"
        fontSize="11.5"
      >
        Source Quote · Verified
      </text>
    </svg>
  );
}

export function ArchitectureInteractive({ zh }: { zh: boolean }) {
  const [selected, setSelected] = useState<ArchNodeId>("go");
  const spec = ARCH_NODE_KEYS[selected];

  const handleNodeKey = (id: ArchNodeId) => (event: React.KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setSelected(id);
    }
  };

  return (
    <div className="dm-landing-arch-wrap">
      <Card>
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={dmCopy(zh, "landing.arch.title")}>
          {(Object.keys(ARCH_NODE_KEYS) as ArchNodeId[]).map((nodeId) => (
            <Button
              key={nodeId}
              size="sm"
              variant={selected === nodeId ? "primary" : "secondary"}
              data-testid={`arch-node-btn-${nodeId}`}
              aria-pressed={selected === nodeId}
              onClick={() => setSelected(nodeId)}
            >
              {ARCH_NODE_KEYS[nodeId].label}
            </Button>
          ))}
        </div>
        <svg viewBox="0 0 560 250" width="100%" role="img" aria-label={dmCopy(zh, "landing.arch.title")}>
          <rect
            x="330"
            y="18"
            width="214"
            height="214"
            rx="14"
            fill="none"
            stroke="var(--ds-colors-control-border)"
            strokeWidth="1.4"
            strokeDasharray="5 5"
          />
          <text
            x="437"
            y="38"
            textAnchor="middle"
            fill="var(--ds-colors-mute)"
            fontSize="10.5"
            fontFamily="var(--ds-fontFamilies-mono)"
          >
            {dmCopy(zh, "landing.svg.localZone")}
          </text>

          <line x1="120" y1="125" x2="176" y2="125" stroke="var(--ds-colors-hairline-strong)" strokeWidth="1.5" />
          <line x1="236" y1="74" x2="236" y2="96" stroke="var(--ds-colors-hairline-strong)" strokeWidth="1.5" />
          <line x1="236" y1="154" x2="236" y2="176" stroke="var(--ds-colors-hairline-strong)" strokeWidth="1.5" />
          <line x1="296" y1="125" x2="352" y2="125" stroke="var(--ds-colors-link)" strokeWidth="1.7" strokeDasharray="5 5" />

          <g
            className="dm-landing-arch-node"
            data-selected={selected === "you"}
            role="button"
            tabIndex={0}
            aria-label="Owner node"
            onClick={() => setSelected("you")}
            onKeyDown={handleNodeKey("you")}
          >
            <rect x="24" y="99" width="96" height="52" rx="10" fill="var(--ds-colors-canvas)" stroke="var(--ds-colors-hairline-strong)" strokeWidth="1.4" />
            <text x="72" y="129" textAnchor="middle" fill="var(--ds-colors-ink)" fontSize="13" fontWeight="600">
              {dmCopy(zh, "landing.svg.you")}
            </text>
          </g>

          <g
            className="dm-landing-arch-node"
            data-selected={selected === "router"}
            role="button"
            tabIndex={0}
            aria-label="DeerFlow Router node"
            onClick={() => setSelected("router")}
            onKeyDown={handleNodeKey("router")}
          >
            <rect x="170" y="24" width="132" height="50" rx="10" fill="var(--ds-colors-canvas)" stroke="var(--ds-colors-hairline-strong)" strokeWidth="1.4" />
            <text x="236" y="54" textAnchor="middle" fill="var(--ds-colors-ink)" fontSize="12.5" fontWeight="600">
              DeerFlow Router
            </text>
          </g>

          <g
            className="dm-landing-arch-node"
            data-selected={selected === "go"}
            role="button"
            tabIndex={0}
            aria-label="Go Control node"
            onClick={() => setSelected("go")}
            onKeyDown={handleNodeKey("go")}
          >
            <rect x="170" y="96" width="132" height="58" rx="10" fill="var(--ds-colors-canvas-soft)" stroke="var(--ds-colors-ink)" strokeWidth="1.6" />
            <text x="236" y="121" textAnchor="middle" fill="var(--ds-colors-ink)" fontSize="13" fontWeight="600">
              Go Control
            </text>
            <text x="236" y="139" textAnchor="middle" fill="var(--ds-colors-mute)" fontSize="11">
              Auth · Scope
            </text>
          </g>

          <g
            className="dm-landing-arch-node"
            data-selected={selected === "mem"}
            role="button"
            tabIndex={0}
            aria-label="DeerMem node"
            onClick={() => setSelected("mem")}
            onKeyDown={handleNodeKey("mem")}
          >
            <rect x="170" y="176" width="132" height="48" rx="10" fill="var(--ds-colors-canvas)" stroke="var(--ds-colors-hairline-strong)" strokeWidth="1.4" />
            <text x="236" y="205" textAnchor="middle" fill="var(--ds-colors-ink)" fontSize="12.5" fontWeight="600">
              DeerMem + FTS5
            </text>
          </g>

          <g
            className="dm-landing-arch-node"
            data-selected={selected === "worker"}
            role="button"
            tabIndex={0}
            aria-label="Python Worker node"
            onClick={() => setSelected("worker")}
            onKeyDown={handleNodeKey("worker")}
          >
            <rect x="352" y="76" width="170" height="98" rx="12" fill="var(--ds-colors-canvas)" stroke="var(--ds-colors-link)" strokeWidth="1.6" />
            <text x="437" y="108" textAnchor="middle" fill="var(--ds-colors-ink)" fontSize="13" fontWeight="600">
              Python Worker
            </text>
            <text x="437" y="130" textAnchor="middle" fill="var(--ds-colors-link-deep)" fontSize="11" fontFamily="var(--ds-fontFamilies-mono)">
              Codex · MCP · Adapters
            </text>
            <text x="437" y="152" textAnchor="middle" fill="var(--ds-colors-mute)" fontSize="11">
              Diff &amp; Verification
            </text>
          </g>
        </svg>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-3">
          <Text as="p" size="sm" tone="body" data-testid="arch-node-spec">
            {dmCopy(zh, spec.spec)}
          </Text>
          <span data-testid="arch-node-tag">
            <Badge>{dmCopy(zh, spec.tag)}</Badge>
          </span>
        </div>
      </Card>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <Badge>{dmCopy(zh, "landing.arch.pillHttps")}</Badge>
        <Badge>{dmCopy(zh, "landing.arch.pillWorktree")}</Badge>
        <Badge variant="success">{dmCopy(zh, "landing.arch.pillVersion")}</Badge>
      </div>
    </div>
  );
}
