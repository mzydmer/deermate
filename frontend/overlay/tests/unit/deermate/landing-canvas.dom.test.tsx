import { afterEach, expect, rs, test } from "@rstest/core";
import { act, cleanup, render } from "@testing-library/react";

import { AmbientParticleField } from "@/components/deermate/patterns/landing-canvas";

type ObserverCallback = (
  entries: IntersectionObserverEntry[],
  observer: IntersectionObserver,
) => void;

const observerCallbacks = new Set<ObserverCallback>();
let nextRafId = 1;
const scheduledCallbacks = new Map<number, FrameRequestCallback>();

function createCanvasContextMock(): CanvasRenderingContext2D {
  return {
    globalAlpha: 1,
    fillStyle: "",
    setTransform: rs.fn(),
    clearRect: rs.fn(),
    beginPath: rs.fn(),
    moveTo: rs.fn(),
    arc: rs.fn(),
    fill: rs.fn(),
  } as unknown as CanvasRenderingContext2D;
}

class MockIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null = null;
  readonly rootMargin = "0px";
  readonly thresholds = [0];
  private cb: ObserverCallback;

  constructor(cb: ObserverCallback) {
    this.cb = cb;
    observerCallbacks.add(cb);
  }

  observe = rs.fn();
  unobserve = rs.fn();
  disconnect = rs.fn(() => {
    observerCallbacks.delete(this.cb);
  });
  takeRecords = () => [];
}

function emitIntersection(isIntersecting: boolean) {
  for (const cb of observerCallbacks) {
    cb(
      [{ isIntersecting } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );
  }
}

function flushOneAnimationFrame() {
  const entries = Array.from(scheduledCallbacks.entries());
  scheduledCallbacks.clear();
  for (const [, cb] of entries) {
    cb(performance.now());
  }
}

afterEach(() => {
  cleanup();
  observerCallbacks.clear();
  scheduledCallbacks.clear();
  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: false,
  });
  rs.restoreAllMocks();
});

test("AmbientParticleField pauses off-screen/hidden and caches CSS tokens across frames", () => {
  const ctxMock = createCanvasContextMock();
  rs.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctxMock);
  rs.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: rs.fn(),
    removeEventListener: rs.fn(),
    addListener: rs.fn(),
    removeListener: rs.fn(),
    dispatchEvent: rs.fn(),
  }));
  rs.stubGlobal("IntersectionObserver", MockIntersectionObserver);
  rs.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    const id = nextRafId++;
    scheduledCallbacks.set(id, cb);
    return id;
  });
  const cancelSpy = rs
    .spyOn(window, "cancelAnimationFrame")
    .mockImplementation((id) => {
      scheduledCallbacks.delete(id);
    });
  const csSpy = rs.spyOn(window, "getComputedStyle");

  const { container } = render(<AmbientParticleField variant="closing" />);
  const canvas = container.querySelector("canvas")!;
  expect(canvas.dataset.variant).toBe("closing");

  // Off-screen initially (mocked DOM rect is 0x0): loop must stay paused.
  expect(canvas.dataset.animating).toBe("false");
  expect(scheduledCallbacks.size).toBe(0);
  const initialStyleReads = csSpy.mock.calls.length;

  // Enter viewport: loop starts.
  act(() => {
    emitIntersection(true);
  });
  expect(canvas.dataset.animating).toBe("true");
  expect(scheduledCallbacks.size).toBe(1);

  // Step 3 animation frames and confirm CSS tokens are NOT re-read per frame.
  act(() => {
    flushOneAnimationFrame();
    flushOneAnimationFrame();
    flushOneAnimationFrame();
  });
  expect(csSpy.mock.calls.length).toBe(initialStyleReads);

  // Leave viewport: loop pauses and cancels pending frame.
  act(() => {
    emitIntersection(false);
  });
  expect(canvas.dataset.animating).toBe("false");
  expect(scheduledCallbacks.size).toBe(0);
  expect(cancelSpy).toHaveBeenCalled();

  // Re-enter viewport, then background tab via document.hidden -> pauses & resumes.
  act(() => {
    emitIntersection(true);
  });
  expect(canvas.dataset.animating).toBe("true");
  expect(scheduledCallbacks.size).toBe(1);

  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: true,
  });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(canvas.dataset.animating).toBe("false");
  expect(scheduledCallbacks.size).toBe(0);

  Object.defineProperty(document, "hidden", {
    configurable: true,
    value: false,
  });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(canvas.dataset.animating).toBe("true");
  expect(scheduledCallbacks.size).toBe(1);
});
