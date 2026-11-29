import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  Skeleton,
  SkeletonArticle,
  SkeletonAvatar,
  SkeletonCard,
  SkeletonDashboard,
  SkeletonEditor,
  SkeletonForm,
  SkeletonImage,
  SkeletonNavigation,
  SkeletonTable,
  SkeletonText,
  cardClasses,
  tableClasses,
} from "../src/index.ts";
import { expectNoAxeViolations } from "./axe.ts";

const cases = {
  SkeletonText: <SkeletonText lines={4} />,
  SkeletonAvatar: <SkeletonAvatar size="lg" />,
  SkeletonCard: <SkeletonCard />,
  SkeletonTable: <SkeletonTable rows={3} columns={2} />,
  SkeletonDashboard: <SkeletonDashboard />,
  SkeletonEditor: <SkeletonEditor />,
  SkeletonArticle: <SkeletonArticle />,
  SkeletonImage: <SkeletonImage aspect="4/3" />,
  SkeletonForm: <SkeletonForm fields={3} />,
  SkeletonNavigation: <SkeletonNavigation />,
};

describe("skeletons", () => {
  for (const [name, el] of Object.entries(cases)) {
    it(`${name}: aria-busy container with an sr-only label and no a11y violations`, async () => {
      const { container } = render(el);
      const root = container.firstElementChild as HTMLElement;
      expect(root.getAttribute("aria-busy")).toBe("true");
      expect(root.querySelector(".sr-only")?.textContent).toBe("Loading…");
      expect(root.querySelectorAll(".nx-skeleton").length).toBeGreaterThan(0);
      await expectNoAxeViolations(container);
    });
  }

  it("Skeleton base is decorative", () => {
    const { container } = render(<Skeleton className="h-4" />);
    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
    expect(container.firstElementChild?.className).toContain("nx-skeleton");
  });

  it("supports a custom label", () => {
    render(<SkeletonText label="Loading posts" />);
    expect(screen.getByText("Loading posts")).toBeTruthy();
  });

  it("SkeletonText renders the requested number of lines", () => {
    const { container } = render(<SkeletonText lines={5} />);
    expect(container.querySelectorAll(".nx-skeleton")).toHaveLength(5);
  });

  it("SkeletonCard shares Card padding and radius classes", () => {
    const { container } = render(<SkeletonCard />);
    const card = container.querySelector('[aria-hidden="true"]') as HTMLElement;
    expect(card.className).toBe(cardClasses.root);
    expect(card.children[0]?.className).toBe(cardClasses.header);
    expect(card.children[1]?.className).toBe(cardClasses.content);
  });

  it("SkeletonTable uses the TableRow height and the requested rows/columns", () => {
    const { container } = render(<SkeletonTable rows={4} columns={3} />);
    const bodyRows = container.querySelectorAll("tbody tr");
    expect(bodyRows).toHaveLength(4);
    expect(bodyRows[0]?.querySelectorAll("td")).toHaveLength(3);
    expect(tableClasses.row).toContain("h-12");
    expect(bodyRows[0]?.className).toContain("h-12");
    expect(bodyRows[0]?.querySelector("td")?.className).toBe(tableClasses.cell);
  });

  it("styles.css disables the shimmer under prefers-reduced-motion", () => {
    const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toMatch(/@keyframes nx-shimmer/);
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/\.nx-skeleton::after\s*\{[^}]*animation:\s*none/);
  });
});
