"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AppUpdates } from "@/components/AppUpdates";
import { BackupCloset } from "@/components/BackupCloset";
import { BodyMeasurements } from "@/components/BodyMeasurements";
import { InviteFriends } from "@/components/InviteFriends";
import { Avatar, ErrorNote, PageTitle } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { stopPush } from "@/lib/push";
import { openGuide } from "@/components/Guide";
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
  const [stats, setStats] = useState<{ items: number; outfits: number } | null>(null);

  useEffect(() => {
    if (!profile) return;
    setName(profile.display_name);
    setUsername(profile.username);
    setShare(profile.share_with_friends);
    setIdeas(profile.friend_ideas !== false);
    setBody(bodyOf(profile.avatar));
    const db = supabase();
    Promise.all([
      db.from("items").select("id", { count: "exact", head: true }).eq("owner_id", profile.id),
      db.from("outfits").select("id", { count: "exact", head: true }).eq("owner_id", profile.id),
    ]).then(([a, b]) => setStats({ items: a.count ?? 0, outfits: b.count ?? 0 }));
  }, [profile]);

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
    await supabase().auth.signOut();
    router.replace("/");
  }

  return (
    <div className="max-w-xl">
      <PageTitle>Me</PageTitle>
      <div className="mb-8 flex items-center gap-4">
        <Avatar name={personName(profile)} size={56} />
        <div>
          <p className="text-xl font-bold">{personName(profile)}</p>
          <p className="text-mute">@{profile.username}, {session?.user.email}</p>
          {stats && <p className="text-sm text-mute">{stats.items} pieces in your closet, {stats.outfits} outfits</p>}
        </div>
      </div>

      <form onSubmit={saveProfile} className="space-y-4 rounded-2xl bg-paper p-5">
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
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1" checked={share} onChange={(e) => setShare(e.target.checked)} />
          <span>
            <span className="block font-medium">Share my closet with friends</span>
            <span className="text-sm text-mute">Friends can browse your clothes. Your partner can always see them. Items marked “Only me” stay hidden from everyone.</span>
          </span>
        </label>
        {profile.friend_ideas !== undefined && (
          <label className={`flex items-start gap-3 ${share ? "" : "opacity-50"}`}>
            <input type="checkbox" className="mt-1" checked={ideas && share} disabled={!share} onChange={(e) => setIdeas(e.target.checked)} />
            <span>
              <span className="block font-medium">Let friends suggest outfits</span>
              <span className="text-sm text-mute">Friends can put together outfit ideas from your shared clothes. You choose which ones to keep. Only your partner can plan outfits for a day.</span>
            </span>
          </label>
        )}
        <fieldset>
          <legend className="mb-1 block text-sm font-medium">Studio photos</legend>
          <p className="mb-2 text-sm text-mute">The shape AI uses for your clothes on the invisible mannequin, for pieces that aren&apos;t clearly cut for men or women.</p>
          <div className="flex flex-wrap gap-2">
            {([["women", "Women's shape"], ["men", "Men's shape"], ["", "Neutral"]] as const).map(([v, label]) => (
              <button type="button" key={v || "n"} className="chip" aria-pressed={body === v} onClick={() => setBody(v)}>{label}</button>
            ))}
          </div>
        </fieldset>
        <button className="btn btn-primary">Save profile</button>
      </form>

      <BodyMeasurements />
      {profile.can_invite && <InviteFriends />}
      <BackupCloset />
      <AppUpdates />
      <button onClick={openGuide} className="mt-5 flex w-full items-center justify-between rounded-2xl bg-paper p-5 text-left hover:shadow-[inset_0_0_0_1px_var(--color-line)]">
        <span><span className="block text-lg font-bold">How HangTag works</span><span className="text-sm text-mute">A one-minute tour of everything HangTag can do.</span></span>
        <span className="text-xl text-mute" aria-hidden="true">›</span>
      </button>
      <Link href="/stats" className="mt-5 flex items-center justify-between rounded-2xl bg-paper p-5 hover:shadow-[inset_0_0_0_1px_var(--color-line)]">
        <span><span className="block text-lg font-bold">Wear stats</span><span className="text-sm text-mute">Most worn, never worn, and what your closet is made of.</span></span>
        <span className="text-xl text-mute" aria-hidden="true">›</span>
      </Link>

      <form onSubmit={changePassword} className="mt-5 space-y-3 rounded-2xl bg-paper p-5">
        <label className="block">
          <span className="mb-1 block text-sm font-medium">New password</span>
          <input className="field" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button className="btn btn-ghost">Change password</button>
      </form>

      <div className="mt-4 space-y-2">
        <ErrorNote>{error}</ErrorNote>
        {msg && <p className="text-sm text-mute" role="status">{msg}</p>}
      </div>

      <button className="btn btn-ghost mt-6" onClick={signOut}>Log out</button>
    </div>
  );
}
