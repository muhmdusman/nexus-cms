import type { ActivityItem } from "@nexus-cms/content";
import { describeActivity } from "./activity-label";
import { formatDateTime, timeAgo } from "./format";

/** Audit log entries as a compact timeline. */
export function ActivityList({ items, now, showSite = true }: { items: ActivityItem[]; now: number; showSite?: boolean }) {
  if (items.length === 0) return <p className="text-sm text-muted-fg">No activity yet.</p>;
  return (
    <ol className="grid gap-3" data-testid="activity-list">
      {items.map((a) => (
        <li key={a.id} className="flex gap-3 text-sm">
          <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-primary/60" />
          <div className="min-w-0">
            <p className="break-words text-fg">
              <span className="font-medium">{a.actor ?? "System"}</span> {describeActivity(a)}
            </p>
            <p className="text-xs text-muted-fg">
              {showSite && a.siteName ? `${a.siteName} · ` : ""}
              <time dateTime={a.createdAt} title={formatDateTime(a.createdAt)}>
                {timeAgo(a.createdAt, now)}
              </time>
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
