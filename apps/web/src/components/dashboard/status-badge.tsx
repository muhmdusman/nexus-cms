import { Badge, type BadgeTone } from "@nexus-cms/ui";
import { formatDateTime } from "./format";

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  draft: { label: "Draft", tone: "neutral" },
  published: { label: "Published", tone: "success" },
  scheduled: { label: "Scheduled", tone: "info" },
  archived: { label: "Archived", tone: "warning" },
};

/** Entry status plus review state, unpublished changes and the scheduled time. */
export function EntryStatusBadges({
  status,
  reviewStatus,
  scheduledFor,
  hasUnpublishedChanges,
}: {
  status: string;
  reviewStatus?: string;
  scheduledFor?: string | null;
  hasUnpublishedChanges?: boolean;
}) {
  const s = STATUS[status] ?? { label: status, tone: "neutral" as const };
  return (
    <span className="flex flex-wrap items-center gap-1.5" data-testid="entry-status" data-status={status}>
      <Badge tone={s.tone}>{s.label}</Badge>
      {reviewStatus === "pending" ? <Badge tone="warning">In review</Badge> : null}
      {reviewStatus === "changes_requested" ? <Badge tone="danger">Changes requested</Badge> : null}
      {hasUnpublishedChanges ? <Badge tone="info">Unpublished changes</Badge> : null}
      {status === "scheduled" && scheduledFor ? (
        <time dateTime={scheduledFor} className="text-xs text-muted-fg">
          {formatDateTime(scheduledFor)}
        </time>
      ) : null}
    </span>
  );
}
