import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

// jsdom lacks a few browser APIs Radix relies on.
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
const g = globalThis as Record<string, unknown>;
g["ResizeObserver"] ??= ResizeObserverStub;
g["IS_REACT_ACT_ENVIRONMENT"] = true;
const proto = Element.prototype as unknown as Record<string, unknown>;
proto["hasPointerCapture"] ??= () => false;
proto["setPointerCapture"] ??= () => {};
proto["releasePointerCapture"] ??= () => {};
proto["scrollIntoView"] ??= () => {};

afterEach(() => {
  cleanup();
  document.documentElement.className = "";
  document.documentElement.removeAttribute("style");
  localStorage.clear();
});

// axe probes canvas for icon ligatures; jsdom has no canvas implementation.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
