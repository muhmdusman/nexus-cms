import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { Inbox } from "lucide-react";
import {
  Alert,
  Badge,
  Breadcrumbs,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  EmptyState,
  Field,
  Input,
  Label,
  PageHeader,
  Pagination,
  Select,
  Spinner,
  Switch,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  buttonVariants,
  cn,
  paginationRange,
} from "../src/index.ts";
import { expectNoAxeViolations } from "./axe.ts";

describe("cn", () => {
  it("joins truthy classes, arrays and objects", () => {
    expect(cn("a", false, null, undefined, "", "b", ["c", ["d"]], { e: true, f: false }, 0)).toBe("a b c d e");
  });
});

describe("Button", () => {
  it("renders variants and sizes and handles clicks", async () => {
    const onClick = vi.fn();
    const { container } = render(
      <div>
        <Button onClick={onClick}>Save</Button>
        <Button variant="danger" size="lg">
          Delete
        </Button>
        <Button variant="ghost" size="icon" aria-label="Settings">
          ⚙
        </Button>
      </div>,
    );
    const save = screen.getByRole("button", { name: "Save" });
    expect(save.getAttribute("type")).toBe("button");
    expect(save.className).toContain("bg-primary");
    expect(screen.getByRole("button", { name: "Delete" }).className).toContain("bg-danger");
    await userEvent.click(save);
    expect(onClick).toHaveBeenCalledTimes(1);
    await expectNoAxeViolations(container);
  });

  it("loading shows a spinner, sets aria-busy and disables", async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Publishing
      </Button>,
    );
    const btn = screen.getByRole("button", { name: "Publishing" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute("aria-busy")).toBe("true");
    expect(btn.querySelector("svg")).not.toBeNull();
    await userEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("asChild renders the child element with button styles", () => {
    render(
      <Button asChild variant="secondary">
        <a href="/new">New post</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "New post" });
    expect(link.getAttribute("href")).toBe("/new");
    expect(link.className).toContain("border-border");
  });

  it("buttonVariants returns a class string", () => {
    const cls = buttonVariants("link", "sm", "extra");
    expect(cls).toContain("text-primary");
    expect(cls).toContain("extra");
    expect(buttonVariants()).toContain("h-10");
    expect(buttonVariants("secondary", "icon")).toContain("size-10");
  });
});

describe("form controls", () => {
  it("Input, Textarea and Select render accessible native controls", async () => {
    const { container } = render(
      <form>
        <Label htmlFor="t">Title</Label>
        <Input id="t" defaultValue="Hi" />
        <Label htmlFor="b">Body</Label>
        <Textarea id="b" />
        <Label htmlFor="s">Status</Label>
        <Select
          id="s"
          placeholder="Choose…"
          options={[
            { value: "draft", label: "Draft" },
            { value: "published", label: "Published" },
          ]}
        />
      </form>,
    );
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Hi");
    expect(screen.getByLabelText("Body").tagName).toBe("TEXTAREA");
    const select = screen.getByLabelText("Status") as HTMLSelectElement;
    expect(select.options).toHaveLength(3);
    await userEvent.selectOptions(select, "published");
    expect(select.value).toBe("published");
    await expectNoAxeViolations(container);
  });

  it("Checkbox and Switch toggle", async () => {
    const onChecked = vi.fn();
    const { container } = render(
      <div>
        <Checkbox id="c" onCheckedChange={onChecked} />
        <Label htmlFor="c">Accept</Label>
        <Switch id="s" />
        <Label htmlFor="s">Notifications</Label>
      </div>,
    );
    const cb = screen.getByRole("checkbox", { name: "Accept" });
    expect(cb.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(cb);
    expect(cb.getAttribute("aria-checked")).toBe("true");
    expect(onChecked).toHaveBeenCalledWith(true);
    const sw = screen.getByRole("switch", { name: "Notifications" });
    await userEvent.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    await expectNoAxeViolations(container);
  });
});

describe("Field", () => {
  it("wires id, aria-describedby and aria-invalid on a cloned control", async () => {
    const { container } = render(
      <Field label="Slug" hint="Lowercase letters and dashes" error="Slug is taken" required>
        <Input name="slug" />
      </Field>,
    );
    const input = screen.getByLabelText(/Slug/);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.hasAttribute("required")).toBe(true);
    const ids = (input.getAttribute("aria-describedby") ?? "").split(" ");
    expect(ids).toHaveLength(2);
    expect(document.getElementById(ids[0]!)?.textContent).toBe("Lowercase letters and dashes");
    expect(document.getElementById(ids[1]!)?.textContent).toBe("Slug is taken");
    await expectNoAxeViolations(container);
  });

  it("supports htmlFor and a render prop, and omits aria-invalid without an error", () => {
    render(
      <Field label="Email" htmlFor="email" hint="We never share it">
        {(p) => <input type="email" {...p} />}
      </Field>,
    );
    const input = screen.getByLabelText("Email");
    expect(input.id).toBe("email");
    expect(input.getAttribute("aria-describedby")).toBe("email-hint");
    expect(input.hasAttribute("aria-invalid")).toBe(false);
  });
});

