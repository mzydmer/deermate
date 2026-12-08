"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { dmCopy } from "../i18n/copy";
import { Badge, Checkbox, Heading, Text } from "../ui";

export function AuthShowcase({ zh }: { zh: boolean }) {
  const pathname = usePathname();
  const isSetup = pathname?.startsWith("/setup") ?? false;

  return (
    <aside
      data-testid="auth-showcase"
      aria-label="DeerMate architecture overview"
      className="dm-auth-showcase"
    >
      <div className="dm-auth-showcase-inner">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2 rounded-ds-full bg-link"
            />
            <Text size="caption" mono tone="muted">
              {dmCopy(zh, isSetup ? "auth.eyebrow.setup" : "auth.eyebrow.login")}
            </Text>
          </div>
          <Badge variant={isSetup ? "info" : "default"}>v0.1 · MIT</Badge>
        </div>

        <div className="dm-auth-vector-wrap">
          <svg
            viewBox="0 0 480 326"
            fill="none"
            role="img"
            aria-label={dmCopy(
              zh,
              isSetup ? "auth.vector.title.setup" : "auth.vector.title.login",
            )}
            className="dm-auth-vector"
          >
            {/* Subtle architectural blueprint grid & corner crosshairs */}
            <g stroke="var(--ds-colors-hairline)" strokeWidth="1">
              <line x1="24" y1="54" x2="456" y2="54" strokeOpacity="0.6" />
              <line x1="24" y1="163" x2="456" y2="163" strokeOpacity="0.6" />
              <line x1="24" y1="272" x2="456" y2="272" strokeOpacity="0.6" />
              <line x1="120" y1="18" x2="120" y2="308" strokeOpacity="0.5" />
              <line x1="240" y1="18" x2="240" y2="308" strokeOpacity="0.6" />
              <line x1="360" y1="18" x2="360" y2="308" strokeOpacity="0.5" />
            </g>
            <g
              stroke="var(--ds-colors-hairline-strong)"
              strokeWidth="1.2"
              strokeLinecap="round"
            >
              <path d="M20 24h8M24 20v8" />
              <path d="M452 24h8M456 20v8" />
              <path d="M20 302h8M24 298v8" />
              <path d="M452 302h8M456 298v8" />
            </g>

            {/* Concentric security & routing perimeter rings */}
            <circle
              cx="240"
              cy="162"
              r="118"
              stroke="var(--ds-colors-hairline-strong)"
              strokeOpacity="0.38"
              strokeWidth="1"
              strokeDasharray="3 5"
            />
            <circle
              cx="240"
              cy="162"
              r="76"
              stroke="var(--ds-colors-link)"
              strokeOpacity="0.28"
              strokeWidth="1.25"
            />

            {/* Vector spokes from Go Control Hub to 3 domain vertices */}
            <line
              x1="240"
              y1="118"
              x2="240"
              y2="78"
              stroke="var(--ds-colors-link)"
              strokeWidth="1.75"
            />
            <line
              x1="196"
              y1="188"
              x2="136"
              y2="232"
              stroke="var(--ds-colors-ink)"
              strokeOpacity="0.45"
              strokeWidth="1.5"
            />
            <line
              x1="284"
              y1="188"
              x2="344"
              y2="232"
              stroke="var(--ds-colors-link)"
              strokeOpacity="0.65"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />

            {/* Spoke junction nodes */}
            <circle
              cx="240"
              cy="98"
              r="3.5"
              fill="var(--ds-colors-canvas)"
              stroke="var(--ds-colors-link)"
              strokeWidth="2"
            />
            <circle
              cx="166"
              cy="210"
              r="3.25"
              fill="var(--ds-colors-canvas)"
              stroke="var(--ds-colors-hairline-strong)"
              strokeWidth="1.75"
            />
            <circle
              cx="314"
              cy="210"
              r="3.25"
              fill="var(--ds-colors-canvas)"
              stroke="var(--ds-colors-link)"
              strokeWidth="1.75"
            />

            {/* Top Vertex: Private Assistant · Dual-Track */}
            <g transform="translate(132, 16)">
              <rect
                width="216"
                height="60"
                rx="12"
                fill="var(--ds-colors-canvas)"
                stroke="var(--ds-colors-hairline)"
                strokeWidth="1.25"
              />
              <rect
                x="12"
                y="14"
                width="32"
                height="32"
                rx="8"
                fill="var(--ds-colors-canvas-soft-2)"
                stroke="var(--ds-colors-hairline)"
                strokeWidth="1"
              />
              <path
                d="M22 27h12M22 33h8"
                stroke="var(--ds-colors-ink)"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="204" cy="14" r="2.75" fill="var(--ds-colors-link)" />
              <text
                x="54"
                y="28"
                fill="var(--ds-colors-ink)"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="var(--ds-fontFamilies-sans)"
              >
                {dmCopy(zh, "auth.vector.node1")}
              </text>
              <text
                x="54"
                y="44"
                fill="var(--ds-colors-mute)"
                fontSize="10.5"
                fontFamily="var(--ds-fontFamilies-mono)"
              >
                {dmCopy(zh, "auth.vector.node1Sub")}
              </text>
            </g>

            {/* Center Hub: DeerMate Go Control Plane */}
            <g transform="translate(168, 118)">
              <rect
                x="-4"
                y="-4"
                width="152"
                height="96"
                rx="20"
                stroke={
                  isSetup
                    ? "var(--ds-colors-link)"
                    : "var(--ds-colors-hairline-strong)"
                }
                strokeOpacity={isSetup ? "0.55" : "0.28"}
                strokeWidth="1.25"
              />
              <rect
                width="144"
                height="88"
                rx="16"
                fill="var(--ds-colors-primary)"
                stroke={
                  isSetup
                    ? "var(--ds-colors-link)"
                    : "var(--ds-colors-hairline-strong)"
                }
                strokeWidth={isSetup ? "2" : "1"}
              />
              {/* Geometric antler + smart-glasses vector emblem */}
              <path
                d="M62 27 L57 18 L57 11 M57 18 L51 14 M82 27 L87 18 L87 11 M87 18 L93 14"
                stroke="var(--ds-colors-on-primary)"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect
                x="58"
                y="29"
                width="12"
                height="9"
                rx="3"
                stroke="var(--ds-colors-on-primary)"
                strokeWidth="1.6"
              />
              <rect
                x="74"
                y="29"
                width="12"
                height="9"
                rx="3"
                stroke="var(--ds-colors-on-primary)"
                strokeWidth="1.6"
              />
              <line
                x1="70"
                y1="33"
                x2="74"
                y2="33"
                stroke="var(--ds-colors-on-primary)"
                strokeWidth="1.6"
              />
              <text
                x="72"
                y="58"
                textAnchor="middle"
                fill="var(--ds-colors-on-primary)"
                fontSize="12"
                fontWeight="600"
                fontFamily="var(--ds-fontFamilies-sans)"
              >
                {dmCopy(zh, "auth.vector.hub")}
              </text>
              <text
                x="72"
                y="74"
                textAnchor="middle"
                fill="var(--ds-colors-on-primary)"
                fillOpacity="0.72"
                fontSize="9.5"
                fontFamily="var(--ds-fontFamilies-mono)"
              >
                {dmCopy(zh, "auth.vector.hubSub")}
              </text>
            </g>

            {/* Bottom-Left Vertex: Controllable Memory · Forget Barrier */}
            <g transform="translate(16, 234)">
              <rect
                width="212"
                height="62"
                rx="12"
                fill="var(--ds-colors-canvas)"
                stroke="var(--ds-colors-hairline)"
                strokeWidth="1.25"
              />
              <rect
                x="12"
                y="15"
                width="32"
                height="32"
                rx="8"
                fill="var(--ds-colors-canvas-soft-2)"
                stroke="var(--ds-colors-hairline)"
                strokeWidth="1"
              />
              <path
                d="M23 31l3.5 3.5 6.5-7"
                stroke="var(--ds-colors-ink)"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <text
                x="54"
                y="29"
                fill="var(--ds-colors-ink)"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="var(--ds-fontFamilies-sans)"
              >
                {dmCopy(zh, "auth.vector.node2")}
              </text>
              <text
                x="54"
                y="45"
                fill="var(--ds-colors-mute)"
                fontSize="10.5"
                fontFamily="var(--ds-fontFamilies-mono)"
              >
                {dmCopy(zh, "auth.vector.node2Sub")}
              </text>
            </g>

            {/* Bottom-Right Vertex: Scoped Machine · Independent Proof */}
            <g transform="translate(248, 234)">
              <rect
                width="216"
                height="62"
                rx="12"
                fill="var(--ds-colors-canvas)"
                stroke="var(--ds-colors-hairline)"
                strokeWidth="1.25"
              />
              <rect
                x="12"
                y="15"
                width="32"
                height="32"
                rx="8"
                fill="var(--ds-colors-canvas-soft-2)"
                stroke="var(--ds-colors-link)"
                strokeOpacity="0.45"
                strokeWidth="1"
              />
              <path
                d="M23 27l4 4-4 4M30 35h5"
                stroke="var(--ds-colors-link)"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="204" cy="14" r="2.75" fill="var(--ds-colors-link)" />
              <text
                x="54"
                y="29"
                fill="var(--ds-colors-ink)"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="var(--ds-fontFamilies-sans)"
              >
                {dmCopy(zh, "auth.vector.node3")}
              </text>
              <text
                x="54"
                y="45"
                fill="var(--ds-colors-mute)"
                fontSize="10.5"
                fontFamily="var(--ds-fontFamilies-mono)"
              >
                {dmCopy(zh, "auth.vector.node3Sub")}
              </text>
            </g>
          </svg>
        </div>

        <div className="grid gap-3">
          <Heading level={2} className="dm-auth-showcase-title">
            {dmCopy(
              zh,
              isSetup ? "auth.vector.title.setup" : "auth.vector.title.login",
            )}
          </Heading>
          <Text as="p" tone="body">
            {dmCopy(
              zh,
              isSetup ? "auth.vector.body.setup" : "auth.vector.body.login",
            )}
          </Text>
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div className="rounded-ds-md border border-hairline bg-canvas px-3 py-2">
              <Text size="caption" mono tone="ink" className="block truncate">
                {dmCopy(zh, "auth.vector.pill1")}
              </Text>
            </div>
            <div className="rounded-ds-md border border-hairline bg-canvas px-3 py-2">
              <Text size="caption" mono tone="ink" className="block truncate">
                {dmCopy(zh, "auth.vector.pill2")}
              </Text>
            </div>
            <div className="rounded-ds-md border border-hairline bg-canvas px-3 py-2">
              <Text size="caption" mono tone="ink" className="block truncate">
                {dmCopy(zh, "auth.vector.pill3")}
              </Text>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

export function AuthRememberRow({
  zh,
  checked,
  onCheckedChange,
}: {
  zh: boolean;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-ds-md border border-hairline bg-canvas-soft px-3.5 py-2.5">
      <Checkbox
        checked={checked}
        onChange={(event) => onCheckedChange(event.currentTarget.checked)}
        className="mt-0.5 shrink-0"
      />
      <span className="grid gap-0.5">
        <Text tone="ink" className="font-medium">
          {dmCopy(zh, "auth.remember.title")}
        </Text>
        <Text size="caption" tone="muted">
          {dmCopy(zh, "auth.remember.desc")}
        </Text>
      </span>
    </label>
  );
}

export function AuthOnboardingSteps({
  zh,
  needsSetup,
}: {
  zh: boolean;
  needsSetup: boolean;
}) {
  return (
    <div
      data-testid="auth-onboarding-guide"
      className="grid gap-2.5 border-t border-hairline pt-4"
    >
      <Text size="caption" mono tone="muted">
        {dmCopy(zh, "auth.onboarding.heading")}
      </Text>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <div className="grid content-start gap-1 rounded-ds-md border border-hairline bg-canvas-soft p-3">
          <div className="flex items-center justify-between gap-2">
            <Text size="caption" mono tone={needsSetup ? "link" : "muted"}>
              {dmCopy(zh, "auth.onboarding.step1.tag")}
            </Text>
            {needsSetup && (
              <Link
                href="/setup"
                className="text-caption font-medium text-link-deep"
              >
                /setup →
              </Link>
            )}
          </div>
          <Text tone="ink" className="font-medium">
            {dmCopy(zh, "auth.onboarding.step1.title")}
          </Text>
          <Text as="p" size="caption" tone="body">
            {dmCopy(zh, "auth.onboarding.step1.desc")}
          </Text>
        </div>
        <div className="grid content-start gap-1 rounded-ds-md border border-hairline bg-canvas-soft p-3">
          <Text size="caption" mono tone="muted">
            {dmCopy(zh, "auth.onboarding.step2.tag")}
          </Text>
          <Text tone="ink" className="font-medium">
            {dmCopy(zh, "auth.onboarding.step2.title")}
          </Text>
          <Text as="p" size="caption" tone="body">
            {dmCopy(zh, "auth.onboarding.step2.desc")}
          </Text>
        </div>
      </div>
    </div>
  );
}
