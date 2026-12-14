import { afterEach, expect, rs, test } from "@rstest/core";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { LandingPage } from "@/components/deermate/patterns/landing-page";

rs.mock("next/link", () => ({
  default: ({
    href,
    children,
    prefetch,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} data-prefetch={prefetch} {...rest}>
      {children}
    </a>
  ),
}));

rs.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", setTheme: rs.fn() }),
}));

if (typeof window !== "undefined") {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: rs.fn().mockImplementation((query: string) => ({
      matches: query.includes("reduced-motion"),
      media: query,
      onchange: null,
      addEventListener: rs.fn(),
      removeEventListener: rs.fn(),
      dispatchEvent: rs.fn(),
    })),
  });
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    writable: true,
    value: rs.fn().mockResolvedValue(undefined),
  });
  Object.defineProperty(HTMLMediaElement.prototype, "pause", {
    writable: true,
    value: rs.fn(),
  });
}

afterEach(cleanup);

test("renders hero, omits quickstart terminal box, and routes dual CTA", () => {
  render(<LandingPage initialLocale="zh-CN" initialAuthenticated={false} />);

  expect(screen.getByTestId("landing-hero-h1").textContent).toContain("你的私人 AI");
  expect(screen.getByTestId("landing-hero-cta").getAttribute("href")).toBe("/login");
  expect(document.getElementById("quickstart")).toBeNull();
  expect(screen.getByTestId("closing-start-btn").getAttribute("href")).toBe("/login");
  expect(screen.getByTestId("closing-docs-btn").getAttribute("href")).toBe(
    "/docs/guide/overview",
  );
  for (const link of document.querySelectorAll('a[href^="/docs"]')) {
    expect(link.getAttribute("data-prefetch")).toBe("false");
  }
  expect(screen.getByTestId("landing-hero-cta").dataset.prefetch).toBeUndefined();
});

test("workflow MotionTabs switches diagrams and architecture node updates spec", () => {
  render(<LandingPage initialLocale="en-US" initialAuthenticated />);

  expect(screen.getByTestId("landing-hero-cta").getAttribute("href")).toBe("/workspace");
  expect(screen.getByTestId("closing-start-btn").getAttribute("href")).toBe("/workspace");

  fireEvent.click(screen.getByRole("tab", { name: "Recovery" }));
  expect(screen.getByTestId("workflow-tab-desc").textContent).toContain("operation_id");

  fireEvent.click(screen.getByTestId("arch-node-btn-worker"));
  expect(screen.getByTestId("arch-node-spec").textContent).toContain("Python Worker");
  expect(screen.getByTestId("arch-node-tag").textContent).toBe("Worker & Adapters");
});

test("video modal loads showcase MP4 only on click and restores focus on Escape", async () => {
  render(<LandingPage initialLocale="zh-CN" />);

  expect(document.querySelectorAll("video").length).toBe(0);
  expect(screen.getByTestId("showcase-poster").getAttribute("src")).toBe(
    "/deermate/media/deermate-showcase-poster.webp",
  );

  const playTrigger = screen.getByTestId("showcase-play-btn");
  playTrigger.focus();
  fireEvent.click(playTrigger);

  await screen.findByRole("dialog");
  const modal = screen.getByTestId("video-modal");
  expect(modal).toBeTruthy();
  const modalVideo = modal.querySelector("video");
  expect(modalVideo).toBeTruthy();
  expect(modalVideo?.getAttribute("src")).toBe(
    "/deermate/media/deermate-showcase.mp4",
  );

  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.querySelectorAll("video").length).toBe(0);
    expect(document.activeElement).toBe(playTrigger);
  });
});
