"use client";

import { ArrowDown, ArrowRight, Menu, Moon, Play, Sun } from "lucide-react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { useEffect, useRef, useState } from "react";

import { BrandMarkImage } from "@/components/deermate/brand";
import { dmCopy, type CopyKey } from "@/components/deermate/i18n/copy";
import {
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Heading,
  IconButton,
  MotionTabs,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Text,
} from "@/components/deermate/ui";
import { getLocaleFromCookie, setLocaleInCookie } from "@/core/i18n/cookies";
import { normalizeLocale, type Locale } from "@/core/i18n/locale";

import { AmbientParticleField } from "./landing-canvas";
import {
  ArchitectureInteractive,
  CapabilityIconDiagram,
  WorkflowStageIllustration,
  type WorkflowTabId,
} from "./landing-diagrams";

const VIDEO_CHAPTERS: { time: number; labelKey: CopyKey }[] = [
  { time: 0, labelKey: "landing.video.ch0" },
  { time: 4.5, labelKey: "landing.video.ch1" },
  { time: 9.5, labelKey: "landing.video.ch2" },
  { time: 15.0, labelKey: "landing.video.ch3" },
  { time: 20.5, labelKey: "landing.video.ch4" },
  { time: 25.5, labelKey: "landing.video.ch5" },
];

const WORKFLOW_DESC: Record<WorkflowTabId, CopyKey> = {
  dual: "landing.stage.desc1",
  bound: "landing.stage.desc2",
  memory: "landing.stage.desc3",
};

