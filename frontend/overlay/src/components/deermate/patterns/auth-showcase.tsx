"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { dmCopy } from "../i18n/copy";
import { Badge, Heading, Text } from "../ui";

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
          <Text size="caption" mono tone="muted">
            {dmCopy(zh, isSetup ? "auth.eyebrow.setup" : "auth.eyebrow.login")}
          </Text>
          <Badge variant={isSetup ? "info" : "default"}>v0.1 · MIT</Badge>
        </div>

        <div className="dm-auth-vector-wrap">
          <svg
            viewBox="0 0 460 308"
            fill="none"
            role="img"
            aria-label={dmCopy(
              zh,
              isSetup ? "auth.vector.title.setup" : "auth.vector.title.login",
            )}
            className="dm-auth-vector"
          >
            {/* Outer architectural orbit rings */}
            <circle
              cx="230"
              cy="154"
              r="116"
              stroke="var(--ds-colors-hairline-strong)"
              strokeOpacity="0.35"
              strokeWidth="1"
              strokeDasharray="4 6"
            />
            <circle
              cx="230"
              cy="154"
              r="72"
              stroke="var(--ds-colors-hairline-strong)"
              strokeOpacity="0.45"
              strokeWidth="1"
            />

            {/* Vector spokes from Go Control Hub to 3 domain nodes */}
            <line
              x1="230"
              y1="116"
              x2="230"
              y2="68"
              stroke="var(--ds-colors-link)"
              strokeWidth="1.5"
            />
            <line
              x1="198"
              y1="176"
              x2="132"
              y2="222"
              stroke="var(--ds-colors-ink)"
              strokeOpacity="0.45"
              strokeWidth="1.5"
            />
            <line
              x1="262"
              y1="176"
              x2="328"
              y2="222"
              stroke="var(--ds-colors-ink)"
              strokeOpacity="0.45"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />

            {/* Directional signal dots on spokes */}
            <circle cx="230" cy="92" r="3" fill="var(--ds-colors-link)" />
            <circle
              cx="165"
              cy="199"
              r="2.75"
              fill="var(--ds-colors-hairline-strong)"
            />
            <circle cx="295" cy="199" r="2.75" fill="var(--ds-colors-link)" />

            {/* Top Node: Private Assistant · Dual-Track */}
            <g transform="translate(132, 20)">
              <rect
                width="196"
                height="48"
                rx="10"
                fill="var(--ds-colors-canvas)"
                stroke="var(--ds-colors-hairline)"
                strokeWidth="1.25"
              />
              <circle
                cx="24"
                cy="24"
                r="11"
                fill="var(--ds-colors-canvas-soft-2)"
                stroke="var(--ds-colors-hairline-strong)"
                strokeWidth="1"
              />
              <path
                d="M19.5 22.5h9M19.5 26.5h6"
                stroke="var(--ds-colors-ink)"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <text
                x="44"
                y="28"
                fill="var(--ds-colors-ink)"
                fontSize="12"
                fontWeight="500"
                fontFamily="var(--ds-fontFamilies-sans)"
              >
                {dmCopy(zh, "auth.vector.node1")}
              </text>
            </g>

            {/* Center Hub: DeerMate Go Control Plane + Geometric Antler & Smart-Glasses Mark */}
            <g transform="translate(174, 114)">
              <rect
                width="112"
                height="80"
                rx="16"
                fill="var(--ds-colors-primary)"
                stroke={
                  isSetup
                    ? "var(--ds-colors-link)"
                    : "var(--ds-colors-hairline-strong)"
                }
                strokeWidth={isSetup ? "2" : "1"}
              />
              {/* Minimalist geometric antler + smart-glasses vector emblem */}
              <path
                d="M46 29 L41 20 L41 13 M41 20 L35 16 M66 29 L71 20 L71 13 M71 20 L77 16"
                stroke="var(--ds-colors-on-primary)"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect
                x="42"
                y="31"
                width="12"
                height="9"
                rx="3"
                stroke="var(--ds-colors-on-primary)"
                strokeWidth="1.6"
              />
              <rect
                x="58"
                y="31"
                width="12"
                height="9"
                rx="3"
                stroke="var(--ds-colors-on-primary)"
                strokeWidth="1.6"
              />
              <line
                x1="54"
                y1="35"
                x2="58"
                y2="35"
                stroke="var(--ds-colors-on-primary)"
                strokeWidth="1.6"
              />
              <text
                x="56"
                y="62"
                textAnchor="middle"
                fill="var(--ds-colors-on-primary)"
                fontSize="11.5"
                fontWeight="600"
                fontFamily="var(--ds-fontFamilies-mono)"
              >
                {dmCopy(zh, "auth.vector.hub")}
              </text>
            </g>

            {/* Bottom-Left Node: Controllable Memory · Forget Barrier */}
            <g transform="translate(18, 222)">
              <rect
                width="196"
                height="52"
                rx="10"
                fill="var(--ds-colors-canvas)"
                stroke="var(--ds-colors-hairline)"
                strokeWidth="1.25"
              />
              <rect
                x="14"
                y="15"
                width="22"
                height="22"
                rx="6"
                fill="var(--ds-colors-canvas-soft-2)"
                stroke="var(--ds-colors-hairline-strong)"
                strokeWidth="1"
              />
              <path
                d="M21 26l3 3 5-6"
                stroke="var(--ds-colors-ink)"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <text
                x="45"
                y="30"
                fill="var(--ds-colors-ink)"
                fontSize="12"
                fontWeight="500"
                fontFamily="var(--ds-fontFamilies-sans)"
              >
                {dmCopy(zh, "auth.vector.node2")}
              </text>
            </g>

            {/* Bottom-Right Node: Scoped Machine · Independent Proof */}
            <g transform="translate(246, 222)">
              <rect
                width="196"
                height="52"
                rx="10"
                fill="var(--ds-colors-canvas)"
                stroke="var(--ds-colors-hairline)"
                strokeWidth="1.25"
              />
              <rect
                x="14"
                y="15"
                width="22"
                height="22"
                rx="6"
                fill="var(--ds-colors-canvas-soft-2)"
                stroke="var(--ds-colors-link)"
                strokeWidth="1"
              />
              <path
                d="M21 23l3 3-3 3M26 29h4"
                stroke="var(--ds-colors-link)"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <text
                x="45"
                y="30"
                fill="var(--ds-colors-ink)"
                fontSize="12"
                fontWeight="500"
                fontFamily="var(--ds-fontFamilies-sans)"
              >
                {dmCopy(zh, "auth.vector.node3")}
              </text>
            </g>
          </svg>
        </div>

        <div className="grid gap-3">
          <Heading level={2}>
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
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Badge>{dmCopy(zh, "auth.vector.pill1")}</Badge>
            <Badge>{dmCopy(zh, "auth.vector.pill2")}</Badge>
            <Badge>{dmCopy(zh, "auth.vector.pill3")}</Badge>
          </div>
        </div>
      </div>
    </aside>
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
      className="mt-2 grid gap-3 border-t border-hairline pt-5"
    >
      <Text size="caption" mono tone="muted">
        {dmCopy(zh, "auth.onboarding.heading")}
      </Text>
      <div className="grid gap-2.5">
        <div className="flex items-start gap-3 rounded-ds-md border border-hairline bg-canvas-soft p-3">
          <Badge variant={needsSetup ? "info" : "default"}>01</Badge>
          <div className="grid min-w-0 gap-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <Text tone="ink" className="font-medium">
                {dmCopy(zh, "auth.onboarding.step1.title")}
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
            <Text as="p" size="caption" tone="body">
              {dmCopy(zh, "auth.onboarding.step1.desc")}
            </Text>
          </div>
        </div>
        <div className="flex items-start gap-3 rounded-ds-md border border-hairline bg-canvas-soft p-3">
          <Badge>02</Badge>
          <div className="grid min-w-0 gap-0.5">
            <Text tone="ink" className="font-medium">
              {dmCopy(zh, "auth.onboarding.step2.title")}
            </Text>
            <Text as="p" size="caption" tone="body">
              {dmCopy(zh, "auth.onboarding.step2.desc")}
            </Text>
          </div>
        </div>
      </div>
    </div>
  );
}
