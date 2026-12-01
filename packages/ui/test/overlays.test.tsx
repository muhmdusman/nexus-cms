import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import {
  Button,
  ConfirmDialog,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Toaster,
  Tooltip,
  toast,
  toastStore,
} from "../src/index.ts";
import { expectNoAxeViolations } from "./axe.ts";

describe("Dialog", () => {
  it("opens on trigger click, labels itself, and closes on Escape", async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger asChild>
          <Button>Edit</Button>
        </DialogTrigger>
        <DialogContent title="Edit post" description="Change the title">
          <p>Body</p>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Done</Button>
            </DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit post" });
    expect(dialog.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("Change the title")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    await expectNoAxeViolations(dialog);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit" }));
  });

  it("closes from DialogClose", async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent title="T">
          <DialogClose>Done</DialogClose>
        </DialogContent>
      </Dialog>,
    );
    await user.click(screen.getByRole("button", { name: "Open" }));
    await user.click(await screen.findByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("ConfirmDialog", () => {
  it("calls onConfirm and closes", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn(async () => {});
    render(
      <ConfirmDialog
        trigger={<Button variant="danger">Delete</Button>}
        title="Delete post?"
        description="This cannot be undone."
        confirmLabel="Delete post"
        onConfirm={onConfirm}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog", { name: "Delete post?" });
    await expectNoAxeViolations(dialog);
    const confirm = screen.getByRole("button", { name: "Delete post" });
    expect(confirm.className).toContain("bg-danger");
    await user.click(confirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("cancel closes without confirming", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(<ConfirmDialog trigger={<Button>Remove</Button>} title="Remove?" onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("submits an external form via the form attribute", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    render(
      <div>
        <form id="delete-form" onSubmit={onSubmit}>
          <input type="hidden" name="id" value="42" />
        </form>
        <ConfirmDialog
          trigger={<Button>Delete site</Button>}
          title="Delete site?"
          confirmLabel="Yes, delete"
          confirmButtonProps={{ type: "submit", form: "delete-form" }}
        />
      </div>,
    );
    await user.click(screen.getByRole("button", { name: "Delete site" }));
    const confirm = await screen.findByRole("button", { name: "Yes, delete" });
    expect(confirm.getAttribute("type")).toBe("submit");
    expect(confirm.getAttribute("form")).toBe("delete-form");
    await user.click(confirm);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("renders a children form with a function action", async () => {
    const user = userEvent.setup();
    const action = vi.fn(async (_fd: FormData) => {});
    render(
      <ConfirmDialog trigger={<Button>Archive</Button>} title="Archive entry?" confirmLabel="Archive now" action={action}>
        <input type="hidden" name="entryId" value="e1" />
      </ConfirmDialog>,
    );
    await user.click(screen.getByRole("button", { name: "Archive" }));
    const confirm = await screen.findByRole("button", { name: "Archive now" });
    expect(confirm.getAttribute("type")).toBe("submit");
    expect(confirm.closest("form")).not.toBeNull();
    await user.click(confirm);
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action.mock.calls[0]?.[0].get("entryId")).toBe("e1");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("renders a string action as a post form", async () => {
    const user = userEvent.setup();
    render(<ConfirmDialog trigger={<Button>Go</Button>} title="Sure?" action="/api/delete" />);
    await user.click(screen.getByRole("button", { name: "Go" }));
    const form = (await screen.findByRole("button", { name: "Confirm" })).closest("form");
    expect(form?.getAttribute("action")).toBe("/api/delete");
    expect(form?.getAttribute("method")).toBe("post");
  });
});

describe("DropdownMenu", () => {
  it("opens from the keyboard and exposes menuitems", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Actions</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Post</DropdownMenuLabel>
          <DropdownMenuItem onSelect={onSelect}>Duplicate</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="danger">Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const trigger = screen.getByRole("button", { name: "Actions" });
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    trigger.focus();
    await user.keyboard("{Enter}");
    const menu = await screen.findByRole("menu");
    const items = screen.getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["Duplicate", "Delete"]);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    await expectNoAxeViolations(menu);
    await user.click(items[0]!);
    expect(onSelect).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });
});

describe("Tabs", () => {
  it("switches panels by click and arrow keys", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <Tabs defaultValue="content">
        <TabsList aria-label="Entry">
          <TabsTrigger value="content">Content</TabsTrigger>
          <TabsTrigger value="seo">SEO</TabsTrigger>
        </TabsList>
        <TabsContent value="content">Content panel</TabsContent>
        <TabsContent value="seo">SEO panel</TabsContent>
      </Tabs>,
    );
    expect(screen.getByRole("tabpanel").textContent).toBe("Content panel");
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("tab", { name: "SEO" }));
    expect(screen.getByRole("tabpanel").textContent).toBe("SEO panel");
    expect(screen.getByRole("tab", { name: "SEO" }).getAttribute("aria-selected")).toBe("true");
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Content" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").textContent).toBe("Content panel");
  });
});

describe("Tooltip", () => {
  it("shows its content on focus", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Delete post" delayDuration={0}>
        <Button size="icon" aria-label="Delete">
          x
        </Button>
      </Tooltip>,
    );
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete" }));
    const tip = await screen.findByRole("tooltip");
    expect(tip.textContent).toContain("Delete post");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  });
});

describe("Toaster / toast()", () => {
  it("shows a toast with title and description and dismisses it", async () => {
    const user = userEvent.setup();
    const { container } = render(<Toaster />);
    act(() => {
      toast({ title: "Saved", description: "Your post was saved", tone: "success" });
    });
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(screen.getByText("Your post was saved")).toBeTruthy();
    expect(toastStore.getSnapshot()).toHaveLength(1);
    await expectNoAxeViolations(container);
    await user.click(screen.getByRole("button", { name: "Dismiss notification" }));
    await waitFor(() => expect(screen.queryByText("Saved")).toBeNull());
    act(() => toastStore.clear());
  });

  it("dismiss() returned by toast closes it", async () => {
    render(<Toaster />);
    let handle: ReturnType<typeof toast> | undefined;
    act(() => {
      handle = toast({ title: "Uploading", tone: "danger" });
    });
    expect(await screen.findByText("Uploading")).toBeTruthy();
    act(() => handle?.dismiss());
    await waitFor(() => expect(screen.queryByText("Uploading")).toBeNull());
    act(() => toastStore.clear());
  });
});
