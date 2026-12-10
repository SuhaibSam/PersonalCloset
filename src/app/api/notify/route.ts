import { admin, json, requestUser } from "@/lib/server/ai";
import { notify } from "@/lib/server/push";

export const runtime = "nodejs";
export const maxDuration = 30;

// The app calls this right after something happens that the other person should hear about.
// The server checks it really happened (and that the caller is the one who did it) before
// notifying, so nobody can send fake notifications.
type Event = "friend_request" | "friend_accepted" | "partner_request" | "partner_accepted" | "outfit_for_you" | "friend_idea";

export async function POST(req: Request) {
  const me = await requestUser(req);
  if (!me) return json({ error: "Sign in first." }, 401);
  const { event, id } = (await req.json().catch(() => ({}))) as { event?: Event; id?: string };
  if (!event || !id || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Bad request" }, 400);

  const db = admin();
  const name = async (uid: string) => {
    const { data } = await db.from("profiles").select("display_name, username").eq("id", uid).maybeSingle();
    return (data?.display_name || data?.username || "Someone") as string;
  };

  try {
    if (event === "friend_request" || event === "friend_accepted" || event === "partner_request" || event === "partner_accepted") {
      const table = event.startsWith("friend") ? "friendships" : "partnerships";
      const { data: row } = await db.from(table).select("requester_id, addressee_id, status").eq("id", id).maybeSingle();
      if (!row) return json({ sent: 0 });
      const asking = event.endsWith("request");
      // a request: sent by its requester, still pending. An acceptance: by its addressee, now accepted.
      if (asking ? row.requester_id !== me.id || row.status !== "pending" : row.addressee_id !== me.id || row.status !== "accepted") {
        return json({ error: "Not allowed" }, 403);
      }
      const who = await name(me.id);
      const to = asking ? row.addressee_id : row.requester_id;
      const partner = table === "partnerships";
      const msg = asking
        ? { title: partner ? "Partner request" : "Friend request", body: partner ? `${who} wants to link with you as partners.` : `${who} sent you a friend request.`, url: "/friends" }
        : { title: partner ? "You're linked as partners" : "Friend request accepted", body: partner ? `${who} accepted. You can now see each other's closets and make outfits for each other.` : `${who} accepted your friend request.`, url: "/friends" };
      // A request notifies at most once a day per pair, so cancelling and re-sending a request
      // can't be used to flood someone with notifications. (Acceptances: once per request.)
      const day = new Date().toISOString().slice(0, 10);
      const once = asking ? `${event}:${me.id}:${to}:${day}` : `${event}:${id}`;
      return json({ sent: await notify([to], msg, once) });
    }

    if (event === "outfit_for_you") {
      const { data: o } = await db.from("outfits").select("owner_id, created_by, status, title").eq("id", id).maybeSingle();
      if (!o || o.created_by !== me.id || o.owner_id === me.id || o.status !== "suggested") return json({ error: "Not allowed" }, 403);
      const who = await name(me.id);
      return json({
        sent: await notify([o.owner_id], { title: "An outfit for you", body: `${who} put together an outfit for you${o.title ? `: ${o.title}` : ""}.`, url: "/outfits" }, `${event}:${id}`),
      });
    }
    if (event === "friend_idea") {
      const { data: o } = await db.from("outfits").select("owner_id, created_by, status, title").eq("id", id).maybeSingle();
      if (!o || o.created_by !== me.id || o.owner_id === me.id || o.status !== "idea") return json({ error: "Not allowed" }, 403);
      const who = await name(me.id);
      return json({
        sent: await notify([o.owner_id], { title: "An outfit idea", body: `${who} has an outfit idea for you${o.title ? `: ${o.title}` : ""}.`, url: "/outfits" }, `${event}:${id}`),
      });
    }
    return json({ error: "Unknown event" }, 400);
  } catch (err) {
    console.error(err);
    return json({ error: (err as Error).message }, 500);
  }
}
