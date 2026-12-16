import { admin, json, requestUser } from "@/lib/server/ai";
import { notify } from "@/lib/server/push";
import { logServerError } from "@/lib/server/reports";
import { deleteFile, fileUrl, saveFile } from "@/lib/server/screenshots";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// "Help me choose": someone puts 2 or 3 of their outfits up, and the friends they pick vote.
// Only the person who asked and the friends they asked can see a poll. Votes are counted for
// everyone who was asked; who voted for what is shown only to the person who asked.
//   GET            → { mine, forMe }   (lists)
//   GET ?id=…      → one poll
//   POST (form)    → new poll: question, closes (ISO), voters (JSON ids), titles (JSON), outfits (JSON ids), image0..2
//   POST (JSON)    → { action: "vote", id, idx, note? } | { action: "close", id } | { action: "delete", id }

export type PollView = {
  id: string; question: string; closesAt: string; open: boolean; mine: boolean;
  owner: { id: string; name: string };
  options: { idx: number; title: string; image: string | null; count: number }[];
  asked: number; voted: number; myVote: number | null; myNote: string | null;
  votes?: { name: string; idx: number; note: string | null }[];   // only for the person who asked
};

const PER_DAY = 10, MAX_VOTERS = 30, MIN_MS = 10 * 60_000, MAX_MS = 7 * 86_400_000;
const MAX_IMAGE = 3 * 1024 * 1024;

type Poll = { id: string; owner_id: string; question: string; closes_at: string; created_at: string };

async function names(ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const { data } = await admin().from("profiles").select("id, display_name, username").in("id", ids);
  return new Map((data ?? []).map((p) => [p.id as string, ((p.display_name as string) || (p.username as string) || "Someone")]));
}

/** The polls, as the given person may see them. */
async function views(polls: Poll[], me: string): Promise<PollView[]> {
  if (!polls.length) return [];
  const db = admin(), ids = polls.map((p) => p.id);
  const [{ data: opts }, { data: voters }, { data: votes }] = await Promise.all([
    db.from("poll_options").select("*").in("poll_id", ids),
    db.from("poll_voters").select("poll_id, user_id").in("poll_id", ids),
    db.from("poll_votes").select("*").in("poll_id", ids),
  ]);
  const who = await names([...new Set([...polls.map((p) => p.owner_id), ...(votes ?? []).map((v) => v.voter_id as string)])]);
  const urls = new Map<string, string | null>();
  await Promise.all((opts ?? []).filter((o) => o.image).map(async (o) => urls.set(o.image as string, await fileUrl(o.image as string).catch(() => null))));
  return polls.map((p) => {
    const vs = (votes ?? []).filter((v) => v.poll_id === p.id);
    const mine = p.owner_id === me, own = vs.find((v) => v.voter_id === me);
    return {
      id: p.id, question: p.question, closesAt: p.closes_at, open: new Date(p.closes_at).getTime() > Date.now(), mine,
      owner: { id: p.owner_id, name: who.get(p.owner_id) ?? "Someone" },
      options: (opts ?? []).filter((o) => o.poll_id === p.id).sort((a, b) => a.idx - b.idx).map((o) => ({
        idx: o.idx as number, title: o.title as string, image: o.image ? urls.get(o.image as string) ?? null : null,
        count: vs.filter((v) => v.idx === o.idx).length,
      })),
      asked: (voters ?? []).filter((v) => v.poll_id === p.id).length, voted: vs.length,
      myVote: own ? (own.idx as number) : null, myNote: own ? (own.note as string | null) : null,
      ...(mine ? { votes: vs.map((v) => ({ name: who.get(v.voter_id as string) ?? "Someone", idx: v.idx as number, note: v.note as string | null })) } : {}),
    };
  });
}

/** May this person see the poll? (the one who asked, or someone they asked) */
async function access(id: string, me: string): Promise<Poll | null> {
  const db = admin();
  const { data: p } = await db.from("polls").select("*").eq("id", id).maybeSingle<Poll>();
  if (!p) return null;
  if (p.owner_id === me) return p;
  const { data: v } = await db.from("poll_voters").select("user_id").eq("poll_id", id).eq("user_id", me).maybeSingle();
  return v ? p : null;
}

