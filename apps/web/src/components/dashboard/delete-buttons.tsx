"use client";

import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { Button, ConfirmDialog, type ButtonProps } from "@nexus-cms/ui";
import type { ActionResult } from "@/actions/result";
import { deleteContentTypeAction } from "@/actions/content-types";
import { deleteReusableBlockAction } from "@/actions/blocks";
import { deleteRedirectAction } from "@/actions/seo";
import { useAction } from "./use-action";

interface DeleteButtonProps {
  label: string;
  title: string;
  description: string;
  action: () => Promise<ActionResult<unknown>>;
  success: string;
  redirectTo?: string;
  iconOnly?: boolean;
  size?: ButtonProps["size"];
}

/** Delete with confirmation. Service refusals (built-in type, in use, forbidden) are shown as a toast. */
function DeleteButton({ label, title, description, action, success, redirectTo, iconOnly = false, size = "sm" }: DeleteButtonProps) {
  const router = useRouter();
  const { pending, run } = useAction();
  return (
    <ConfirmDialog
      trigger={
        <Button variant={iconOnly ? "ghost" : "danger"} size={iconOnly ? "icon" : size} aria-label={label} disabled={pending}>
          <Trash2 aria-hidden="true" className={iconOnly ? "text-danger" : undefined} />
          {iconOnly ? null : "Delete"}
        </Button>
      }
      title={title}
      description={description}
      confirmLabel="Delete"
      onConfirm={async () => {
        await run(action, { success, ...(redirectTo ? { refresh: false, onSuccess: () => router.push(redirectTo) } : {}) });
      }}
    />
  );
}

export function DeleteContentTypeButton({
  siteId,
  typeKey,
  name,
  redirectTo,
  iconOnly,
}: {
  siteId: string;
  typeKey: string;
  name: string;
  redirectTo?: string;
  iconOnly?: boolean;
}) {
  return (
    <DeleteButton
      label={`Delete content type ${name}`}
      title={`Delete the "${name}" content type?`}
      description="Only custom types without entries can be deleted. This cannot be undone."
      action={() => deleteContentTypeAction({ siteId, key: typeKey })}
      success="Content type deleted"
      {...(redirectTo ? { redirectTo } : {})}
      {...(iconOnly ? { iconOnly } : {})}
    />
  );
}

export function DeleteBlockButton({
  siteId,
  id,
  name,
  redirectTo,
  iconOnly,
}: {
  siteId: string;
  id: string;
  name: string;
  redirectTo?: string;
  iconOnly?: boolean;
}) {
  return (
    <DeleteButton
      label={`Delete block ${name}`}
      title={`Delete the reusable block "${name}"?`}
      description="Blocks that are used by entries cannot be deleted. Remove them from those entries first."
      action={() => deleteReusableBlockAction({ siteId, id })}
      success="Block deleted"
      {...(redirectTo ? { redirectTo } : {})}
      {...(iconOnly ? { iconOnly } : {})}
    />
  );
}

export function DeleteRedirectButton({ siteId, id, source }: { siteId: string; id: string; source: string }) {
  return (
    <DeleteButton
      label={`Delete redirect from ${source}`}
      title="Delete this redirect?"
      description={`Visitors to ${source} will get a 404 page unless an entry uses that address.`}
      action={() => deleteRedirectAction({ siteId, id })}
      success="Redirect deleted"
      iconOnly
    />
  );
}
