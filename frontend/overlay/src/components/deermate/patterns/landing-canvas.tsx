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
    const focus = { x: focusSideRef.current, y: 0.5, tx: focusSideRef.current, ty: 0.5, mx: -9999, my: -9999 };

    function readTokens() {
      const cs = getComputedStyle(document.documentElement);
      const dark = document.documentElement.classList.contains("dark");
      return {
        dark,
        ink: cs.getPropertyValue("--ds-colors-ink").trim() || "currentColor",
        link: cs.getPropertyValue("--ds-colors-link").trim() || "currentColor",
        warn: cs.getPropertyValue("--ds-colors-warning").trim() || "currentColor",
      };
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

    resize();
    window.addEventListener("resize", resize);
    host?.addEventListener("pointermove", onPointerMove);
    host?.addEventListener("pointerleave", onPointerLeave);

    function drawFrame() {
      const { dark, ink, link, warn } = readTokens();
      context.clearRect(0, 0, width, height);
      if (variant === "closing") {
        if (focus.mx < -900) {
          focus.tx = focusSideRef.current;
        }
        focus.x += (focus.tx - focus.x) * 0.06;
        focus.y += (focus.ty - focus.y) * 0.06;
      }
      const fx = focus.x * width;
      const fy = focus.y * height;

      for (const dot of dots) {
        if (!motion.matches) {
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
          const d = Math.hypot(dx, dy);
          if (d > 1 && d < 110) {
            const push = (1 - d / 110) * 14;
            px += (dx / d) * push;
            py += (dy / d) * push;
          }
        }
        const fd = Math.hypot(px - fx, py - fy);
        const inHalo = variant === "closing" && fd > 55 && fd < 245;
        context.beginPath();
        context.arc(px, py, inHalo ? dot.r * 1.15 : dot.r, 0, Math.PI * 2);
        if (inHalo) {
          context.fillStyle = dot.warm ? warn : link;
          context.globalAlpha = dot.warm ? (dark ? 0.52 : 0.44) : (dark ? 0.68 : 0.58);
        } else {
          context.fillStyle = ink;
          context.globalAlpha =
            variant === "closing"
              ? dark
                ? 0.22
                : 0.16
              : dark
                ? 0.14
                : 0.1;
        }
        context.fill();
      }
      context.globalAlpha = 1;

      if (!motion.matches) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    }

    drawFrame();

    const onMotionChange = () => {
      window.cancelAnimationFrame(rafId);
      drawFrame();
    };
    const observer = new MutationObserver(() => {
      if (motion.matches) drawFrame();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    motion.addEventListener("change", onMotionChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      host?.removeEventListener("pointermove", onPointerMove);
      host?.removeEventListener("pointerleave", onPointerLeave);
      motion.removeEventListener("change", onMotionChange);
      observer.disconnect();
    };
  }, [variant]);

  return <canvas ref={canvasRef} className="dm-landing-canvas" aria-hidden="true" />;
}