/** Their accepted friends and partner: the only people they can ask. */
async function circle(me: string): Promise<Set<string>> {
  const db = admin();
  const [f, p] = await Promise.all([
    db.from("friendships").select("requester_id, addressee_id").eq("status", "accepted").or(`requester_id.eq.${me},addressee_id.eq.${me}`),
    db.from("partnerships").select("requester_id, addressee_id").eq("status", "accepted").or(`requester_id.eq.${me},addressee_id.eq.${me}`),
  ]);
  return new Set([...(f.data ?? []), ...(p.data ?? [])].map((r) => (r.requester_id === me ? r.addressee_id : r.requester_id) as string));
}

export async function GET(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  const db = admin();
  const id = new URL(req.url).searchParams.get("id");
  if (id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "That poll doesn't exist." }, 404);
    const p = await access(id, user.id);
    if (!p) return json({ error: "That poll doesn't exist, or it wasn't shared with you." }, 404);
    return json({ poll: (await views([p], user.id))[0] });
  }
  const { data: asked } = await db.from("poll_voters").select("poll_id").eq("user_id", user.id);
  const [{ data: mine }, { data: forMe }] = await Promise.all([
    db.from("polls").select("*").eq("owner_id", user.id).order("created_at", { ascending: false }).limit(20),
    (asked ?? []).length ? db.from("polls").select("*").in("id", (asked ?? []).map((a) => a.poll_id)).order("created_at", { ascending: false }).limit(30) : Promise.resolve({ data: [] }),
  ]);
  return json({ mine: await views((mine ?? []) as Poll[], user.id), forMe: await views((forMe ?? []) as Poll[], user.id) });
}

