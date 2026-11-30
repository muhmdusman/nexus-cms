import Link from "next/link";
import { redirect } from "next/navigation";
import { ThemeToggle, buttonVariants } from "@nexus-cms/ui";
import { Code2, Search, ShieldCheck } from "lucide-react";
import { getCurrentUser } from "@/server/session";

export const dynamic = "force-dynamic";

const FEATURES = [
  { icon: Search, title: "SEO first", text: "Clean URLs, sitemaps, redirects, structured data and per-page metadata out of the box." },
  { icon: Code2, title: "Developer first", text: "Typed content models, a REST API with OpenAPI, webhooks and an SDK." },
  { icon: ShieldCheck, title: "Your infrastructure", text: "Open source. Tenant isolation enforced by the database. Media scanned before use." },
];

export default async function Home() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-4">
        <span className="font-semibold tracking-tight text-fg">
          <span className="text-primary">NEXUS</span> CMS
        </span>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/sign-in" className={buttonVariants("ghost", "sm")}>
            Sign in
          </Link>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center gap-12 px-6 py-16 text-center">
        <div className="grid max-w-2xl gap-6">
          <h1 className="text-4xl font-semibold tracking-tight text-fg sm:text-5xl">NEXUS CMS</h1>
          <p className="text-lg text-muted-fg">Open-source, developer-first, SEO-first content management. Runs on your own infrastructure.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Link href="/sign-up" className={buttonVariants("primary", "lg")}>
              Create an account
            </Link>
            <Link href="/sign-in" className={buttonVariants("secondary", "lg")}>
              Sign in
            </Link>
          </div>
        </div>
        <ul className="grid w-full gap-4 text-left sm:grid-cols-3">
          {FEATURES.map((f) => (
            <li key={f.title} className="rounded-lg border border-border bg-surface p-5">
              <f.icon aria-hidden="true" className="mb-3 size-5 text-primary" />
              <h2 className="font-semibold text-fg">{f.title}</h2>
              <p className="mt-1 text-sm text-muted-fg">{f.text}</p>
            </li>
          ))}
        </ul>
      </main>
      <footer className="border-t border-border py-6 text-center text-sm text-muted-fg">Apache-2.0 licensed</footer>
    </div>
  );
}
