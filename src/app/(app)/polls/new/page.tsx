"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { OutfitBoard } from "@/components/OutfitBoard";
import { Empty, ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { AVATAR_ENABLED, AvatarView, type OutfitAvatarOptions } from "@/features/avatar";
import { useAuth } from "@/lib/auth";
import { pollsApi } from "@/lib/polls";
import { supabase } from "@/lib/supabase";
import { displayPath, personName, type Item, type Outfit, type Profile } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { outfitImage } from "@/lib/widget";

// New "Help me choose" poll: a question, 2 or 3 of your outfits, who to ask, and when voting closes.

const QUESTIONS = ["Which one for tonight?", "Which one for the wedding?", "Which one for work tomorrow?", "Which one for Eid?"];
const CLOSES: { label: string; at: () => Date }[] = [
  { label: "In 1 hour", at: () => new Date(Date.now() + 3_600_000) },
  { label: "In 3 hours", at: () => new Date(Date.now() + 3 * 3_600_000) },
  { label: "Tonight", at: () => { const d = new Date(); d.setHours(22, 0, 0, 0); return d.getTime() - Date.now() < 30 * 60_000 ? new Date(Date.now() + 3 * 3_600_000) : d; } },
  { label: "Tomorrow", at: () => new Date(Date.now() + 24 * 3_600_000) },
];

export default function NewPollPage() {
  const { session } = useAuth();
  const uid = session!.user.id;
  const router = useRouter();
  const [outfits, setOutfits] = useState<Outfit[] | null>(null);
  const [items, setItems] = useState<Record<string, Item>>({});
  const [friends, setFriends] = useState<Profile[]>([]);
  const [question, setQuestion] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [asked, setAsked] = useState<string[]>([]);
  const [closes, setCloses] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const db = supabase();
    (async () => {
      const { data } = await db.from("outfits").select("*").eq("owner_id", uid).in("status", ["saved", "accepted"]).order("updated_at", { ascending: false }).limit(30);
      const list = (data ?? []) as Outfit[];
      const ids = [...new Set(list.flatMap((o) => o.layout.map((l) => l.item_id)))];
      const { data: its } = ids.length ? await db.from("items").select("*").in("id", ids) : { data: [] };
      setItems(Object.fromEntries(((its ?? []) as Item[]).map((i) => [i.id, i])));
      setOutfits(list.filter((o) => o.layout.length > 0));
      // friends and partner: the people who can be asked
      const [f, p] = await Promise.all([
        db.from("friendships").select("requester_id, addressee_id").eq("status", "accepted"),
        db.from("partnerships").select("requester_id, addressee_id").eq("status", "accepted"),
      ]);
      const pids = [...new Set([...(f.data ?? []), ...(p.data ?? [])].map((r) => (r.requester_id === uid ? r.addressee_id : r.requester_id) as string))];
      const { data: profs } = pids.length ? await db.from("profiles").select("*").in("id", pids) : { data: [] };
      const people = ((profs ?? []) as Profile[]).sort((a, b) => personName(a).localeCompare(personName(b)));
      setFriends(people);
      setAsked(people.map((x) => x.id)); // everyone, to start with
    })();
  }, [uid]);

  const paths = useMemo(() => (outfits ?? []).flatMap((o) => o.layout.map((l) => items[l.item_id]).filter(Boolean).map(displayPath)), [outfits, items]);
  const urls = useSignedUrls(paths);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 3 ? p : [...p, id]));
  const ready = question.trim() && picked.length >= 2 && asked.length > 0;

  const start = async () => {
    if (!ready || busy) return;
    setError(null);
    try {
      const chosen = picked.map((id) => outfits!.find((o) => o.id === id)!);
      const form = new FormData();
      for (let i = 0; i < chosen.length; i++) {
        setBusy(`Making picture ${i + 1} of ${chosen.length}…`);
        form.set(`image${i}`, await outfitImage(chosen[i], items), `${i}.png`);
      }
      setBusy("Asking your friends…");
      form.set("question", question.trim());
      form.set("closes", CLOSES[closes].at().toISOString());
      form.set("voters", JSON.stringify(asked));
      form.set("titles", JSON.stringify(chosen.map((o) => o.title)));
      form.set("outfits", JSON.stringify(chosen.map((o) => o.id)));
      const r = await pollsApi<{ id: string }>({ form });
      router.replace(`/polls/view?id=${r.id}`);
    } catch (e) { setError((e as Error).message); setBusy(null); }
  };

  if (!outfits) return <div className="mt-10"><Spinner /></div>;
  return (
    <div className="mx-auto max-w-2xl pb-28">
      <PageTitle>New poll</PageTitle>

      <section className="rounded-2xl bg-paper p-4">
        <label className="block">
          <span className="font-semibold">What are you asking?</span>
          <input className="field mt-2" value={question} maxLength={140} onChange={(e) => setQuestion(e.target.value)} placeholder="Which one for tonight…" />
        </label>
        <div className="mt-2 flex flex-wrap gap-2">
          {QUESTIONS.map((q) => <button key={q} className="chip" aria-pressed={question === q} onClick={() => setQuestion(q)}>{q}</button>)}
        </div>
      </section>

      <section className="mt-4 rounded-2xl bg-paper p-4">
        <h2 className="font-semibold">Pick 2 or 3 outfits <span className="font-normal text-mute">({picked.length} of 3)</span></h2>
        {outfits.length < 2 ? (
          <div className="mt-3"><Empty title="Save a few outfits first" body="You need at least 2 saved outfits to start a poll." href="/outfits/edit" cta="Make an outfit" /></div>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {outfits.map((o) => {
              const n = picked.indexOf(o.id);
              const pieces = o.layout.map((l) => items[l.item_id]).filter(Boolean);
              return (
                <button key={o.id} onClick={() => toggle(o.id)} aria-pressed={n >= 0}
                  className={`relative rounded-2xl p-1.5 text-left transition-shadow ${n >= 0 ? "shadow-[inset_0_0_0_3px_var(--color-cobalt)]" : "shadow-[inset_0_0_0_1px_var(--color-line)]"} ${n < 0 && picked.length >= 3 ? "opacity-50" : ""}`}>
                  <span className="stage grid aspect-[3/4] place-items-center overflow-hidden rounded-xl p-2">
                    {AVATAR_ENABLED && pieces.length ? (
                      <AvatarView compact className="max-h-full w-full" items={pieces} urls={urls} pathOf={displayPath} options={(o.avatar ?? {}) as OutfitAvatarOptions} wearer={o.owner_id} />
                    ) : (
                      <OutfitBoard layout={o.layout.filter((l) => items[l.item_id])} items={items} urls={urls} pathOf={displayPath} />
                    )}
                  </span>
                  <span className="mt-1.5 block truncate px-1 text-sm font-medium">{o.title}</span>
                  {n >= 0 && <span className="absolute right-3 top-3 grid h-7 w-7 place-items-center rounded-full bg-cobalt text-sm font-bold text-white" aria-hidden="true">{n + 1}</span>}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="mt-4 rounded-2xl bg-paper p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Who to ask</h2>
          {friends.length > 1 && (
            <button className="btn btn-ghost btn-sm" onClick={() => setAsked(asked.length === friends.length ? [] : friends.map((f) => f.id))}>
              {asked.length === friends.length ? "Nobody" : "Everyone"}
            </button>
          )}
        </div>
        {friends.length === 0 ? <p className="mt-2 text-sm text-mute">Add friends first (in Friends), then you can ask them.</p> : (
          <div className="mt-3 flex flex-wrap gap-2">
            {friends.map((f) => (
              <button key={f.id} className="chip" aria-pressed={asked.includes(f.id)}
                onClick={() => setAsked((a) => (a.includes(f.id) ? a.filter((x) => x !== f.id) : [...a, f.id]))}>{personName(f)}</button>
            ))}
          </div>
        )}
      </section>

      <section className="mt-4 rounded-2xl bg-paper p-4">
        <h2 className="font-semibold">Voting closes</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {CLOSES.map((c, i) => <button key={c.label} className="chip" aria-pressed={closes === i} onClick={() => setCloses(i)}>{c.label}</button>)}
        </div>
      </section>

      <ErrorNote>{error}</ErrorNote>
      <div className="sticky bottom-[calc(env(safe-area-inset-bottom,0px)+5.5rem)] mt-5 md:bottom-4">
        <button className="btn btn-primary w-full justify-center shadow-lg" disabled={!ready || Boolean(busy)} onClick={start}>
          {busy ?? (asked.length ? `Ask ${asked.length === 1 ? personName(friends.find((f) => f.id === asked[0])) : `${asked.length} friends`}` : "Pick who to ask")}
        </button>
      </div>
    </div>
  );
}
