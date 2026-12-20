"use client";

import { available } from "@/lib/seasons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { slotFor } from "@/components/OutfitBoard";
import { ShareLookButton } from "@/components/ShareLookButton";
import { ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { aiToday, AiError, type TodayOutfit } from "@/lib/ai";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { bodyOf, displayPath, type Item, type LayoutEntry } from "@/lib/types";
import { useSignedUrls } from "@/lib/useSignedUrls";
import { markWorn } from "@/lib/wear";
import { findCity, locate, savedCity, weatherAt, weatherText, type Weather } from "@/lib/weather";
import { AVATAR_ENABLED, AvatarView } from "@/features/avatar"; // avatar add-on
import { OutfitBoard } from "@/components/OutfitBoard";
import { tell } from "@/components/Ask";
import { rememberWear } from "@/lib/events";
import { SeasonCard } from "@/components/SeasonCard";
import { WrappedCard } from "@/components/WrappedCard";
import { PrepCard } from "@/components/PrepCard";

const OCCASIONS = ["Anything", "Work", "Casual", "Going out", "Formal", "Sport"];

export default function TodayPage() {
  const { session, profile } = useAuth();
  const uid = session!.user.id;
  const [items, setItems] = useState<Item[] | null>(null);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [wState, setWState] = useState<"locating" | "ok" | "ask">("locating");
  const [city, setCity] = useState("");
  const [occasion, setOccasion] = useState("Anything");
  const [note, setNote] = useState("");
  const [ideas, setIdeas] = useState<TodayOutfit[]>([]);
  const [seen, setSeen] = useState<string[][]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    supabase().from("items").select("*").eq("owner_id", uid).then(({ data }) => setItems((data ?? []) as Item[]));
  }, [uid]);

  // Weather: the phone's location, or the city typed last time
  useEffect(() => {
    (async () => {
      try {
        const here = await locate();
        if (here) { setWeather(await weatherAt(here.lat, here.lon)); setWState("ok"); return; }
        const c = savedCity();
        if (c) {
          setCity(c);
          const found = await findCity(c);
          if (found) { setWeather(await weatherAt(found.lat, found.lon, found.place)); setWState("ok"); return; }
        }
      } catch { /* fall through */ }
      setWState("ask");
    })();
  }, []);

  async function applyCity(e: React.FormEvent) {
    e.preventDefault();
    if (!city.trim()) return;
    setWState("locating");
    try {
      const found = await findCity(city.trim());
      if (!found) { setWState("ask"); return setError(`Couldn't find “${city}”. Try a bigger city nearby.`); }
      setError("");
      setWeather(await weatherAt(found.lat, found.lon, found.place));
      setWState("ok");
    } catch { setWState("ask"); }
  }

  const byId = useMemo(() => Object.fromEntries((items ?? []).map((i) => [i.id, i])), [items]);

  async function suggest(again = false) {
    if (!items || !session) return;
    setBusy(true); setError("");
    const avoid = again ? [...seen, ...ideas.map((o) => o.item_ids)] : seen;
    try {
      const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
      // pieces in the wash or in storage are skipped
      const list = items.filter(available).map((i) => ({
        id: i.id, name: i.name, category: i.category, color: i.color, formality: i.formality, seasons: i.seasons, tags: i.tags,
        material: i.material, last_worn: i.last_worn, wear_count: i.wear_count, favorite: i.favorite,
      }));
      const out = await aiToday({
        items: list, today, occasion, note: note.trim() || undefined, body: bodyOf(profile?.avatar),
        weather: weather ? weatherText(weather) : "unknown (no location)",
        avoid: avoid.map((ids) => ids.map((id) => byId[id]?.name ?? id)),
      }, session.access_token);
      if (!out.length) setError("No outfit ideas came back. Try again, or pick a different occasion.");
      setSeen(avoid);
      setIdeas(out);
    } catch (e) {
      setError(e instanceof AiError && e.code === "budget" ? "This month's AI budget is used up, so outfit ideas are paused until next month." : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!items) return <Spinner label="Opening your closet…" />;

  return (
    <div className="max-w-3xl">
      <PageTitle>What should I wear today?</PageTitle>
      <WrappedCard uid={uid} />
      <PrepCard uid={uid} items={items} />
      <SeasonCard items={items} uid={uid} onChange={(ids, storedAt) => setItems((l) => l?.map((i) => (ids.includes(i.id) ? { ...i, stored_at: storedAt } : i)) ?? l)} />

      <section className="rounded-2xl bg-paper p-5">
        {wState === "locating" && <Spinner label="Checking today's weather…" />}
        {wState === "ok" && weather && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="text-4xl" aria-hidden="true">{weather.icon}</span>
            <div>
              <p className="font-display text-3xl font-extrabold">{weather.now}°C</p>
              <p className="text-sm text-mute">{weather.label}{weather.place ? `, ${weather.place}` : ""}</p>
            </div>
            <p className="text-sm text-mute">
              Feels like {weather.feels}°, high {weather.high}°, low {weather.low}°<br />
              {weather.rain}% chance of rain, humidity {weather.humidity}%
            </p>
            <button className="chip ml-auto" onClick={() => { setWState("ask"); setWeather(null); }}>Change place</button>
          </div>
        )}
        {wState === "ask" && (
          <form onSubmit={applyCity} className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1">
              <span className="mb-1 block text-sm font-medium">Your city</span>
              <input className="field" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Dubai…" />
            </label>
            <button className="btn btn-ghost">Check weather</button>
            <p className="w-full text-xs text-mute">Location is off, so tell us where you are. Or skip this, and outfits are picked without the weather.</p>
          </form>
        )}

        <div className="mt-5">
          <p className="mb-2 text-sm font-medium" id="today-for">What&apos;s today for?</p>
          <div className="-mx-1 flex flex-wrap gap-2 px-1">
            {OCCASIONS.map((o) => (
              <button key={o} className="chip" aria-pressed={occasion === o} onClick={() => setOccasion(o)}>{o}</button>
            ))}
          </div>
          <input className="field mt-3" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200}
            aria-label="Anything else about today" name="todayNote" autoComplete="off"
            placeholder="Anything else? e.g. dinner out, lots of walking…" />
        </div>

        <button className="btn btn-primary mt-5 w-full !py-3 sm:w-auto" onClick={() => suggest(false)} disabled={busy || wState === "locating" || items.length < 2}>
          {busy ? "Picking outfits…" : ideas.length ? "Pick again" : "Suggest outfits"}
        </button>
        {items.length < 2 && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-mute">
            <p className="min-w-0 flex-1">Add a few clothes to your closet first.</p>
            <Link className="btn btn-ghost btn-sm" href="/add">Add clothes</Link>
          </div>
        )}
        {items.some((i) => i.in_wash_since) && (
          <p className="mt-2 text-sm text-mute">
            {(() => { const n = items.filter((i) => i.in_wash_since).length; return `${n} ${n === 1 ? "piece is" : "pieces are"} in the wash, so ${n === 1 ? "it's" : "they're"} left out.`; })()}
          </p>
        )}
        <ErrorNote>{error}</ErrorNote>
      </section>

      {busy && !ideas.length && <div className="mt-8"><Spinner label="Going through your closet…" /></div>}

      {ideas.length > 0 && (
        <>
          <div className="mt-8 grid gap-5 sm:grid-cols-2">
            {ideas.map((o, k) => <Idea key={o.item_ids.join() + k} idea={o} byId={byId} occasion={occasion} uid={uid} />)}
          </div>
          <button className="btn btn-ghost mt-6" onClick={() => suggest(true)} disabled={busy}>{busy ? "Picking…" : "Show me different ones"}</button>
        </>
      )}
    </div>
  );
}

