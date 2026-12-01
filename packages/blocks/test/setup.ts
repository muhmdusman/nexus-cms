import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

(globalThis as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] = true;
// axe probes canvas for icon ligatures; jsdom has no canvas implementation.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;

afterEach(() => cleanup());
