"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { Button, Dialog, DialogContent, DialogTrigger } from "@nexus-cms/ui";

export interface BlockTypeOption {
  type: string;
  label: string;
  description: string;
  category: string;
}

const CATEGORY_LABELS: Record<string, string> = { content: "Content", marketing: "Marketing", media: "Media" };

/** Lets the user choose a block type, then opens the editor for a new reusable block of that type. */
export function NewBlockDialog({ siteId, blockTypes }: { siteId: string; blockTypes: BlockTypeOption[] }) {
  const categories = [...new Set(blockTypes.map((b) => b.category))];
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button data-testid="new-block">
          <Plus aria-hidden="true" />
          New block
        </Button>
      </DialogTrigger>
      <DialogContent title="Choose a block type" description="You can fill in the content on the next screen." className="max-w-2xl">
        <div className="grid gap-5">
          {categories.map((c) => (
            <section key={c} aria-labelledby={`cat-${c}`} className="grid gap-2">
              <h3 id={`cat-${c}`} className="text-xs font-semibold uppercase tracking-wide text-muted-fg">
                {CATEGORY_LABELS[c] ?? c}
              </h3>
              <ul className="grid gap-2 sm:grid-cols-2">
                {blockTypes
                  .filter((b) => b.category === c)
                  .map((b) => (
                    <li key={b.type}>
                      <Link
                        href={`/dashboard/sites/${siteId}/blocks/new?type=${encodeURIComponent(b.type)}`}
                        className="block h-full rounded-md border border-border p-3 hover:border-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="block font-medium text-fg">{b.label}</span>
                        <span className="block text-sm text-muted-fg">{b.description}</span>
                      </Link>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
