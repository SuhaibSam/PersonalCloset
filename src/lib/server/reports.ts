import "server-only";
import { admin } from "./ai";

// Error reports (from people's phones and from server jobs) and the site owner's ids.

export type ErrorKind = "crash" | "error" | "photo" | "server";

/** Record a problem; the same problem again (same fingerprint and person) adds to its count. */
export async function logError(r: { fingerprint: string; userId: string | null; kind: ErrorKind; message: string; detail?: string | null; page?: string | null; app?: string | null; count?: number }) {
  const { error } = await admin().rpc("log_error", {
    fp: r.fingerprint, uid: r.userId, k: r.kind, msg: r.message, det: r.detail ?? null, pg: r.page ?? null, ap: r.app ?? null, n: r.count ?? 1,
  });
  if (error) console.error("Couldn't save an error report:", error.message);
}

/** A server job's failure (shown in the owner's dashboard). Never throws. */
export async function logServerError(where: string, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  await logError({ fingerprint: `server:${where}:${normalise(message)}`, userId: null, kind: "server", message: `${where}: ${message}`, detail: err instanceof Error ? err.stack ?? null : null })
    .catch(() => undefined);
}

/** The same problem with different ids, numbers or links still counts as one. */
export function normalise(s: string) {
  return s
    .replace(/https?:\/\/\S+/g, "<link>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/\d+/g, "#")
    .slice(0, 160);
}

export async function ownerIds(): Promise<string[]> {
  const { data } = await admin().from("profiles").select("id").eq("can_invite", true);
  return (data ?? []).map((o) => o.id as string);
}
