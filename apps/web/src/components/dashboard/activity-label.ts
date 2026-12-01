import type { ActivityItem } from "@nexus-cms/content";

const LABELS: Record<string, string> = {
  "organization.create": "created the organization",
  "site.create": "created the website",
  "site.delete": "deleted a website",
  "site.settings_update": "updated website settings",
  "content.publish": "published an entry",
  "content.unpublish": "unpublished an entry",
  "content.delete": "deleted an entry",
  "content.archive": "archived an entry",
  "media.upload": "uploaded media",
  "media.delete": "deleted media",
  "invitation.accept": "joined via invitation",
  "invitation.create": "sent an invitation",
  "member.remove": "removed a member",
  "member.role_change": "changed a member's role",
  "apikey.create": "created an API key",
  "apikey.revoke": "revoked an API key",
};

/** Filter prefixes accepted by listActivity's `action` filter (prefix match). */
export const ACTIVITY_FILTERS = [
  { value: "content", label: "Content" },
  { value: "media", label: "Media" },
  { value: "site", label: "Website" },
  { value: "invitation", label: "Invitations" },
  { value: "member", label: "Members" },
  { value: "apikey", label: "API keys" },
  { value: "webhook", label: "Webhooks" },
  { value: "organization", label: "Organization" },
] as const;

/** Human description of an audit action ("published an entry"), falling back to the raw action. */
export function describeActivity(a: Pick<ActivityItem, "action" | "metadata">): string {
  const base = LABELS[a.action] ?? a.action.replace(/[._]/g, " ");
  const meta = a.metadata ?? {};
  const detail =
    typeof meta["title"] === "string"
      ? meta["title"]
      : typeof meta["name"] === "string"
        ? meta["name"]
        : typeof meta["path"] === "string"
          ? meta["path"]
          : null;
  return detail ? `${base}: ${detail}` : base;
}
