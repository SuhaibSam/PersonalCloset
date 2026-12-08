"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar, ErrorNote, PageTitle } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { personName } from "@/lib/types";

export default function SettingsPage() {
  const { profile, session, refresh } = useAuth();
  const router = useRouter();
  const [name, setName] = useState("");
  const [share, setShare] = useState(true);
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [stats, setStats] = useState<{ items: number; outfits: number } | null>(null);

  useEffect(() => {
    if (!profile) return;
    setName(profile.display_name);
    setShare(profile.share_with_friends);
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
    const { error } = await supabase().from("profiles").update({ display_name: name.trim(), share_with_friends: share }).eq("id", profile!.id);
    if (error) return setError(error.message);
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
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1" checked={share} onChange={(e) => setShare(e.target.checked)} />
          <span>
            <span className="block font-medium">Share my closet with friends</span>
            <span className="text-sm text-mute">Friends can browse your clothes. Your partner can always see them. Items marked “Only me” stay hidden from everyone.</span>
          </span>
        </label>
        <button className="btn btn-primary">Save profile</button>
      </form>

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
