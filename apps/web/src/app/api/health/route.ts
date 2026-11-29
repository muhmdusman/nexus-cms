import { container } from "@/server/container";

export const dynamic = "force-dynamic";

/** Liveness plus a database round trip. Returns no configuration details. */
export async function GET(): Promise<Response> {
  try {
    await container().db.asService((tx) => tx.query("select 1"));
    return Response.json({ status: "ok" });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