export async function POST(req: Request) {
  const user = await requestUser(req);
  if (!user) return json({ error: "Sign in first." }, 401);
  const db = admin();

  // ── a new poll
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) return json({ error: "Couldn't read that." }, 400);
    const question = String(form.get("question") ?? "").trim().slice(0, 140);
    const closes = new Date(String(form.get("closes") ?? ""));
    let voters: string[] = [], titles: string[] = [], outfits: (string | null)[] = [];
    try {
      voters = [...new Set(JSON.parse(String(form.get("voters") ?? "[]")) as string[])].filter((v) => typeof v === "string");
      titles = (JSON.parse(String(form.get("titles") ?? "[]")) as string[]).map((t) => String(t ?? "").trim().slice(0, 80));
      outfits = (JSON.parse(String(form.get("outfits") ?? "[]")) as (string | null)[]).map((o) => (typeof o === "string" && /^[0-9a-f-]{36}$/i.test(o) ? o : null));
    } catch { return json({ error: "Couldn't read that." }, 400); }
    const images = [0, 1, 2].map((i) => form.get(`image${i}`)).filter((f): f is File => f instanceof Blob && f.size > 0);

    if (!question) return json({ error: "Write a question, like “Which one for tonight?”" }, 400);
    if (images.length < 2 || images.length > 3 || images.length !== titles.length) return json({ error: "Pick 2 or 3 outfits." }, 400);
    if (images.some((f) => f.size > MAX_IMAGE || !["image/png", "image/jpeg", "image/webp"].includes(f.type))) return json({ error: "One of the pictures couldn't be used. Try again." }, 400);
    const ms = closes.getTime() - Date.now();
    if (!Number.isFinite(ms) || ms < MIN_MS - 60_000 || ms > MAX_MS + 60_000) return json({ error: "Pick when voting closes: between 10 minutes and a week from now." }, 400);
    if (!voters.length) return json({ error: "Pick at least one friend to ask." }, 400);
    if (voters.length > MAX_VOTERS) return json({ error: `You can ask up to ${MAX_VOTERS} people.` }, 400);
    const mine = await circle(user.id);
    if (voters.some((v) => !mine.has(v))) return json({ error: "You can only ask your friends and partner." }, 403);
    if (outfits.some((o) => o)) {
      const { data: own } = await db.from("outfits").select("id").eq("owner_id", user.id).is("deleted_at", null).in("id", outfits.filter(Boolean) as string[]);
      const ok = new Set((own ?? []).map((o) => o.id));
      outfits = outfits.map((o) => (o && ok.has(o) ? o : null));
    }
    const since = new Date(Date.now() - 86_400_000).toISOString();
    const { count } = await db.from("polls").select("id", { count: "exact", head: true }).eq("owner_id", user.id).gte("created_at", since);
    if ((count ?? 0) >= PER_DAY) return json({ error: "That's a lot of polls for one day. Try again tomorrow." }, 429);

    const { data: poll, error } = await db.from("polls").insert({ owner_id: user.id, question, closes_at: closes.toISOString() }).select("*").single<Poll>();
    if (error || !poll) return json({ error: `Couldn't start the poll: ${error?.message ?? "unknown"}` }, 500);
    try {
      const stored = await Promise.all(images.map((f, i) => saveFile(`${user.id}/polls/${poll.id}/${i}.${f.type === "image/png" ? "png" : f.type === "image/webp" ? "webp" : "jpg"}`, f, f.type)));
      const opt = await db.from("poll_options").insert(stored.map((image, i) => ({ poll_id: poll.id, idx: i, title: titles[i] || `Outfit ${i + 1}`, outfit_id: outfits[i] ?? null, image })));
      if (opt.error) throw new Error(opt.error.message);
      const who = await db.from("poll_voters").insert(voters.map((v) => ({ poll_id: poll.id, user_id: v })));
      if (who.error) throw new Error(who.error.message);
    } catch (e) {
      await db.from("polls").delete().eq("id", poll.id);
      await logServerError("New poll", e);
      return json({ error: `Couldn't start the poll: ${(e as Error).message}` }, 500);
    }
    const me = (await names([user.id])).get(user.id) ?? "A friend";
    await notify(voters, { title: `${me} needs your help choosing`, body: question, url: `/polls/view?id=${poll.id}` }, `poll:${poll.id}`)
      .catch((e) => logServerError("Poll notification", e));
    return json({ ok: true, id: poll.id });
  }

  // ── vote, close, delete
  const b = await req.json().catch(() => ({})) as { action?: string; id?: string; idx?: number; note?: string };
  if (typeof b.id !== "string" || !/^[0-9a-f-]{36}$/i.test(b.id)) return json({ error: "That poll doesn't exist." }, 404);
  const p = await access(b.id, user.id);
  if (!p) return json({ error: "That poll doesn't exist, or it wasn't shared with you." }, 404);

  if (b.action === "vote") {
    if (p.owner_id === user.id) return json({ error: "Your friends vote on your polls." }, 400);
    if (new Date(p.closes_at).getTime() <= Date.now()) return json({ error: "Voting has closed." }, 400);
    const { data: opt } = await db.from("poll_options").select("idx").eq("poll_id", p.id).eq("idx", b.idx ?? -1).maybeSingle();
    if (!opt) return json({ error: "Pick one of the outfits." }, 400);
    const note = typeof b.note === "string" && b.note.trim() ? b.note.trim().slice(0, 140) : null;
    const { error } = await db.from("poll_votes").upsert({ poll_id: p.id, voter_id: user.id, idx: b.idx, note, created_at: new Date().toISOString() });
    if (error) return json({ error: `Couldn't save your vote: ${error.message}` }, 500);
    const me = (await names([user.id])).get(user.id) ?? "A friend";
    await notify([p.owner_id], { title: `${me} voted`, body: note ? `“${note}”` : p.question, url: `/polls/view?id=${p.id}` }, `poll-vote:${p.id}:${user.id}`).catch(() => 0);
    return json({ ok: true, poll: (await views([p], user.id))[0] });
  }

  if (p.owner_id !== user.id) return json({ error: "Only the person who asked can do that." }, 403);
  if (b.action === "close") {
    const { error } = await db.from("polls").update({ closes_at: new Date().toISOString() }).eq("id", p.id);
    if (error) return json({ error: `Couldn't close it: ${error.message}` }, 500);
    return json({ ok: true });
  }
  if (b.action === "delete") {
    const { data: opts } = await db.from("poll_options").select("image").eq("poll_id", p.id);
    const { error } = await db.from("polls").delete().eq("id", p.id);
    if (error) return json({ error: `Couldn't delete it: ${error.message}` }, 500);
    await Promise.all((opts ?? []).filter((o) => o.image).map((o) => deleteFile(o.image as string).catch(() => undefined)));
    return json({ ok: true });
  }
  return json({ error: "Unknown action." }, 400);
}
