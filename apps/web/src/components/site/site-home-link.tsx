"use client";

import { usePathname } from "next/navigation";
import { buttonVariants } from "@nexus-cms/ui";

/** Link to the current site's home. not-found pages receive no params, so the base path comes from the URL. */
export function SiteHomeLink() {
  const parts = usePathname().split("/").filter(Boolean);
  const href = parts[0] === "s" && parts.length >= 3 ? `/s/${parts[1]}/${parts[2]}` : "/";
  return (
    <a href={href} className={buttonVariants("primary", "md")} data-testid="not-found-home">
      Go to the home page
    </a>
  );
}
