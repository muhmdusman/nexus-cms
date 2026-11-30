"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Archive, CalendarClock, Copy, ExternalLink, Eye, History, RotateCcw, Send, Trash2 } from "lucide-react";
import { Alert, Badge, Button, ConfirmDialog, Field, Input, Textarea, buttonVariants } from "@nexus-cms/ui";
import type { WorkflowState } from "@/actions/editor";
import { localInputToIso, minScheduleInput } from "./datetime";

const STATUS: Record<WorkflowState["status"], { label: string; tone: "success" | "warning" | "info" | "neutral" }> = {
  draft: { label: "Draft", tone: "neutral" },
  scheduled: { label: "Scheduled", tone: "info" },
  published: { label: "Published", tone: "success" },
  archived: { label: "Archived", tone: "warning" },
};

export function StatusBadges({ state }: { state: WorkflowState }) {
  const s = STATUS[state.status];
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" data-testid="entry-status" data-status={state.status}>
      <Badge tone={s.tone}>{s.label}</Badge>
      {state.status === "published" && state.hasUnpublishedChanges ? <Badge tone="info">Unpublished changes</Badge> : null}
      {state.reviewStatus === "pending" ? <Badge tone="primary">In review</Badge> : null}
      {state.reviewStatus === "changes_requested" ? <Badge tone="danger">Changes requested</Badge> : null}
    </span>
  );
}

/** A timestamp in the reader's local time. The server renders UTC, so the text may change on hydration. */
export function LocalTime({ iso }: { iso: string }) {
  const [text, setText] = useState(() => new Date(iso).toISOString().replace("T", " ").slice(0, 16) + " UTC");
  useEffect(() => {
    setText(new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)));
  }, [iso]);
  return <time dateTime={iso}>{text}</time>;
}

function ScheduleForm({
  label,
  buttonLabel,
  disabled,
  onSubmit,
  testId,
}: {
  label: string;
  buttonLabel: string;
  disabled: boolean;
  onSubmit: (iso: string) => Promise<boolean>;
  testId: string;
}) {
  const [value, setValue] = useState("");
  const [min, setMin] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [zone, setZone] = useState("");
  useEffect(() => {
    setMin(minScheduleInput(new Date()));
    setZone(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, []);
  return (
    <form
      className="grid gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        const iso = localInputToIso(value);
        if (!iso) {
          setError("Choose a date and time");
          return;
        }
        if (Date.parse(iso) < Date.now() + 60_000) {
          setError("Choose a time at least a minute in the future");
          return;
        }
        setError(null);
        if (await onSubmit(iso)) setValue("");
      }}
    >
      <Field label={label} error={error ?? undefined} hint={zone ? `Your local time (${zone})` : "Your local time"}>
        <Input
          type="datetime-local"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          {...(min ? { min } : {})}
          disabled={disabled}
          data-testid={testId}
        />
      </Field>
      <Button type="submit" variant="secondary" size="sm" disabled={disabled || value === ""} className="justify-self-start">
        <CalendarClock className="size-4" aria-hidden /> {buttonLabel}
      </Button>
    </form>
  );
}

export interface PublishingPanelProps {
  state: WorkflowState;
  canEdit: boolean;
  canPublish: boolean;
  busy: string | null;
  blocked: boolean;
  author: string | null;
  publicUrl: string;
  previewHref: string;
  historyHref: string;
  onPublish: () => void;
  onUnpublish: () => void;
  onRequestReview: (note: string) => Promise<boolean>;
  onRequestChanges: (note: string) => Promise<boolean>;
  onSchedulePublish: (iso: string) => Promise<boolean>;
  onScheduleUnpublish: (iso: string) => Promise<boolean>;
  onCancelSchedule: (action: "publish" | "unpublish") => void;
  onArchive: () => Promise<void>;
  onRestore: () => void;
  onDuplicate: () => void;
  onDelete: () => Promise<void>;
}

