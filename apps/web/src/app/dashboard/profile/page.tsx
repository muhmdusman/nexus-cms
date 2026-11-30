import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Monitor, Smartphone } from "lucide-react";
import { getProfile } from "@nexus-cms/content";
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@nexus-cms/ui";
import { ChangePasswordForm, DisplayNameForm, SignOutOthersButton } from "@/components/profile/profile-forms";
import { container } from "@/server/container";
import { requireUser, SESSION_COOKIE } from "@/server/session";

export const metadata: Metadata = { title: "Your profile", robots: { index: false } };

/** A readable summary of a User-Agent header ("Firefox on macOS"). Falls back to the raw value. */
function describeAgent(ua: string | null): { label: string; mobile: boolean } {
  if (!ua) return { label: "Unknown device", mobile: false };
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : null;
  const os = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux/.test(ua)
            ? "Linux"
            : null;
  const mobile = /Mobile|iPhone|Android/.test(ua);
  return { label: browser && os ? `${browser} on ${os}` : (browser ?? os ?? ua.slice(0, 60)), mobile };
}

const when = (d: Date) => d.toLocaleString("en", { dateStyle: "medium", timeStyle: "short" });

export default async function ProfilePage() {
  const user = await requireUser("/dashboard/profile");
  const c = container();
  const token = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  const [profile, sessions] = await Promise.all([getProfile(c.db, user.id), c.auth.listSessions(token)]);
  const others = sessions.filter((s) => !s.current).length;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title="Your profile" description={user.email} breadcrumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Profile" }]} />

      <Card>
        <CardHeader>
          <CardTitle as="h2">Profile</CardTitle>
          <CardDescription>
            Signed in as <span className="font-medium text-fg">{user.email}</span>
            {user.emailVerified ? null : " (email not verified)"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {profile.ok ? <DisplayNameForm displayName={profile.value.displayName} /> : <Alert tone="danger">{profile.error.message}</Alert>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2">Password</CardTitle>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm ssoAvailable={c.oidc !== null} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="grid gap-1.5">
              <CardTitle as="h2">Sessions</CardTitle>
              <CardDescription>Browsers and devices signed in to your account.</CardDescription>
            </div>
            <SignOutOthersButton disabled={others === 0} />
          </div>
        </CardHeader>
        <CardContent>
          {sessions.length === 0 ? (
            <p className="text-sm text-muted-fg">No active sessions.</p>
          ) : (
            <Table scrollLabel="Sessions" data-testid="session-list">
              <TableHeader>
                <TableRow>
                  <TableHead>Device</TableHead>
                  <TableHead>Signed in</TableHead>
                  <TableHead>Last active</TableHead>
                  <TableHead>Expires</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sessions.map((s) => {
                  const a = describeAgent(s.userAgent);
                  const Icon = a.mobile ? Smartphone : Monitor;
                  return (
                    <TableRow key={s.id} data-current={s.current || undefined}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Icon className="size-4 shrink-0 text-muted-fg" aria-hidden />
                          <span className="font-medium text-fg" title={s.userAgent ?? undefined}>
                            {a.label}
                          </span>
                          {s.current ? <Badge tone="success">This device</Badge> : null}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{when(s.createdAt)}</TableCell>
                      <TableCell className="whitespace-nowrap">{s.lastSeenAt ? when(s.lastSeenAt) : "\u2014"}</TableCell>
                      <TableCell className="whitespace-nowrap">{when(s.expiresAt)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
