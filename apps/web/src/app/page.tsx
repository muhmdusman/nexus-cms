import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonClass } from "@/components/ui";
import { getCurrentUser } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col items-center justify-center gap-6 px-6 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">NEXUS CMS</h1>
      <p className="text-lg text-neutral-600">Open-source, developer-first, SEO-first content management. Runs on your own infrastructure.</p>
      <div className="flex gap-3">
        <Link href="/sign-up" className={buttonClass("primary")}>
          Create an account
        </Link>
        <Link href="/sign-in" className={buttonClass("secondary")}>
          Sign in
        </Link>
      </div>
    </main>
  );
}