describe("Card, Badge, Alert, Spinner", () => {
  it("Card renders its parts", async () => {
    const { container } = render(
      <Card>
        <CardHeader>
          <CardTitle>Posts</CardTitle>
          <CardDescription>All posts</CardDescription>
        </CardHeader>
        <CardContent>12</CardContent>
        <CardFooter>
          <Button>Open</Button>
        </CardFooter>
      </Card>,
    );
    expect(screen.getByRole("heading", { level: 3, name: "Posts" })).toBeTruthy();
    expect(container.firstElementChild?.className).toContain("rounded-lg");
    await expectNoAxeViolations(container);
  });

  it("Badge applies tones", async () => {
    const { container } = render(
      <p>
        {(["neutral", "success", "warning", "danger", "info", "primary"] as const).map((t) => (
          <Badge key={t} tone={t}>
            {t}
          </Badge>
        ))}
      </p>,
    );
    expect(screen.getByText("success").className).toContain("text-success");
    expect(screen.getByText("primary").className).toContain("bg-primary");
    await expectNoAxeViolations(container);
  });

  it("Alert uses role=alert for danger and role=status otherwise", async () => {
    const { container } = render(
      <div>
        <Alert tone="danger" title="Failed">
          Could not save
        </Alert>
        <Alert tone="success" title="Saved" />
        <Alert>Heads up</Alert>
      </div>,
    );
    expect(screen.getByRole("alert").textContent).toContain("Could not save");
    expect(screen.getAllByRole("status")).toHaveLength(2);
    expect(screen.getByText("Failed")).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("Spinner has role=status and an sr-only label", async () => {
    const { container } = render(<Spinner label="Uploading" />);
    expect(screen.getByRole("status").textContent).toBe("Uploading");
    await expectNoAxeViolations(container);
  });
});

describe("Table", () => {
  it("renders a semantic table inside a scroll wrapper", async () => {
    const { container } = render(
      <Table scrollLabel="Posts">
        <TableCaption>Recent posts</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>Title</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Hello</TableCell>
            <TableCell>Draft</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    const table = screen.getByRole("table", { name: "Recent posts" });
    expect(table.parentElement?.className).toContain("overflow-x-auto");
    expect(screen.getByRole("region", { name: "Posts" }).tabIndex).toBe(0);
    expect(screen.getAllByRole("columnheader")[0]?.getAttribute("scope")).toBe("col");
    expect(screen.getAllByRole("row")[1]?.className).toContain("h-12");
    await expectNoAxeViolations(container);
  });
});

describe("Pagination", () => {
  it("computes ranges with ellipses", () => {
    expect(paginationRange(1, 5)).toEqual([1, 2, "ellipsis", 5]);
    expect(paginationRange(1, 4)).toEqual([1, 2, 3, 4]);
    expect(paginationRange(5, 10)).toEqual([1, "ellipsis", 4, 5, 6, "ellipsis", 10]);
    expect(paginationRange(3, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(paginationRange(1, 1)).toEqual([1]);
    expect(paginationRange(1, 0)).toEqual([]);
  });

  it("marks the current page and builds hrefs", async () => {
    const { container } = render(<Pagination page={5} pageCount={10} hrefForPage={(p) => `/posts?page=${p}`} />);
    const nav = screen.getByRole("navigation", { name: "Pagination" });
    expect(nav).toBeTruthy();
    const current = screen.getByRole("link", { name: "Page 5" });
    expect(current.getAttribute("aria-current")).toBe("page");
    expect(current.getAttribute("href")).toBe("/posts?page=5");
    expect(screen.getByRole("link", { name: "Previous" }).getAttribute("href")).toBe("/posts?page=4");
    expect(screen.getByRole("link", { name: "Next" }).getAttribute("href")).toBe("/posts?page=6");
    expect(screen.getByRole("link", { name: "Page 10" }).getAttribute("href")).toBe("/posts?page=10");
    expect(screen.queryByRole("link", { name: "Page 8" })).toBeNull();
    expect(container.textContent).toContain("…");
    expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    await expectNoAxeViolations(container);
  });

  it("disables prev on the first page and renders nothing for one page", () => {
    const { container, rerender } = render(<Pagination page={1} pageCount={3} hrefForPage={(p) => `/p/${p}`} />);
    expect(screen.queryByRole("link", { name: "Previous" })).toBeNull();
    expect(screen.getByText("Previous").closest("[aria-disabled]")).not.toBeNull();
    rerender(<Pagination page={1} pageCount={1} hrefForPage={(p) => `/p/${p}`} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("Breadcrumbs, PageHeader, EmptyState", () => {
  it("Breadcrumbs marks the last item as current", async () => {
    const { container } = render(
      <Breadcrumbs items={[{ label: "Sites", href: "/sites" }, { label: "Blog", href: "/sites/blog" }, { label: "Settings" }]} />,
    );
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeTruthy();
    expect(screen.getByText("Settings").getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Blog" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    await expectNoAxeViolations(container);
  });

  it("PageHeader renders title, description, actions and breadcrumbs", async () => {
    const { container } = render(
      <PageHeader
        title="Posts"
        description="Manage posts"
        actions={<Button>New</Button>}
        breadcrumbs={[{ label: "Home", href: "/" }, { label: "Posts" }]}
      />,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Posts" })).toBeTruthy();
    expect(screen.getByText("Manage posts")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New" })).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it("EmptyState renders icon, title, description and action", async () => {
    const { container } = render(
      <EmptyState icon={<Inbox />} title="No posts yet" description="Create your first post" action={<a href="/new">Create post</a>} />,
    );
    expect(screen.getByRole("heading", { level: 2, name: "No posts yet" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Create post" })).toBeTruthy();
    expect(container.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
    await expectNoAxeViolations(container);
  });
});
