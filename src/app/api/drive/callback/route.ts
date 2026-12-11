import { admin } from "@/lib/server/ai";
import { exchangeCode, readState, seal } from "@/lib/server/drive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Google sends people back here after they allow (or refuse) HangTag's backups in their Drive.

const page = (title: string, body: string, href: string) => new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;background:#eceef1;color:#1b2130;margin:0;display:grid;min-height:100dvh;place-items:center;padding:24px}
main{background:#fff;border-radius:24px;padding:28px;max-width:26rem}h1{font-size:1.5rem;margin:0 0 .5rem}p{color:#646b80;margin:0 0 1.25rem}
a{display:inline-block;background:#1b2130;color:#fff;border-radius:999px;padding:.7rem 1.2rem;font-weight:600;text-decoration:none}</style></head>
<body><main><h1>${title}</h1><p>${body}</p><a href="${href}">Back to HangTag</a></main></body></html>`,
  { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });

export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = `${url.origin}/settings?drive=1#backup`;
  // Opened inside the HangTag app (Android hands it the link): go straight back to Me.
  const inApp = /; wv\)/.test(req.headers.get("user-agent") ?? "");
  const connected = () => (who?.app && !inApp
    ? page("Google Drive is connected", "Your closet will be backed up there every week. Go back to the HangTag app to start the first backup.", back)
    : Response.redirect(back.replace("drive=1", "drive=connected"), 302));
  const who = readState(url.searchParams.get("state") ?? "");
  if (!who) return page("That link has expired", "Start again from HangTag → Me → Back up and restore.", back);
  if (url.searchParams.get("error")) {
    return who.app ? page("Not connected", "Google Drive wasn't connected, so nothing changes.", back) : Response.redirect(`${back.replace("drive=1", "drive=cancelled")}`, 302);
  }
  try {
    const got = await exchangeCode(url.searchParams.get("code") ?? "", url.origin);
    if (!got.scope.includes("drive.file")) {
      return page("HangTag needs Drive access", "Tick the box that lets HangTag save files in your Google Drive, then try again.", back);
    }
    if (!got.refresh) return page("Try once more", "Google didn't give HangTag lasting access. Connect again from HangTag → Me.", back);
    const { error } = await admin().from("drive_backups").upsert({
      user_id: who.userId, token: seal(got.refresh), email: got.email, enabled: true, last_error: null, updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return connected();
  } catch (e) {
    // The same link opened twice (Android can open it in the app as well as in Chrome): Google's
    // one-time code was already used, by the first visit, which connected Drive. That's a success.
    if ((e as { code?: string }).code === "invalid_grant") {
      const { data: row } = await admin().from("drive_backups").select("updated_at").eq("user_id", who.userId).maybeSingle();
      if (row && Date.now() - new Date(row.updated_at as string).getTime() < 10 * 60_000) return connected();
    }
    return page("Couldn't connect Google Drive", String((e as Error).message).replace(/[<>&]/g, ""), back);
  }
}
