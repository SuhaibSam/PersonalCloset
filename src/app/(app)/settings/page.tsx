"use client";

import { clearOfflineCopies } from "@/lib/offline";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AppUpdates } from "@/components/AppUpdates";
import { BackupCloset } from "@/components/BackupCloset";
import { RestoreCloset } from "@/components/RestoreCloset";
import { DriveBackup } from "@/components/DriveBackup";
import { BodyMeasurements } from "@/components/BodyMeasurements";
import { Appearance } from "@/components/Appearance";
import { Avatar, ErrorNote, PageTitle, Panel, RowLink, SwitchRow } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { stopPush } from "@/lib/push";
import { updateWidget } from "@/lib/widget";
import { openGuide } from "@/components/Guide";
import { openWhatsNew } from "@/lib/whatsNew";
import { bodyOf, personName } from "@/lib/types";

export default function SettingsPage() {
  const { profile, session, refresh } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [share, setShare] = useState(true);
  const [ideas, setIdeas] = useState(true);
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState(false);
  const [stats, setStats] = useState<{ items: number; outfits: number } | null>(null);

  useEffect(() => {
    if (!profile) return;
    setName(profile.display_name ?? "");
    setUsername(profile.username ?? "");
    setShare(profile.share_with_friends !== false);
    setIdeas(profile.friend_ideas !== false);
    setBody(bodyOf(profile.avatar));
    const db = supabase();
    Promise.all([
      db.from("items").select("id", { count: "exact", head: true }).eq("owner_id", profile.id),
      db.from("outfits").select("id", { count: "exact", head: true }).eq("owner_id", profile.id),
    ]).then(([a, b]) => setStats({ items: a.count ?? 0, outfits: b.count ?? 0 }));
  }, [profile]);

  // older notifications pointed at the health check here: it's in the admin dashboard now
  useEffect(() => {
    if (profile?.can_invite && new URLSearchParams(location.search).get("health") === "1") router.replace("/admin");
  }, [profile?.can_invite, router]);

  if (!profile) return null;

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setMsg("");
    const u = username.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(u)) return setError("Usernames use 3–24 lowercase letters, numbers or underscores.");
    const avatar = { ...(profile!.avatar ?? {}), body: body || undefined };
    const { error } = await supabase().from("profiles").update({ display_name: name.trim(), username: u, share_with_friends: share, avatar, ...(profile!.friend_ideas === undefined ? {} : { friend_ideas: ideas }) }).eq("id", profile!.id);
    if (error) return setError(error.code === "23505" ? `@${u} is taken. Try another one.` : error.message);
    await refresh();
    setMsg("Profile saved.");
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setError(""); setMsg("");
    if (password.length < 8) return setError("Use at least 8 characters.");
    const { error } = await supabase().auth.updateUser({ password });
    if (error) return setError(error.message);
    setPassword("");
    setMsg("Password changed.");
  }

  async function signOut() {
    await stopPush();
    await clearOfflineCopies();
    await supabase().auth.signOut();
    await updateWidget(true); // the widget shows nothing once you're signed out
    router.replace("/");
  }

  // switches save straight away
  async function savePref(patch: Record<string, unknown>) {
    setError(""); setMsg("");
    const { error } = await supabase().from("profiles").update(patch).eq("id", profile!.id);
    if (error) return setError(error.message);
    await refresh();
  }
  const setShareNow = (v: boolean) => { setShare(v); savePref({ share_with_friends: v }); };
  const setIdeasNow = (v: boolean) => { setIdeas(v); savePref({ friend_ideas: v }); };
  const setBodyNow = (v: string) => { setBody(v); savePref({ avatar: { ...(profile!.avatar ?? {}), body: v || undefined } }); };
  const openApp = typeof window !== "undefined" && location.hash === "#app";
  // from a notification or back from Google: open the right row
  const query = typeof window !== "undefined" ? new URLSearchParams(location.search) : null;
  const openBackup = Boolean(query?.get("drive")) || (typeof window !== "undefined" && location.hash === "#backup");

  return (
    <div className="max-w-xl">
      <PageTitle>Me</PageTitle>

      {/* who you are */}
      <section className="rounded-2xl bg-paper p-4">
        <div className="flex items-center gap-4">
          <Avatar name={personName(profile)} size={56} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xl font-bold">{personName(profile)}</p>
            <p className="truncate text-sm text-mute">@{profile.username}</p>
            {stats && <p className="text-sm text-mute">{stats.items} pieces, {stats.outfits} outfits</p>}
          </div>
          <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => setEditing(!editing)} aria-expanded={editing}>{editing ? "Close" : "Edit"}</button>
        </div>
        {editing && (
          <form onSubmit={async (e) => { await saveProfile(e); setEditing(false); }} className="mt-4 space-y-3 border-t border-line/70 pt-4">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Display name</span>
              <input className="field" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Username</span>
              <div className="flex items-center gap-1">
                <span className="text-mute">@</span>
                <input className="field" value={username} maxLength={24} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} />
              </div>
            </label>
            <p className="text-xs text-mute">{session?.user.email}</p>
            <button className="btn btn-primary">Save</button>
          </form>
        )}
      </section>

      {profile.can_invite && (
        <Link href="/admin" className="mt-4 flex items-center gap-4 rounded-2xl bg-ink p-4 text-on-ink transition-opacity hover:opacity-90">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-on-ink/10" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" />
            </svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Admin dashboard</span>
            <span className="block text-sm opacity-75">People, feedback, problems, AI budget, invites and setup</span>
          </span>
          <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 opacity-70" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </Link>
      )}

      {/* sharing */}
      <section className="mt-4 rounded-2xl bg-paper px-4 py-1">
        <SwitchRow title="Share my closet with friends" hint="Your partner can always see it. “Only me” pieces stay hidden." checked={share} onChange={setShareNow} />
        {profile.friend_ideas !== undefined && (
          <div className="border-t border-line/70">
            <SwitchRow title="Let friends suggest outfits" hint="Ideas from your shared clothes. You choose which to keep." checked={ideas && share} disabled={!share} onChange={setIdeasNow} />
          </div>
        )}
      </section>

      {/* studio photos */}
      <section className="mt-4 rounded-2xl bg-paper p-4">
        <p className="font-semibold">Men&apos;s or women&apos;s clothes</p>
        <p className="mb-3 text-sm text-mute">Used for studio photos and for suggestions like Closet gaps. Neutral works it out from your closet.</p>
        <div role="radiogroup" aria-label="Men's or women's clothes" className="grid grid-cols-3 rounded-full bg-chalk p-1">
          {([["women", "Women's"], ["men", "Men's"], ["", "Neutral"]] as const).map(([v, label]) => (
            <button key={v || "n"} type="button" role="radio" aria-checked={body === v} onClick={() => setBodyNow(v)}
              className={`rounded-full px-2 py-2 text-sm font-semibold transition-colors ${body === v ? "bg-ink text-on-ink" : "text-mute hover:text-ink"}`}>{label}</button>
          ))}
        </div>
      </section>

      <Appearance />

      {(error || msg) && (
        <div className="mt-3">
          <ErrorNote>{error}</ErrorNote>
          {msg && <p className="text-sm text-mute" role="status">{msg}</p>}
        </div>
      )}

      {/* everything else, one row each */}
      <section className="mt-4 rounded-2xl bg-paper px-4">
        <Panel title="Your measurements" hint="Optional. Makes the mannequin your shape.">
          <BodyMeasurements bare />
        </Panel>
        <RowLink title="Wear stats" hint="Most worn, never worn, and more." href="/stats" />
        <RowLink title="HangTag Wrapped" hint="Your year in clothes: most worn, top colours and your style." href="/wrapped" />
        <RowLink title="Closet gaps" hint="What's missing, worked out from what you own." href="/gaps" />
        <RowLink title="Tailor and repairs" hint="Pieces being fixed, and when to pick them up." href="/repairs" />
        {bodyOf(profile?.avatar) !== "men" && <RowLink title="Hijab styles" hint="The ways you tie your hijab, with photos and steps." href="/hijab-styles" />}
        <RowLink title="Lookbook" hint="Your mirror photos of outfits you wore. Only you see them." href="/lookbook" />
        <RowLink title="Clear out" hint="Let go of pieces you don't wear." href="/clearout" />
        <RowLink title="Recently deleted" hint="Bring back pieces and outfits deleted in the last 30 days." href="/bin" />
        <RowLink title="Send feedback" hint="Report a problem or share an idea." href="/feedback" />
        <RowLink title="What's new" hint="What's changed in the latest updates." onClick={openWhatsNew} />
        <RowLink title="How HangTag works" hint="A short tour of everything HangTag does." onClick={openGuide} />
      </section>

      <section className="mt-4 rounded-2xl bg-paper px-4">
        <Panel title="HangTag app" hint="Updates and notifications." open={openApp}>
          <AppUpdates bare />
        </Panel>
        <Panel title="Back up and restore" hint="Download your clothes and outfits, or put a backup back." open={openBackup}>
          <BackupCloset bare />
          <DriveBackup />
          <RestoreCloset />
        </Panel>
        <Panel title="Change password">
          <form onSubmit={changePassword} className="space-y-3">
            <input className="field" type="password" autoComplete="new-password" placeholder="New password (8 or more characters)…" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="New password" />
            <button className="btn btn-ghost">Change password</button>
          </form>
        </Panel>
      </section>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <button className="btn btn-ghost" onClick={signOut}>Log out</button>
        {!profile.can_invite && <Link href="/account/delete" className="btn btn-ghost btn-sm text-err">Delete my account</Link>}
      </div>
    </div>
  );
}