export function PublishingPanel(p: PublishingPanelProps) {
  const s = p.state;
  const [reviewNote, setReviewNote] = useState("");
  const [changesNote, setChangesNote] = useState("");
  const working = p.busy !== null;
  const archived = s.status === "archived";

  return (
    <div className="grid gap-5" data-testid="publishing-panel">
      <section className="grid gap-2">
        <StatusBadges state={s} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-fg">Last saved</dt>
          <dd>
            <LocalTime iso={s.updatedAt} />
          </dd>
          {s.publishedAt ? (
            <>
              <dt className="text-muted-fg">First published</dt>
              <dd>
                <LocalTime iso={s.publishedAt} />
              </dd>
            </>
          ) : null}
          {p.author ? (
            <>
              <dt className="text-muted-fg">Author</dt>
              <dd className="truncate">{p.author}</dd>
            </>
          ) : null}
          <dt className="text-muted-fg">Versions</dt>
          <dd>{s.versionCount}</dd>
        </dl>
        {s.status === "published" ? (
          <p className="break-all text-sm">
            Live at{" "}
            <a href={p.publicUrl} target="_blank" rel="noreferrer" className="text-primary underline" data-testid="public-url">
              {p.publicUrl}
            </a>
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <a href={p.previewHref} target="_blank" rel="noreferrer" className={buttonVariants("secondary", "sm")}>
            <Eye className="size-4" aria-hidden /> Preview
          </a>
          <Link href={p.historyHref} className={buttonVariants("secondary", "sm")} data-testid="history-link">
            <History className="size-4" aria-hidden /> History
          </Link>
          {s.status === "published" ? (
            <a href={p.publicUrl} target="_blank" rel="noreferrer" className={buttonVariants("secondary", "sm")}>
              <ExternalLink className="size-4" aria-hidden /> View live
            </a>
          ) : null}
        </div>
      </section>

      {archived ? <Alert tone="warning">This entry is archived. Restore it to edit the workflow or publish it again.</Alert> : null}

      {p.canPublish && !archived ? (
        <section className="grid gap-2 border-t border-border pt-4" aria-labelledby="pub-heading">
          <h3 id="pub-heading" className="text-sm font-semibold">
            Publish
          </h3>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={p.onPublish} disabled={working || p.blocked} loading={p.busy === "publish"}>
              <Send className="size-4" aria-hidden /> {s.status === "published" ? "Publish changes" : "Publish now"}
            </Button>
            {s.status === "published" ? (
              <Button size="sm" variant="secondary" onClick={p.onUnpublish} disabled={working} loading={p.busy === "unpublish"}>
                Unpublish
              </Button>
            ) : null}
          </div>
          {s.scheduledFor ? (
            <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="scheduled-publish">
              <span>
                {s.status === "published" ? "Changes go live" : "Goes live"} <LocalTime iso={s.scheduledFor} />
              </span>
              <Button size="sm" variant="ghost" onClick={() => p.onCancelSchedule("publish")} disabled={working}>
                Cancel
              </Button>
            </div>
          ) : null}
          <ScheduleForm
            label={s.scheduledFor ? "Reschedule publishing" : "Schedule publishing"}
            buttonLabel="Schedule publish"
            disabled={working || p.blocked}
            onSubmit={p.onSchedulePublish}
            testId="schedule-publish-at"
          />
          {s.status === "published" || s.status === "scheduled" ? (
            <>
              {s.unpublishAt ? (
                <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="scheduled-unpublish">
                  <span>
                    Goes offline <LocalTime iso={s.unpublishAt} />
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => p.onCancelSchedule("unpublish")} disabled={working}>
                    Cancel
                  </Button>
                </div>
              ) : null}
              <ScheduleForm
                label={s.unpublishAt ? "Reschedule taking offline" : "Schedule taking offline"}
                buttonLabel="Schedule unpublish"
                disabled={working}
                onSubmit={p.onScheduleUnpublish}
                testId="schedule-unpublish-at"
              />
            </>
          ) : null}
        </section>
      ) : !archived ? (
        <p className="border-t border-border pt-4 text-sm text-muted-fg">Your role cannot publish this entry. Request a review when it is ready.</p>
      ) : null}

      {p.canEdit && !archived ? (
        <section className="grid gap-2 border-t border-border pt-4" aria-labelledby="review-heading">
          <h3 id="review-heading" className="text-sm font-semibold">
            Review
          </h3>
          {s.reviewNote ? (
            <Alert
              tone={s.reviewStatus === "changes_requested" ? "warning" : "info"}
              title={s.reviewStatus === "changes_requested" ? "Requested changes" : "Note for the reviewer"}
            >
              <span className="whitespace-pre-wrap">{s.reviewNote}</span>
            </Alert>
          ) : null}
          {s.reviewStatus !== "pending" ? (
            <form
              className="grid gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await p.onRequestReview(reviewNote)) setReviewNote("");
              }}
            >
              <Field label="Note for the reviewer" hint="Optional">
                <Textarea value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} rows={2} maxLength={2000} disabled={working} />
              </Field>
              <Button type="submit" size="sm" variant="secondary" disabled={working || p.blocked} loading={p.busy === "review"} className="justify-self-start">
                Request review
              </Button>
            </form>
          ) : p.canPublish ? (
            <form
              className="grid gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (await p.onRequestChanges(changesNote)) setChangesNote("");
              }}
            >
              <Field label="What should change?" required>
                <Textarea value={changesNote} onChange={(e) => setChangesNote(e.target.value)} rows={3} maxLength={2000} disabled={working} />
              </Field>
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                disabled={working || changesNote.trim() === ""}
                loading={p.busy === "changes"}
                className="justify-self-start"
              >
                Request changes
              </Button>
              <p className="text-xs text-muted-fg">Publishing approves the review.</p>
            </form>
          ) : (
            <p className="text-sm text-muted-fg">Waiting for a reviewer.</p>
          )}
        </section>
      ) : null}

      {p.canEdit ? (
        <section className="grid gap-2 border-t border-border pt-4" aria-labelledby="manage-heading">
          <h3 id="manage-heading" className="text-sm font-semibold">
            Manage
          </h3>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={p.onDuplicate} disabled={working} loading={p.busy === "duplicate"}>
              <Copy className="size-4" aria-hidden /> Duplicate
            </Button>
            {archived ? (
              <>
                <Button size="sm" variant="secondary" onClick={p.onRestore} disabled={working} loading={p.busy === "restore"}>
                  <RotateCcw className="size-4" aria-hidden /> Restore
                </Button>
                <ConfirmDialog
                  trigger={
                    <Button size="sm" variant="danger" disabled={working} data-testid="delete-entry">
                      <Trash2 className="size-4" aria-hidden /> Delete permanently
                    </Button>
                  }
                  title="Delete this entry permanently?"
                  description="The entry, its revisions, published versions and SEO settings are removed. This cannot be undone."
                  confirmLabel="Delete permanently"
                  onConfirm={p.onDelete}
                />
              </>
            ) : (
              <ConfirmDialog
                trigger={
                  <Button size="sm" variant="secondary" disabled={working} data-testid="archive-entry">
                    <Archive className="size-4" aria-hidden /> Archive
                  </Button>
                }
                title="Archive this entry?"
                description={
                  s.status === "published"
                    ? "The page goes offline and scheduled actions are cancelled. You can restore it later."
                    : "Scheduled actions are cancelled. You can restore it later."
                }
                confirmLabel="Archive"
                onConfirm={p.onArchive}
              />
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
