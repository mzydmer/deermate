"use client";

import { useEffect, useRef } from "react";

type Dot = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  warm: boolean;
};

type CanvasTokens = {
  dark: boolean;
  ink: string;
  link: string;
  warn: string;
};

function isElementInViewport(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return false;
  }
  const viewHeight =
    window.innerHeight || document.documentElement.clientHeight || 900;
  const viewWidth =
    window.innerWidth || document.documentElement.clientWidth || 1280;
  return (
    rect.bottom > 0 &&
    rect.top < viewHeight &&
    rect.right > 0 &&
    rect.left < viewWidth
  );
}

export function AmbientParticleField({
  variant,
  focusTarget,
}: {
  variant: "hero" | "closing";
  focusTarget?: "left" | "right";
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const focusSideRef = useRef(0.28);

  useEffect(() => {
    focusSideRef.current = focusTarget === "right" ? 0.72 : 0.28;
  }, [focusTarget]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext("2d");
    } catch {
      ctx = null;
    }
    if (!ctx) return;
    const canvasEl = canvas;
    const context = ctx;

    const host = canvasEl.parentElement;
    const observeTarget = host ?? canvasEl;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const dotCount = variant === "closing" ? 620 : 120;
    const dots: Dot[] = Array.from({ length: dotCount }, (_, idx) => ({
      x: Math.random(),
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.00016,
      vy: (Math.random() - 0.5) * 0.00016,
      r:
        variant === "closing"
          ? (idx % 6 === 0 ? 1.05 : 0.72) + Math.random() * 0.25
          : 1.0 + Math.random() * 0.45,
      warm: idx % 7 === 0,
    }));

    let width = 1120;
    let height = variant === "closing" ? 380 : 620;
    let rafId = 0;
    let active = true;
    let inViewport =
      typeof IntersectionObserver === "undefined"
        ? true
        : isElementInViewport(observeTarget);
    const focus = {
      x: focusSideRef.current,
      y: 0.5,
      tx: focusSideRef.current,
      ty: 0.5,
      mx: -9999,
      my: -9999,
    };

    function readTokens(): CanvasTokens {
      const cs = getComputedStyle(document.documentElement);
      const dark = document.documentElement.classList.contains("dark");
      return {
        dark,
        ink: cs.getPropertyValue("--ds-colors-ink").trim() || "currentColor",
        link: cs.getPropertyValue("--ds-colors-link").trim() || "currentColor",
        warn:
          cs.getPropertyValue("--ds-colors-warning").trim() || "currentColor",
      };
    }

    let tokens = readTokens();

    const shouldAnimate = () =>
      active && inViewport && !document.hidden && !motion.matches;

    const haloMinSq = 55 * 55;
    const haloMaxSq = 245 * 245;
    const pushMaxSq = 110 * 110;
    const linkPts: number[] = [];
    const warnPts: number[] = [];

    function drawBatch(pts: number[], fillStyle: string, alpha: number) {
      if (pts.length === 0) return;
      context.beginPath();
      for (let i = 0; i < pts.length; i += 3) {
        const px = pts[i]!;
        const py = pts[i + 1]!;
        const r = pts[i + 2]!;
        context.moveTo(px + r, py);
        context.arc(px, py, r, 0, Math.PI * 2);
      }
      context.fillStyle = fillStyle;
      context.globalAlpha = alpha;
      context.fill();
    }

    function drawFrame(advance: boolean) {
      const { dark, ink, link, warn } = tokens;
      context.clearRect(0, 0, width, height);
      if (variant === "closing") {
        if (focus.mx < -900) {
          focus.tx = focusSideRef.current;
        }
        if (advance) {
          focus.x += (focus.tx - focus.x) * 0.06;
          focus.y += (focus.ty - focus.y) * 0.06;
        }
      }
      const fx = focus.x * width;
      const fy = focus.y * height;

      linkPts.length = 0;
      warnPts.length = 0;

      context.beginPath();
      for (const dot of dots) {
        if (advance && !motion.matches) {
          dot.x += dot.vx;
          dot.y += dot.vy;
          if (dot.x < 0 || dot.x > 1) dot.vx *= -1;
          if (dot.y < 0 || dot.y > 1) dot.vy *= -1;
        }
        let px = dot.x * width;
        let py = dot.y * height;
        if (!motion.matches && focus.mx > -999) {
          const dx = px - focus.mx;
          const dy = py - focus.my;
          const dSq = dx * dx + dy * dy;
          if (dSq > 1 && dSq < pushMaxSq) {
            const d = Math.sqrt(dSq);
            const push = (1 - d / 110) * 14;
            px += (dx / d) * push;
            py += (dy / d) * push;
          }
        }
        if (variant === "closing") {
          const fdx = px - fx;
          const fdy = py - fy;
          const fdSq = fdx * fdx + fdy * fdy;
          if (fdSq > haloMinSq && fdSq < haloMaxSq) {
            const r = dot.r * 1.15;
            if (dot.warm) {
              warnPts.push(px, py, r);
            } else {
              linkPts.push(px, py, r);
            }
            continue;
          }
        }
        context.moveTo(px + dot.r, py);
        context.arc(px, py, dot.r, 0, Math.PI * 2);
      }

      context.fillStyle = ink;
      context.globalAlpha =
        variant === "closing" ? (dark ? 0.22 : 0.16) : dark ? 0.14 : 0.1;
      context.fill();

      drawBatch(linkPts, link, dark ? 0.68 : 0.58);
      drawBatch(warnPts, warn, dark ? 0.52 : 0.44);
      context.globalAlpha = 1;
    }

    function stopLoop() {
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      canvasEl.dataset.animating = "false";
    }

    function tick() {
      rafId = 0;
      if (!shouldAnimate()) {
        canvasEl.dataset.animating = "false";
        return;
      }
      drawFrame(true);
      rafId = window.requestAnimationFrame(tick);
    }

    function syncLoop() {
      if (shouldAnimate()) {
        canvasEl.dataset.animating = "true";
        if (rafId === 0) {
          rafId = window.requestAnimationFrame(tick);
        }
      } else {
        stopLoop();
      }
    }

    function resize() {
      const rect = host?.getBoundingClientRect();
      width = Math.max(320, rect && rect.width > 0 ? rect.width : 1120);
      height = Math.max(
        240,
        rect && rect.height > 0 ? rect.height : variant === "closing" ? 380 : 620,
      );
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvasEl.width = Math.round(width * dpr);
      canvasEl.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      tokens = readTokens();
      drawFrame(false);
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!host) return;
      const r = host.getBoundingClientRect();
      focus.tx = (event.clientX - r.left) / Math.max(1, r.width);
      focus.ty = (event.clientY - r.top) / Math.max(1, r.height);
      focus.mx = event.clientX - r.left;
      focus.my = event.clientY - r.top;
    };

    const onPointerLeave = () => {
      focus.tx = focusSideRef.current;
      focus.ty = 0.5;
      focus.mx = -9999;
      focus.my = -9999;
    };

    const onResize = () => {
      resize();
      syncLoop();
    };

    const onMotionChange = () => {
      syncLoop();
      if (motion.matches) {
        drawFrame(false);
      }
    };

    const themeObserver = new MutationObserver(() => {
      tokens = readTokens();
      if (rafId === 0) {
        drawFrame(false);
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          const latest = entries[entries.length - 1];
          inViewport = Boolean(latest?.isIntersecting);
          syncLoop();
        },
        { threshold: 0 },
      );
      intersectionObserver.observe(observeTarget);
    }

    resize();
    syncLoop();

    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", syncLoop);
    host?.addEventListener("pointermove", onPointerMove);
    host?.addEventListener("pointerleave", onPointerLeave);
    motion.addEventListener("change", onMotionChange);

    return () => {
      active = false;
      stopLoop();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", syncLoop);
      host?.removeEventListener("pointermove", onPointerMove);
      host?.removeEventListener("pointerleave", onPointerLeave);
      motion.removeEventListener("change", onMotionChange);
      themeObserver.disconnect();
      intersectionObserver?.disconnect();
    };
  }, [variant]);

  return (
    <canvas
      ref={canvasRef}
      data-variant={variant}
      data-animating="false"
      className="dm-landing-canvas"
      aria-hidden="true"
    />
  );
}
