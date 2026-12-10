import { createSign } from "node:crypto";
import { admin } from "./ai";

// Push notifications to the Android app, through Firebase Cloud Messaging (HTTP v1).
// Needs FIREBASE_SERVICE_ACCOUNT in Vercel: the service account key JSON from
// Firebase → Project settings → Service accounts → Generate new private key
// (paste the whole JSON, or the same base64-encoded).

type Account = { project_id: string; client_email: string; private_key: string };

function account(): Account | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT?.trim();
  if (!raw) return null;
  try {
    const j = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8"));
    return j.project_id && j.client_email && j.private_key ? j : null;
  } catch { return null; }
}

export const pushConfigured = () => account() !== null;

/** Can we sign in to Firebase with the key in Vercel? (For the health check.) Returns what's wrong, or null. */
export async function pushCheck(): Promise<string | null> {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT?.trim()) return "FIREBASE_SERVICE_ACCOUNT isn't set in Vercel, so no notifications are sent.";
  const a = account();
  if (!a) return "FIREBASE_SERVICE_ACCOUNT isn't a valid Firebase service account key (paste the whole JSON file).";
  try { await accessToken(a); return null; } catch (e) { return (e as Error).message; }
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
let cached: { token: string; until: number } | null = null;

/** A short-lived Google access token for sending messages. */
async function accessToken(a: Account): Promise<string> {
  if (cached && cached.until > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({
    iss: a.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }));
  const sig = createSign("RSA-SHA256").update(`${head}.${body}`).sign(a.private_key.replace(/\\n/g, "\n"));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${body}.${b64url(sig)}` }),
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in for notifications failed: ${j.error_description ?? j.error ?? r.status}`);
  cached = { token: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return cached.token;
}

export type Push = { title: string; body: string; url: string };

/**
 * Notify these people on every phone they've signed in on. `once` is a key: the same key
 * is only ever sent once (so tapping a button twice doesn't notify twice).
 * Returns how many phones it went to.
 */
export async function notify(userIds: string[] | "everyone", msg: Push, once?: string): Promise<number> {
  const a = account();
  if (!a) return 0;
  const db = admin();
  if (once) {
    const { error } = await db.from("push_sent").insert({ key: once.slice(0, 300) });
    if (error?.code === "23505") return 0; // already sent
    if (error) throw new Error(`Couldn't note the notification: ${error.message}`);
  }
  let q = db.from("push_tokens").select("token");
  if (userIds !== "everyone") {
    if (!userIds.length) return 0;
    q = q.in("user_id", userIds);
  }
  const { data, error: tokErr } = await q;
  if (tokErr) throw new Error(`Couldn't read notification addresses: ${tokErr.message}`);
  const tokens = (data ?? []).map((r) => r.token as string);
  if (!tokens.length) return 0;

  const auth = await accessToken(a);
  let sent = 0;
  const dead: string[] = [];
  // a few at a time
  for (let i = 0; i < tokens.length; i += 20) {
    await Promise.all(tokens.slice(i, i + 20).map(async (token) => {
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${a.project_id}/messages:send`, {
        method: "POST",
        headers: { authorization: `Bearer ${auth}`, "content-type": "application/json" },
        body: JSON.stringify({
          message: {
            token,
            notification: { title: msg.title, body: msg.body },
            data: { url: msg.url },
            android: { priority: "high", notification: { channel_id: "hangtag", tag: once ?? undefined } },
          },
        }),
      });
      if (r.ok) { sent++; return; }
      const t = await r.text();
      // the app was uninstalled or the phone signed out: forget that address
      if (r.status === 404 || /UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT.*token/i.test(t)) dead.push(token);
      else console.error("Push failed", r.status, t.slice(0, 300));
    }));
  }
  if (dead.length) await db.from("push_tokens").delete().in("token", dead);
  return sent;
}