export function LandingPage({
  initialLocale = "zh-CN",
  initialAuthenticated = false,
}: {
  initialLocale?: Locale;
  initialAuthenticated?: boolean;
}) {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const [mounted, setMounted] = useState(false);
  const [workflowTab, setWorkflowTab] = useState<WorkflowTabId>("dual");
  const [videoModalOpen, setVideoModalOpen] = useState(false);
  const [activeChapter, setActiveChapter] = useState(0);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [ctaFocusSide, setCtaFocusSide] = useState<"left" | "right">("left");

  const stageVideoRef = useRef<HTMLVideoElement>(null);
  const modalVideoRef = useRef<HTMLVideoElement>(null);
  const { resolvedTheme, setTheme } = useTheme();

  const zh = locale === "zh-CN";
  const dark = mounted && resolvedTheme === "dark";
  const ctaHref = initialAuthenticated ? "/workspace" : "/login";
  const ctaLabel = dmCopy(
    zh,
    initialAuthenticated ? "landing.nav.workspace" : "landing.nav.enter",
  );

  useEffect(() => {
    setMounted(true);
    const cookieLocale = getLocaleFromCookie();
    if (cookieLocale) {
      const normalized = normalizeLocale(cookieLocale);
      setLocale(normalized);
      document.documentElement.lang = normalized;
    } else {
      document.documentElement.lang = initialLocale;
    }
  }, [initialLocale]);

  useEffect(() => {
    const vid = stageVideoRef.current;
    if (!vid) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncPlayback = () => {
      if (motion.matches || videoModalOpen) {
        vid.pause();
      } else {
        void vid.play().catch(() => {
          /* Poster remains visible when autoplay is deferred. */
        });
      }
    };
    syncPlayback();
    motion.addEventListener("change", syncPlayback);
    return () => motion.removeEventListener("change", syncPlayback);
  }, [videoModalOpen]);

  useEffect(() => {
    const vid = modalVideoRef.current;
    if (!vid) return;
    if (!videoModalOpen) {
      vid.pause();
      return;
    }
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!motion.matches) {
      void vid.play().catch(() => {
        /* Native controls allow explicit start. */
      });
    }
  }, [videoModalOpen]);

  function toggleLocale() {
    const next: Locale = locale === "zh-CN" ? "en-US" : "zh-CN";
    setLocale(next);
    setLocaleInCookie(next);
    document.documentElement.lang = next;
  }

  function handleSeekChapter(time: number, idx: number) {
    setActiveChapter(idx);
    const vid = modalVideoRef.current;
    if (!vid) return;
    vid.currentTime = time;
    void vid.play().catch(() => {
      /* Ignored when user/reduced-motion defers playback. */
    });
  }

  function handleModalTimeUpdate() {
    const vid = modalVideoRef.current;
    if (!vid) return;
    const now = vid.currentTime || 0;
    let idx = 0;
    VIDEO_CHAPTERS.forEach((chapter, index) => {
      if (now + 0.35 >= chapter.time) idx = index;
    });
    if (idx !== activeChapter) setActiveChapter(idx);
  }

  return (
    <div data-testid="landing" className="dm-landing" lang={locale}>
      <header className="dm-landing-header flex items-center">
        <div className="dm-landing-container flex items-center justify-between gap-4">
          <Link
            href="#top"
            className="flex shrink-0 items-center gap-2 text-body-md-strong font-semibold text-ink no-underline"
          >
            <BrandMarkImage size={28} />
            <span>DeerMate</span>
          </Link>

          <nav
            className="hidden min-[900px]:flex items-center gap-6"
            aria-label="Primary"
          >
            <a href="#showcase" className="text-body-sm text-body hover:text-ink no-underline">
              {dmCopy(zh, "landing.nav.showcase")}
            </a>
            <a href="#workflow" className="text-body-sm text-body hover:text-ink no-underline">
              {dmCopy(zh, "landing.nav.workflow")}
            </a>
            <a href="#capabilities" className="text-body-sm text-body hover:text-ink no-underline">
              {dmCopy(zh, "landing.nav.caps")}
            </a>
            <a href="#architecture" className="text-body-sm text-body hover:text-ink no-underline">
              {dmCopy(zh, "landing.nav.arch")}
            </a>
            <Link href="/docs" className="text-body-sm text-body hover:text-ink no-underline">
              {dmCopy(zh, "landing.nav.docs")}
            </Link>
          </nav>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="dm-landing-chip"
              data-testid="landing-lang-toggle"
              onClick={toggleLocale}
            >
              {dmCopy(zh, "landing.nav.lang")}
            </Button>

            <IconButton
              label={dmCopy(zh, "common.theme")}
              icon={dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              data-testid="landing-theme-toggle"
              onClick={() => setTheme(dark ? "light" : "dark")}
            />

            {!initialAuthenticated && (
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="hidden sm:inline-flex"
              >
                <Link href="/login" data-testid="landing-signin-link">
                  {dmCopy(zh, "landing.nav.signin")}
                </Link>
              </Button>
            )}

            <Button
              asChild
              variant="primary"
              size="sm"
              className="hidden sm:inline-flex"
            >
              <Link href={ctaHref} data-testid="landing-header-cta">
                {ctaLabel}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>

            <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
              <SheetTrigger asChild>
                <IconButton
                  label={dmCopy(zh, "landing.nav.menu")}
                  icon={<Menu className="size-4" />}
                  className="min-[900px]:hidden"
                  data-testid="landing-mobile-menu"
                />
              </SheetTrigger>
              <SheetContent side="right">
                <SheetHeader>
                  <SheetTitle>DeerMate</SheetTitle>
                  <SheetDescription>
                    {dmCopy(zh, "landing.hero.sub")}
                  </SheetDescription>
                </SheetHeader>
                <nav className="mt-6 grid gap-3" aria-label="Mobile">
                  <a
                    href="#showcase"
                    onClick={() => setMobileNavOpen(false)}
                    className="py-2 text-body-md font-medium text-ink no-underline border-b border-hairline"
                  >
                    {dmCopy(zh, "landing.nav.showcase")}
                  </a>
                  <a
                    href="#workflow"
                    onClick={() => setMobileNavOpen(false)}
                    className="py-2 text-body-md font-medium text-ink no-underline border-b border-hairline"
                  >
                    {dmCopy(zh, "landing.nav.workflow")}
                  </a>
                  <a
                    href="#capabilities"
                    onClick={() => setMobileNavOpen(false)}
                    className="py-2 text-body-md font-medium text-ink no-underline border-b border-hairline"
                  >
                    {dmCopy(zh, "landing.nav.caps")}
                  </a>
                  <a
                    href="#architecture"
                    onClick={() => setMobileNavOpen(false)}
                    className="py-2 text-body-md font-medium text-ink no-underline border-b border-hairline"
                  >
                    {dmCopy(zh, "landing.nav.arch")}
                  </a>
                  <Link
                    href="/docs"
                    onClick={() => setMobileNavOpen(false)}
                    className="py-2 text-body-md font-medium text-ink no-underline border-b border-hairline"
                  >
                    {dmCopy(zh, "landing.nav.docs")}
                  </Link>
                  <Button asChild variant="primary" size="md" className="mt-2">
                    <Link href={ctaHref} onClick={() => setMobileNavOpen(false)}>
                      {ctaLabel}
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </nav>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>

      <main id="top">
        <section
          data-testid="landing-hero"
          className="dm-landing-hero"
        >
          <AmbientParticleField variant="hero" />
          <div className="relative z-10 mx-auto flex max-w-[780px] flex-col items-center text-center">
            <div className="mb-6 flex items-center justify-center">
              <BrandMarkImage size={64} />
            </div>

            <h1 data-testid="landing-hero-h1" className="dm-landing-hero-h1">
              <span>{dmCopy(zh, "landing.hero.title1")}</span>
              <br />
              <span className="dm-landing-hero-sub">
                {dmCopy(zh, "landing.hero.title2")}
              </span>
            </h1>

            <Text
              as="p"
              size="md"
              tone="body"
              className="mt-5 max-w-[600px]"
            >
              {dmCopy(zh, "landing.hero.sub")}
            </Text>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Button
                asChild
                variant="primary"
                size="lg"
                className="dm-landing-pill-btn"
              >
                <Link href={ctaHref} data-testid="landing-hero-cta">
                  {ctaLabel}
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
              <Button
                asChild
                variant="secondary"
                size="lg"
                className="dm-landing-pill-btn"
              >
                <a href="#showcase">
                  {dmCopy(zh, "landing.hero.watch")}
                  <ArrowDown className="size-4" aria-hidden="true" />
                </a>
              </Button>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
              <Text size="caption" tone="muted" mono>
                {dmCopy(zh, "landing.hero.meta1")}
              </Text>
              <Text size="caption" tone="muted">·</Text>
              <Text size="caption" tone="muted" mono>
                {dmCopy(zh, "landing.hero.meta2")}
              </Text>
              <Text size="caption" tone="muted">·</Text>
              <Text size="caption" tone="muted" mono>
                {dmCopy(zh, "landing.hero.meta3")}
              </Text>
              <Text size="caption" tone="muted">·</Text>
              <Text size="caption" tone="muted" mono>
                {dmCopy(zh, "landing.hero.meta4")}
              </Text>
            </div>
          </div>
        </section>

        <section
          id="showcase"
          data-testid="landing-showcase"
          className="dm-landing-container pb-16 pt-2"
        >
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <Text size="caption" tone="muted" mono>
              {dmCopy(zh, "landing.hero.scroll")}
            </Text>
            <Text size="caption" tone="muted">
              {dmCopy(zh, "landing.video.note")}
            </Text>
          </div>

          <Dialog open={videoModalOpen} onOpenChange={setVideoModalOpen}>
            <div className="dm-landing-stage">
              <video
                ref={stageVideoRef}
                className="dm-landing-video"
                src="/deermate/media/deermate-showcase.mp4"
                poster="/deermate/media/deermate-showcase-poster.webp"
                muted
                loop
                playsInline
                preload="metadata"
              />
              <div className="dm-landing-play-overlay">
                <DialogTrigger asChild>
                  <Button
                    type="button"
                    variant={dark ? "primary" : "secondary"}
                    size="lg"
                    className="dm-landing-play-pill"
                    data-testid="showcase-play-btn"
                  >
                    <Play className="size-4" aria-hidden="true" />
                    <span>{dmCopy(zh, "landing.video.play")}</span>
                  </Button>
                </DialogTrigger>
              </div>
            </div>

            <DialogContent
              data-testid="video-modal"
              className="max-w-[920px] sm:max-w-[920px]"
            >
              <DialogHeader>
                <DialogTitle>{dmCopy(zh, "landing.video.title")}</DialogTitle>
                <DialogDescription>
                  {dmCopy(zh, "landing.video.note")} · {dmCopy(zh, "landing.video.meta")}
                </DialogDescription>
              </DialogHeader>
              <video
                ref={modalVideoRef}
                className="dm-landing-modal-video"
                src="/deermate/media/deermate-showcase.mp4"
                poster="/deermate/media/deermate-showcase-poster.webp"
                controls
                playsInline
                preload="metadata"
                onTimeUpdate={handleModalTimeUpdate}
              />
              <div className="flex flex-wrap gap-2">
                {VIDEO_CHAPTERS.map((chapter, idx) => (
                  <Button
                    key={chapter.labelKey}
                    type="button"
                    size="sm"
                    variant={activeChapter === idx ? "primary" : "secondary"}
                    className="dm-landing-chip"
                    data-testid={`video-chapter-${idx}`}
                    onClick={() => handleSeekChapter(chapter.time, idx)}
                  >
                    {dmCopy(zh, chapter.labelKey)}
                  </Button>
                ))}
              </div>
            </DialogContent>
          </Dialog>
        </section>

        <section
          id="workflow"
          data-testid="landing-workflow"
          className="dm-landing-band-soft py-16"
        >
          <div className="dm-landing-container">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="grid gap-2">
                <Text size="caption" tone="muted" mono>
                  {dmCopy(zh, "landing.stage.eyebrow")}
                </Text>
                <Heading level={2}>{dmCopy(zh, "landing.stage.title")}</Heading>
              </div>
              <MotionTabs
                label={dmCopy(zh, "landing.stage.title")}
                panelId="dm-landing-workflow-panel"
                idPrefix="dm-workflow-tab"
                value={workflowTab}
                onChange={(next) => setWorkflowTab(next as WorkflowTabId)}
                items={[
                  { id: "dual", label: dmCopy(zh, "landing.stage.tab1") },
                  { id: "bound", label: dmCopy(zh, "landing.stage.tab2") },
                  { id: "memory", label: dmCopy(zh, "landing.stage.tab3") },
                ]}
              />
            </div>

            <Card
              id="dm-landing-workflow-panel"
              role="tabpanel"
              aria-labelledby={`dm-workflow-tab-${workflowTab}`}
              className="mt-6"
            >
              <WorkflowStageIllustration tab={workflowTab} zh={zh} />
              <div className="mt-4 border-t border-hairline pt-4">
                <Text as="p" size="sm" tone="body" data-testid="workflow-tab-desc">
                  {dmCopy(zh, WORKFLOW_DESC[workflowTab])}
                </Text>
              </div>
            </Card>
          </div>
        </section>

        <section
          id="capabilities"
          data-testid="landing-capabilities"
          className="py-16"
        >
          <div className="dm-landing-container">
            <div className="grid gap-2">
              <Text size="caption" tone="muted" mono>
                {dmCopy(zh, "landing.cap.eyebrow")}
              </Text>
              <Heading level={2}>{dmCopy(zh, "landing.cap.title")}</Heading>
            </div>

            <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 rounded-ds-lg border border-hairline bg-canvas overflow-hidden">
              <div className="dm-landing-cap-col p-6 grid gap-4 content-start">
                <CapabilityIconDiagram kind="work" />
                <Heading level={3}>{dmCopy(zh, "landing.cap.c1Title")}</Heading>
                <Text as="p" size="sm" tone="body">
                  {dmCopy(zh, "landing.cap.c1Body")}
                </Text>
              </div>
              <div className="dm-landing-cap-col p-6 grid gap-4 content-start">
                <CapabilityIconDiagram kind="scope" />
                <Heading level={3}>{dmCopy(zh, "landing.cap.c2Title")}</Heading>
                <Text as="p" size="sm" tone="body">
                  {dmCopy(zh, "landing.cap.c2Body")}
                </Text>
              </div>
              <div className="dm-landing-cap-col p-6 grid gap-4 content-start">
                <CapabilityIconDiagram kind="memory" />
                <Heading level={3}>{dmCopy(zh, "landing.cap.c3Title")}</Heading>
                <Text as="p" size="sm" tone="body">
                  {dmCopy(zh, "landing.cap.c3Body")}
                </Text>
              </div>
            </div>
          </div>
        </section>

        <section
          id="architecture"
          data-testid="landing-architecture"
          className="dm-landing-band-soft py-16"
        >
          <div className="dm-landing-container">
            <div className="mb-6 grid gap-2">
              <Text size="caption" tone="muted" mono>
                {dmCopy(zh, "landing.arch.eyebrow")}
              </Text>
              <Heading level={2}>{dmCopy(zh, "landing.arch.title")}</Heading>
            </div>
            <ArchitectureInteractive zh={zh} />
          </div>
        </section>

        <section
          id="start"
          data-testid="landing-dual-cta"
          className="dm-landing-dual-band"
        >
          <AmbientParticleField variant="closing" focusTarget={ctaFocusSide} />
          <div className="relative z-10 mx-auto grid max-w-[1080px] grid-cols-1 md:grid-cols-2 gap-10">
            <div
              className="flex flex-col items-center justify-center text-center p-6"
              onMouseEnter={() => setCtaFocusSide("left")}
            >
              <Text size="caption" tone="muted" className="mb-3">
                {dmCopy(zh, "landing.cta.leftTag")}
              </Text>
              <h2 className="dm-landing-cta-title">
                <span>{dmCopy(zh, "landing.cta.leftTitle1")}</span>
                <br />
                <span>{dmCopy(zh, "landing.cta.leftTitle2")}</span>
              </h2>
              <div className="mt-7">
                <Button
                  asChild
                  variant="primary"
                  size="lg"
                  className="dm-landing-pill-btn"
                >
                  <Link href={ctaHref} data-testid="closing-start-btn">
                    {dmCopy(zh, "landing.cta.leftBtn")}
                  </Link>
                </Button>
              </div>
            </div>

            <div
              className="flex flex-col items-center justify-center text-center p-6"
              onMouseEnter={() => setCtaFocusSide("right")}
            >
              <Text size="caption" tone="muted" className="mb-3">
                {dmCopy(zh, "landing.cta.rightTag")}
              </Text>
              <h2 className="dm-landing-cta-title">
                <span>{dmCopy(zh, "landing.cta.rightTitle1")}</span>
                <br />
                <span>{dmCopy(zh, "landing.cta.rightTitle2")}</span>
              </h2>
              <div className="mt-7">
                <Button
                  asChild
                  variant="secondary"
                  size="lg"
                  className="dm-landing-soft-pill"
                >
                  <Link href="/docs/guide/overview" data-testid="closing-docs-btn">
                    {dmCopy(zh, "landing.cta.rightBtn")}
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-hairline bg-canvas py-8">
        <div className="dm-landing-container flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <BrandMarkImage size={24} />
            <Text size="sm" tone="muted">
              {dmCopy(zh, "landing.footer.brand")}
            </Text>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <Link href={ctaHref} className="text-body-sm text-body hover:text-ink no-underline">
              {dmCopy(zh, "landing.footer.login")}
            </Link>
            <a href="#showcase" className="text-body-sm text-body hover:text-ink no-underline">
              {dmCopy(zh, "landing.nav.showcase")}
            </a>
            <a href="#workflow" className="text-body-sm text-body hover:text-ink no-underline">
              {dmCopy(zh, "landing.nav.workflow")}
            </a>
            <a href="#architecture" className="text-body-sm text-body hover:text-ink no-underline">
              {dmCopy(zh, "landing.nav.arch")}
            </a>
            <Link href="/docs" className="text-body-sm text-body hover:text-ink no-underline">
              {dmCopy(zh, "landing.nav.docs")}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
