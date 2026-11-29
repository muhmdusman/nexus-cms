import type { Metadata } from "next";
import { headers } from "next/headers";
import { ThemeProvider, Toaster, themeInitScript } from "@nexus-cms/ui";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "NEXUS CMS", template: "%s | NEXUS CMS" },
  description: "Open-source, developer-first, SEO-first content management system.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading the request makes every page dynamic, which per-request CSP nonces require.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen bg-bg font-sans text-fg antialiased">
        <ThemeProvider>
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