function Idea({ idea, byId, occasion, uid }: { idea: TodayOutfit; byId: Record<string, Item>; occasion: string; uid: string }) {
  const router = useRouter();
  const pieces = idea.item_ids.map((id) => byId[id]).filter(Boolean);
  const urls = useSignedUrls(pieces.map(displayPath));
  const look = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"" | "saving" | "saved" | "wearing">("");

  const layout = pieces.reduce<LayoutEntry[]>((acc, it) => [...acc, slotFor(it.category, acc, it.id)], []);

  async function save(wear: boolean) {
    setState("saving");
    const db = supabase();
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const { data: saved, error } = await db.from("outfits").insert({
      owner_id: uid, created_by: uid, title: idea.title, occasion: occasion === "Anything" ? "" : occasion,
      note: idea.why, planned_for: date, layout, status: "saved",
    }).select("id").single();
    if (error) { setState(""); await tell(error.message); return; }
    if (wear) {
      await markWorn(pieces.map((p) => p.id)).catch(() => {});
      await rememberWear({ id: saved?.id, title: idea.title, item_ids: pieces.map((p) => p.id) }, date).catch(() => {});
      setState("wearing");
      setTimeout(() => router.push("/outfits"), 900);
    } else setState("saved");
  }

  return (
    <article className="rounded-2xl bg-paper p-3">
      <div ref={look} className="stage grid aspect-[3/4] place-items-center rounded-2xl p-3">
        {AVATAR_ENABLED
          ? <AvatarView compact className="max-h-full w-full" items={pieces} urls={urls} pathOf={displayPath} options={{}} wearer={uid} />
          : <OutfitBoard layout={layout} items={byId} urls={urls} pathOf={displayPath} />}
      </div>
      <div className="px-1 pt-3">
        <h3 className="font-display text-lg font-bold leading-tight">{idea.title}</h3>
        <p className="mt-1 text-sm text-mute">{idea.why}</p>
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {pieces.map((p) => <li key={p.id}><Link href={`/item/${p.id}`} className="chip !py-1 text-xs">{p.name}</Link></li>)}
        </ul>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn btn-primary !py-1.5 text-sm" onClick={() => save(true)} disabled={!!state}>
            {state === "wearing" ? "Have a good day" : "Wear this today"}
          </button>
          <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => save(false)} disabled={!!state}>
            {state === "saved" ? "Saved to Outfits" : "Save"}
          </button>
          {AVATAR_ENABLED && <ShareLookButton target={look} title={idea.title} subtitle="Today's outfit" />}
        </div>
      </div>
    </article>
  );
}
