import axe from "axe-core";
import { expect } from "vitest";

/** Runs axe on a node (WCAG 2.x A/AA rules); color-contrast is off because jsdom cannot compute styles. */
export async function expectNoAxeViolations(node: Element | Document = document.body): Promise<void> {
  const results = await axe.run(node, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    rules: { "color-contrast": { enabled: false } },
  });
  const summary = results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.html).join(", ")})`);
  expect(summary).toEqual([]);
}
