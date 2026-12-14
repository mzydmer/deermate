"use client";

import {
  ArrowRight,
  BookOpen,
  Bot,
  Brain,
  CheckCircle2,
  Compass,
  FilterX,
  MessageSquarePlus,
  MessagesSquare,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { dmCopy } from "../i18n/copy";
import {
  Badge,
  Button,
  Card,
  Heading,
  SectionHeader,
  StatusBadge,
  Text,
} from "../ui";
import { cn } from "../ui/utils";

export function WorkspaceOnboardingCard({
  zh,
  modelsCount,
  hasMemories,
  collapsed,
  onToggleCollapsed,
  onOpenModels,
}: {
  zh: boolean;
  modelsCount: number;
  hasMemories: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onOpenModels: () => void;
}) {
  const hasModels = modelsCount > 0;
  // Step 1: models ready; Step 2: memory seeded; Step 3: optional on-demand (counts once step 1 & 2 ready or base 0..2)
  const readyCount = (hasModels ? 1 : 0) + (hasMemories ? 1 : 0);

  if (collapsed) {
    if (hasModels) return null;
    return (
      <Card
        as="section"
        variant="compact"
        data-testid="assistant-onboarding-collapsed"
        className="flex flex-wrap items-center justify-between gap-3 bg-canvas-soft"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-ds-md border border-hairline bg-canvas">
            <Bot className="size-4 text-link-deep" aria-hidden="true" />
          </span>
          <Text tone="ink" className="min-w-0">
            {dmCopy(zh, "onboarding.collapsedModelNotice")}
          </Text>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" onClick={onOpenModels}>
            {dmCopy(zh, "onboarding.step1.cta")}
          </Button>
          <Button variant="ghost" size="sm" onClick={onToggleCollapsed}>
            {dmCopy(zh, "onboarding.expand")}
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card
      as="section"
      data-testid="assistant-onboarding"
      aria-labelledby="dm-onboarding-heading"
      className="grid gap-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionHeader
          icon={Compass}
          title={
            <span
              id="dm-onboarding-heading"
              className="inline-flex flex-wrap items-center gap-2"
            >
              <span>{dmCopy(zh, "onboarding.title")}</span>
              <Badge variant={hasModels ? "success" : "info"}>
                {dmCopy(zh, "onboarding.progress")} {readyCount} / 3
              </Badge>
            </span>
          }
          description={dmCopy(zh, "onboarding.subtitle")}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="ghost" size="sm" asChild>
            <Link prefetch={false} href="/docs/guide/quickstart">
              <BookOpen className="size-4" aria-hidden="true" />
              {dmCopy(zh, "onboarding.quickstart")}
            </Link>
          </Button>
          <Button variant="ghost" size="sm" onClick={onToggleCollapsed}>
            {dmCopy(zh, "onboarding.collapse")}
          </Button>
        </div>
      </div>

      <div className="grid gap-3 min-[900px]:grid-cols-3">
        {/* Step 01: Connect Chat Model */}
        <div
          className={cn(
            "flex flex-col justify-between gap-3 rounded-ds-lg border p-4",
            hasModels
              ? "border-hairline bg-canvas-soft"
              : "border-hairline-strong bg-canvas-soft",
          )}
        >
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Text size="caption" mono tone="muted">
                {dmCopy(zh, "onboarding.step1.code")}
              </Text>
              <Badge variant={hasModels ? "success" : "warning"}>
                {hasModels
                  ? `${dmCopy(zh, "onboarding.step1.ready")} · ${modelsCount}`
                  : dmCopy(zh, "onboarding.step1.pending")}
              </Badge>
            </div>
            <div className="flex items-center gap-1.5">
              {hasModels ? (
                <CheckCircle2
                  className="size-4 shrink-0 text-success-deep"
                  aria-hidden="true"
                />
              ) : (
                <Bot
                  className="size-4 shrink-0 text-link-deep"
                  aria-hidden="true"
                />
              )}
              <Heading level={3}>
                {dmCopy(zh, "onboarding.step1.title")}
              </Heading>
            </div>
            <Text as="p" size="caption" tone="body">
              {dmCopy(zh, "onboarding.step1.desc")}
            </Text>
          </div>
          <div>
            <Button
              variant={hasModels ? "secondary" : "primary"}
              size="sm"
              onClick={onOpenModels}
            >
              {hasModels
                ? dmCopy(zh, "onboarding.step1.ctaManage")
                : dmCopy(zh, "onboarding.step1.cta")}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>

        {/* Step 02: Seed Personal Memory */}
        <div className="flex flex-col justify-between gap-3 rounded-ds-lg border border-hairline bg-canvas-soft p-4">
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Text size="caption" mono tone="muted">
                {dmCopy(zh, "onboarding.step2.code")}
              </Text>
              <Badge variant={hasMemories ? "success" : "default"}>
                {hasMemories
                  ? dmCopy(zh, "onboarding.step2.ready")
                  : dmCopy(zh, "onboarding.step2.optional")}
              </Badge>
            </div>
            <div className="flex items-center gap-1.5">
              <Brain className="size-4 shrink-0 text-ink" aria-hidden="true" />
              <Heading level={3}>
                {dmCopy(zh, "onboarding.step2.title")}
              </Heading>
            </div>
            <Text as="p" size="caption" tone="body">
              {dmCopy(zh, "onboarding.step2.desc")}
            </Text>
          </div>
          <div>
            <Button variant="secondary" size="sm" asChild>
              <Link href="/workspace/memory">
                {dmCopy(zh, "onboarding.step2.cta")}
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>

        {/* Step 03: Optional Machine / Worker Grants */}
        <div className="flex flex-col justify-between gap-3 rounded-ds-lg border border-hairline bg-canvas-soft p-4">
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Text size="caption" mono tone="muted">
                {dmCopy(zh, "onboarding.step3.code")}
              </Text>
              <Badge>{dmCopy(zh, "onboarding.step3.optional")}</Badge>
            </div>
            <div className="flex items-center gap-1.5">
              <ShieldCheck
                className="size-4 shrink-0 text-ink"
                aria-hidden="true"
              />
              <Heading level={3}>
                {dmCopy(zh, "onboarding.step3.title")}
              </Heading>
            </div>
            <Text as="p" size="caption" tone="body">
              {dmCopy(zh, "onboarding.step3.desc")}
            </Text>
          </div>
          <div>
            <Button variant="secondary" size="sm" asChild>
              <Link href="/admin/authorizations" prefetch={false}>
                {dmCopy(zh, "onboarding.step3.cta")}
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

export function ModelSettingsOnboardingBanner({ zh }: { zh: boolean }) {
  return (
    <Card
      variant="compact"
      data-testid="models-onboarding-banner"
      className="grid gap-2.5 bg-canvas-soft"
    >
      <div className="flex items-center gap-2">
        <Bot className="size-4 shrink-0 text-link-deep" aria-hidden="true" />
        <Text tone="ink" className="font-medium">
          {dmCopy(zh, "onboarding.modelsBanner.title")}
        </Text>
      </div>
      <ol className="grid gap-1.5 pl-1">
        <li>
          <Text size="caption" tone="body">
            {dmCopy(zh, "onboarding.modelsBanner.s1")}
          </Text>
        </li>
        <li>
          <Text size="caption" tone="body">
            {dmCopy(zh, "onboarding.modelsBanner.s2")}
          </Text>
        </li>
        <li>
          <Text size="caption" tone="body">
            {dmCopy(zh, "onboarding.modelsBanner.s3")}
          </Text>
        </li>
      </ol>
    </Card>
  );
}

export function AssistantStarterPromptsCard({
  zh,
  onSelectPrompt,
}: {
  zh: boolean;
  onSelectPrompt: (prompt: string) => void;
}) {
  const starters = [
    {
      id: "daily",
      icon: Sparkles,
      tag: dmCopy(zh, "starter.card1.tag"),
      title: dmCopy(zh, "starter.card1.title"),
      desc: dmCopy(zh, "starter.card1.desc"),
      prompt: dmCopy(zh, "starter.card1.prompt"),
    },
    {
      id: "work",
      icon: Terminal,
      tag: dmCopy(zh, "starter.card2.tag"),
      title: dmCopy(zh, "starter.card2.title"),
      desc: dmCopy(zh, "starter.card2.desc"),
      prompt: dmCopy(zh, "starter.card2.prompt"),
    },
    {
      id: "memory",
      icon: Brain,
      tag: dmCopy(zh, "starter.card3.tag"),
      title: dmCopy(zh, "starter.card3.title"),
      desc: dmCopy(zh, "starter.card3.desc"),
      prompt: dmCopy(zh, "starter.card3.prompt"),
    },
  ];

  return (
    <Card
      as="section"
      data-testid="assistant-empty-starters"
      aria-labelledby="dm-starter-heading"
      className="grid gap-4"
    >
      <SectionHeader
        icon={Sparkles}
        title={
          <span id="dm-starter-heading">{dmCopy(zh, "starter.title")}</span>
        }
        description={dmCopy(zh, "starter.subtitle")}
      />
      <div className="grid gap-2.5 min-[860px]:grid-cols-3">
        {starters.map(({ id, icon: Icon, tag, title, desc, prompt }) => (
          <Button
            key={id}
            type="button"
            variant="ghost"
            data-testid={`starter-card-${id}`}
            onClick={() => onSelectPrompt(prompt)}
            className="h-auto w-full flex-col items-stretch justify-between gap-2.5 rounded-ds-lg border border-hairline bg-canvas-soft p-3.5 text-left whitespace-normal"
          >
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Badge>{tag}</Badge>
                <Text size="caption" tone="link">
                  {dmCopy(zh, "starter.fillHint")} →
                </Text>
              </div>
              <div className="flex items-start gap-2 pt-0.5">
                <Icon
                  className="mt-0.5 size-4 shrink-0 text-ink"
                  aria-hidden="true"
                />
                <Text tone="ink" className="font-medium">
                  {title}
                </Text>
              </div>
              <Text as="p" size="caption" tone="body">
                {desc}
              </Text>
            </div>
          </Button>
        ))}
      </div>
    </Card>
  );
}

export function AssistantMemoryEmptySurface({ zh }: { zh: boolean }) {
  return (
    <div
      data-testid="assistant-memory-empty"
      className="grid gap-3 rounded-ds-lg border border-hairline bg-canvas-soft p-3.5"
    >
      <div className="grid gap-1">
        <Text tone="ink" className="font-medium">
          {dmCopy(zh, "memory.asideEmpty.title")}
        </Text>
        <Text as="p" size="caption" tone="body">
          {dmCopy(zh, "memory.asideEmpty.desc")}
        </Text>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Badge>{dmCopy(zh, "memory.asideEmpty.tag1")}</Badge>
        <Badge>{dmCopy(zh, "memory.asideEmpty.tag2")}</Badge>
      </div>
      <div>
        <Button variant="secondary" size="sm" asChild>
          <Link href="/workspace/memory">
            {dmCopy(zh, "memory.asideEmpty.cta")}
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </div>
  );
}

function DualTrackEmptySvg({ zh }: { zh: boolean }) {
  return (
    <svg
      viewBox="0 0 320 88"
      fill="none"
      aria-hidden="true"
      className="mx-auto block h-auto w-full max-w-[320px]"
    >
      <rect
        x="1"
        y="1"
        width="318"
        height="86"
        rx="12"
        fill="var(--ds-colors-canvas-soft)"
        stroke="var(--ds-colors-hairline)"
      />
      <line
        x1="104"
        y1="44"
        x2="130"
        y2="44"
        stroke="var(--ds-colors-link)"
        strokeWidth="1.5"
        strokeDasharray="3 3"
      />
      <line
        x1="214"
        y1="44"
        x2="236"
        y2="44"
        stroke="var(--ds-colors-link)"
        strokeWidth="1.5"
      />
      <rect
        x="14"
        y="20"
        width="90"
        height="48"
        rx="8"
        fill="var(--ds-colors-canvas)"
        stroke="var(--ds-colors-hairline)"
      />
      <circle cx="28" cy="36" r="4" fill="var(--ds-colors-ink)" />
      <rect
        x="38"
        y="34"
        width="50"
        height="4"
        rx="2"
        fill="var(--ds-colors-hairline-strong)"
      />
      <text
        x="24"
        y="56"
        fill="var(--ds-colors-body)"
        fontSize="9.5"
        fontFamily="var(--ds-fontFamilies-sans)"
      >
        {dmCopy(zh, "work.empty.svgChat")}
      </text>

      <rect
        x="130"
        y="20"
        width="84"
        height="48"
        rx="8"
        fill="var(--ds-colors-primary)"
      />
      <circle cx="144" cy="36" r="3.5" fill="var(--ds-colors-link)" />
      <rect
        x="153"
        y="34"
        width="46"
        height="4"
        rx="2"
        fill="var(--ds-colors-on-primary)"
        fillOpacity="0.65"
      />
      <text
        x="140"
        y="56"
        fill="var(--ds-colors-on-primary)"
        fontSize="9.5"
        fontFamily="var(--ds-fontFamilies-sans)"
      >
        {dmCopy(zh, "work.empty.svgWorker")}
      </text>

      <rect
        x="236"
        y="20"
        width="70"
        height="48"
        rx="8"
        fill="var(--ds-colors-canvas)"
        stroke="var(--ds-colors-link)"
        strokeOpacity="0.55"
      />
      <path
        d="M249 36l3 3 6-6.5"
        stroke="var(--ds-colors-link)"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text
        x="244"
        y="56"
        fill="var(--ds-colors-ink)"
        fontSize="9.5"
        fontWeight="600"
        fontFamily="var(--ds-fontFamilies-sans)"
      >
        {dmCopy(zh, "work.empty.svgProof")}
      </text>
    </svg>
  );
}

export function WorkEmptyOnboarding({
  zh,
  isAdmin,
  isFiltered,
  onResetFilter,
}: {
  zh: boolean;
  isAdmin: boolean;
  isFiltered: boolean;
  onResetFilter: () => void;
}) {
  if (isFiltered) {
    return (
      <div
        data-testid="work-empty-filtered"
        className="flex flex-col items-center gap-3 rounded-ds-lg border border-hairline bg-canvas-soft p-8 text-center"
      >
        <span className="flex size-10 items-center justify-center rounded-ds-md border border-hairline bg-canvas">
          <FilterX className="size-5 text-body" aria-hidden="true" />
        </span>
        <Heading level={3}>{dmCopy(zh, "work.empty.filteredTitle")}</Heading>
        <Text as="p" tone="body" className="max-w-[460px]">
          {dmCopy(zh, "work.empty.filteredDesc")}
        </Text>
        <Button variant="secondary" size="sm" onClick={onResetFilter}>
          {dmCopy(zh, "work.empty.resetFilter")}
        </Button>
      </div>
    );
  }

  return (
    <div
      data-testid="work-empty-onboarding"
      className="flex flex-col items-center gap-4 rounded-ds-lg border border-hairline bg-canvas-soft p-6 text-center min-[600px]:p-8"
    >
      <DualTrackEmptySvg zh={zh} />
      <div className="grid max-w-[520px] gap-1.5">
        <Heading level={2}>{dmCopy(zh, "work.empty.title")}</Heading>
        <Text as="p" tone="body">
          {dmCopy(zh, "work.empty.desc")}
        </Text>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <StatusBadge status="working" />
        <StatusBadge status="input_required" />
        <StatusBadge domain="validation" status="passed" />
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        <Button variant="primary" size="sm" asChild>
          <Link href="/workspace">
            {dmCopy(zh, "work.empty.ctaAssistant")}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </Button>
        <Button variant="secondary" size="sm" asChild>
          <Link href="/workspace/chats/new">
            <MessageSquarePlus className="size-4" aria-hidden="true" />
            {dmCopy(zh, "work.empty.ctaTopic")}
          </Link>
        </Button>
        {isAdmin && (
          <Button variant="secondary" size="sm" asChild>
            <Link href="/admin/authorizations" prefetch={false}>
              <ShieldCheck className="size-4" aria-hidden="true" />
              {dmCopy(zh, "work.empty.ctaGrants")}
            </Link>
          </Button>
        )}
      </div>
    </div>
  );
}

function MemoryLedgerEmptySvg() {
  return (
    <svg
      viewBox="0 0 240 72"
      fill="none"
      aria-hidden="true"
      className="mx-auto block h-auto w-full max-w-[240px]"
    >
      <rect
        x="1"
        y="1"
        width="238"
        height="70"
        rx="12"
        fill="var(--ds-colors-canvas)"
        stroke="var(--ds-colors-hairline)"
      />
      <rect
        x="16"
        y="16"
        width="40"
        height="40"
        rx="9"
        fill="var(--ds-colors-canvas-soft-2)"
        stroke="var(--ds-colors-hairline)"
      />
      <path
        d="M31 36l3.5 3.5 7-7"
        stroke="var(--ds-colors-link)"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="68"
        y="22"
        width="92"
        height="6"
        rx="3"
        fill="var(--ds-colors-ink)"
        fillOpacity="0.8"
      />
      <rect
        x="68"
        y="35"
        width="126"
        height="5"
        rx="2.5"
        fill="var(--ds-colors-hairline-strong)"
      />
      <rect
        x="68"
        y="46"
        width="64"
        height="4"
        rx="2"
        fill="var(--ds-colors-link)"
        fillOpacity="0.45"
      />
      <rect
        x="176"
        y="18"
        width="46"
        height="14"
        rx="7"
        fill="var(--ds-colors-canvas-soft-2)"
        stroke="var(--ds-colors-hairline)"
      />
      <text
        x="190"
        y="28"
        fill="var(--ds-colors-mute)"
        fontSize="8.5"
        fontFamily="var(--ds-fontFamilies-mono)"
      >
        v1 · FTS5
      </text>
    </svg>
  );
}

export function MemoryEmptyOnboarding({
  zh,
  hasQuery,
  onClearQuery,
  onSelectTemplate,
}: {
  zh: boolean;
  hasQuery: boolean;
  onClearQuery: () => void;
  onSelectTemplate: (text: string) => void;
}) {
  if (hasQuery) {
    return (
      <div
        data-testid="memory-empty-search"
        className="flex flex-col items-center gap-3 rounded-ds-lg border border-hairline bg-canvas-soft p-8 text-center"
      >
        <span className="flex size-10 items-center justify-center rounded-ds-md border border-hairline bg-canvas">
          <FilterX className="size-5 text-body" aria-hidden="true" />
        </span>
        <Heading level={3}>{dmCopy(zh, "memory.empty.searchTitle")}</Heading>
        <Text as="p" tone="body" className="max-w-[440px]">
          {dmCopy(zh, "memory.empty.searchDesc")}
        </Text>
        <Button variant="secondary" size="sm" onClick={onClearQuery}>
          {dmCopy(zh, "memory.empty.clearSearch")}
        </Button>
      </div>
    );
  }

  const templates = [
    {
      id: "concise",
      label: dmCopy(zh, "memory.empty.tpl1.label"),
      text: dmCopy(zh, "memory.empty.tpl1.text"),
    },
    {
      id: "rigor",
      label: dmCopy(zh, "memory.empty.tpl2.label"),
      text: dmCopy(zh, "memory.empty.tpl2.text"),
    },
    {
      id: "summary",
      label: dmCopy(zh, "memory.empty.tpl3.label"),
      text: dmCopy(zh, "memory.empty.tpl3.text"),
    },
  ];

  return (
    <div
      data-testid="memory-empty-onboarding"
      className="flex flex-col items-center gap-4 rounded-ds-lg border border-hairline bg-canvas-soft p-6 text-center"
    >
      <MemoryLedgerEmptySvg />
      <div className="grid max-w-[520px] gap-1.5">
        <Heading level={3}>{dmCopy(zh, "memory.empty.title")}</Heading>
        <Text as="p" tone="body">
          {dmCopy(zh, "memory.empty.desc")}
        </Text>
      </div>
      <div className="grid gap-2 pt-1">
        <Text size="caption" tone="muted">
          {dmCopy(zh, "memory.empty.tplLabel")}
        </Text>
        <div className="flex flex-wrap items-center justify-center gap-2">
          {templates.map((tpl) => (
            <Button
              key={tpl.id}
              type="button"
              variant="secondary"
              size="sm"
              data-testid={`memory-template-${tpl.id}`}
              onClick={() => onSelectTemplate(tpl.text)}
            >
              {tpl.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ChatsEmptyOnboarding({
  zh,
  archived,
  isSearching,
  onClearSearch,
}: {
  zh: boolean;
  archived: boolean;
  isSearching: boolean;
  onClearSearch: () => void;
}) {
  if (isSearching) {
    return (
      <div
        role="status"
        data-testid="chats-empty-search"
        className="flex flex-col items-center gap-3 rounded-ds-lg border border-hairline bg-canvas-soft p-8 text-center"
      >
        <span className="flex size-10 items-center justify-center rounded-ds-md border border-hairline bg-canvas">
          <FilterX className="size-5 text-body" aria-hidden="true" />
        </span>
        <Heading level={3}>{dmCopy(zh, "chats.empty.searchTitle")}</Heading>
        <Button variant="secondary" size="sm" onClick={onClearSearch}>
          {dmCopy(zh, "memory.empty.clearSearch")}
        </Button>
      </div>
    );
  }

  if (archived) {
    return (
      <div
        role="status"
        data-testid="chats-empty-archived"
        className="flex flex-col items-center gap-3 rounded-ds-lg border border-hairline bg-canvas-soft p-8 text-center"
      >
        <span className="flex size-10 items-center justify-center rounded-ds-md border border-hairline bg-canvas">
          <MessagesSquare className="size-5 text-body" aria-hidden="true" />
        </span>
        <Heading level={3}>{dmCopy(zh, "chats.empty.archivedTitle")}</Heading>
        <Text as="p" tone="body" className="max-w-[440px]">
          {dmCopy(zh, "chats.empty.archivedDesc")}
        </Text>
      </div>
    );
  }

  return (
    <div
      role="status"
      data-testid="chats-empty-onboarding"
      className="flex flex-col items-center gap-4 rounded-ds-lg border border-hairline bg-canvas-soft p-8 text-center"
    >
      <span className="flex size-11 items-center justify-center rounded-ds-lg border border-hairline bg-canvas">
        <MessagesSquare className="size-5 text-ink" aria-hidden="true" />
      </span>
      <div className="grid max-w-[480px] gap-1.5">
        <Heading level={2}>{dmCopy(zh, "chats.empty.title")}</Heading>
        <Text as="p" tone="body">
          {dmCopy(zh, "chats.empty.desc")}
        </Text>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        <Button variant="primary" size="sm" asChild>
          <Link href="/workspace/chats/new">
            <MessageSquarePlus className="size-4" aria-hidden="true" />
            {dmCopy(zh, "chats.empty.ctaNew")}
          </Link>
        </Button>
        <Button variant="secondary" size="sm" asChild>
          <Link href="/workspace">
            {dmCopy(zh, "chats.empty.ctaAssistant")}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      </div>
    </div>
  );
}

export function SidebarEmptyChatsHint({ zh }: { zh: boolean }) {
  return (
    <div
      data-testid="sidebar-empty-chats"
      className="grid gap-1 px-4 py-2"
    >
      <Text size="caption" tone="muted" className="font-medium">
        {dmCopy(zh, "sidebar.emptyChats.title")}
      </Text>
      <Text size="caption" tone="muted">
        {dmCopy(zh, "sidebar.emptyChats.hint")}
      </Text>
    </div>
  );
}

export function WelcomeModelNotice({
  zh,
  onOpenModels,
}: {
  zh: boolean;
  onOpenModels: () => void;
}) {
  return (
    <div className="pt-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        data-testid="welcome-model-notice"
        onClick={onOpenModels}
      >
        <Bot className="size-4 text-link-deep" aria-hidden="true" />
        <span>{dmCopy(zh, "welcome.modelNotice")}</span>
        <ArrowRight className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}

export function ChatThreadRowCard({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 border-b border-hairline bg-canvas px-1">
      {children}
    </div>
  );
}
