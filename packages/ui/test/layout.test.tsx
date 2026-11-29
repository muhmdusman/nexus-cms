import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { FileText, Settings } from "lucide-react";
import { Footer, Navbar, Sidebar, ThemeProvider, ThemeToggle, themeInitScript, useTheme } from "../src/index.ts";
import { expectNoAxeViolations } from "./axe.ts";

describe("Navbar", () => {
  const links = [
    { label: "Dashboard", href: "/", active: true },
    { label: "Sites", href: "/sites" },
  ];

  it("renders links with aria-current and a mobile menu toggle", async () => {
    const user = userEvent.setup();
    const { container } = render(<Navbar brand={<a href="/">Nexus</a>} links={links} actions={<button type="button">Sign out</button>} />);
    const toggle = screen.getByRole("button", { name: "Open menu" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const panel = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(panel).not.toBeNull();
    expect(panel?.hidden).toBe(true);
    expect(screen.getAllByRole("link", { name: "Dashboard" })[0]?.getAttribute("aria-current")).toBe("page");
    await expectNoAxeViolations(container);

    await user.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.getAttribute("aria-label")).toBe("Close menu");
    expect(panel?.hidden).toBe(false);
    await expectNoAxeViolations(container);

    await user.keyboard("{Escape}");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(panel?.hidden).toBe(true);
  });
});

describe("Sidebar", () => {
  it("renders sections and marks the active item", async () => {
    const { container } = render(
      <Sidebar
        sections={[
          { title: "Content", items: [{ label: "Posts", href: "/posts", icon: <FileText />, active: true, badge: 3 }] },
          { items: [{ label: "Settings", href: "/settings", icon: <Settings /> }] },
        ]}
      />,
    );
    expect(screen.getByRole("navigation", { name: "Sidebar" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Content" })).toBeTruthy();
    const posts = screen.getByRole("link", { name: /Posts/ });
    expect(posts.getAttribute("aria-current")).toBe("page");
    expect(posts.textContent).toContain("3");
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("aria-current")).toBeNull();
    await expectNoAxeViolations(container);
  });
});

describe("Footer", () => {
  it("renders text, links and columns", async () => {
    const { container } = render(
      <Footer
        text="© 2025 Acme"
        links={[{ label: "Privacy", href: "/privacy" }]}
        columns={[{ title: "Product", links: [{ label: "Pricing", href: "/pricing" }] }]}
      />,
    );
    expect(screen.getByRole("contentinfo")).toBeTruthy();
    expect(screen.getByText("© 2025 Acme")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Footer" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Product" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Pricing" }).getAttribute("href")).toBe("/pricing");
    await expectNoAxeViolations(container);
  });
});

function ThemeReadout() {
  const { theme, resolvedTheme } = useTheme();
  return (
    <output>
      {theme}/{resolvedTheme}
    </output>
  );
}

describe("ThemeProvider / ThemeToggle", () => {
  it("toggles the dark class and persists the choice", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <ThemeProvider>
        <ThemeToggle />
        <ThemeReadout />
      </ThemeProvider>,
    );
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    const btn = screen.getByRole("button", { name: "Switch to dark theme" });
    await expectNoAxeViolations(container);
    await user.click(btn);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem("nx-theme")).toBe("dark");
    expect(screen.getByText("dark/dark")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Switch to light theme" }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("nx-theme")).toBe("light");
  });

  it("restores a stored theme on mount", async () => {
    localStorage.setItem("nx-theme", "dark");
    render(
      <ThemeProvider>
        <ThemeReadout />
      </ThemeProvider>,
    );
    await waitFor(() => expect(document.documentElement.classList.contains("dark")).toBe(true));
    expect(screen.getByText("dark/dark")).toBeTruthy();
  });

  it("useTheme throws outside the provider", () => {
    const errors: unknown[] = [];
    const orig = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    try {
      expect(() => render(<ThemeReadout />)).toThrow(/ThemeProvider/);
    } finally {
      console.error = orig;
    }
  });
});

describe("themeInitScript", () => {
  const run = () => new Function(themeInitScript)();

  it("applies a stored dark theme before paint", () => {
    localStorage.setItem("nx-theme", "dark");
    run();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.style.colorScheme).toBe("dark");
  });

  it("applies light when stored light or when system preference is unavailable", () => {
    document.documentElement.classList.add("dark");
    localStorage.setItem("nx-theme", "light");
    run();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    localStorage.removeItem("nx-theme");
    run();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("follows the system preference for 'system'", () => {
    const orig = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes("dark"), media: q })) as unknown as typeof window.matchMedia;
    try {
      localStorage.setItem("nx-theme", "system");
      run();
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    } finally {
      window.matchMedia = orig;
    }
  });

  it("is a self-contained expression without HTML-breaking characters", () => {
    expect(themeInitScript).not.toMatch(/<\/?script/i);
    expect(themeInitScript).toContain("nx-theme");
  });
});
