"use client";

import { useState } from "react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { BUILD_OPTIONS, HAIR_OPTIONS, SKIN_TONES, defaultSettings, type AvatarSettings as Settings, type Gender } from "./config";
import { BodyShape, HairBack, HairFront } from "./Figure";
import { bodyFor } from "./geometry";

/** Card on the Me page: choose the avatar's gender, skin tone, hair and build. */
export function AvatarSettingsCard() {
  const { profile, refresh } = useAuth();
  const current = (profile as any)?.avatar as Settings | null | undefined;
  const [s, setS] = useState<Settings>(current ?? defaultSettings("female"));
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  if (!profile) return null;

  const set = (p: Partial<Settings>) => { setS((x) => ({ ...x, ...p })); setSaved(false); };
  const chooseGender = (g: Gender) => set({ ...defaultSettings(g), skin: s.skin, build: s.build });

  async function save() {
    setError("");
    const { error } = await supabase().from("profiles").update({ avatar: s }).eq("id", profile!.id);
    if (error) return setError(/avatar/.test(error.message) ? "Run the latest supabase/schema.sql first (it adds the avatar setting)." : error.message);
    await refresh();
    setSaved(true);
  }

  const bd = bodyFor(s);
  return (
    <section className="mt-5 rounded-2xl bg-paper p-5">
      <h2 className="font-bold">Your avatar</h2>
      <p className="mt-1 text-sm text-mute">Used to show outfits on you. Your partner sees outfits on your avatar too.</p>
      <div className="mt-4 grid grid-cols-[7rem_minmax(0,1fr)] gap-5">
        <svg viewBox="40 20 320 960" className="h-auto w-full rounded-xl bg-chalk/60" aria-hidden="true">
          <HairBack s={s} bd={bd} />
          <BodyShape s={s} bd={bd} id="avset" />
          <HairFront s={s} bd={bd} />
        </svg>
        <div className="space-y-4">
          <div>
            <span className="mb-1.5 block text-sm font-medium">Figure</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="chip" aria-pressed={s.gender === "male"} onClick={() => chooseGender("male")}>Male</button>
              <button type="button" className="chip" aria-pressed={s.gender === "female"} onClick={() => chooseGender("female")}>Female</button>
            </div>
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium">Skin tone</span>
            <div className="flex flex-wrap gap-2">
              {SKIN_TONES.map((c, i) => (
                <button key={c} type="button" aria-label={`Skin tone ${i + 1}`} aria-pressed={s.skin === i} onClick={() => set({ skin: i })}
                  className={`h-8 w-8 shrink-0 rounded-full ring-offset-2 ${s.skin === i ? "ring-2 ring-ink" : "ring-1 ring-black/10"}`} style={{ background: c }} />
              ))}
            </div>
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium">Hair</span>
            <div className="flex flex-wrap gap-2">
              {HAIR_OPTIONS.map((h) => <button key={h.id} type="button" className="chip" aria-pressed={s.hair === h.id} onClick={() => set({ hair: h.id })}>{h.label}</button>)}
            </div>
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium">Build</span>
            <div className="flex flex-wrap gap-2">
              {BUILD_OPTIONS.map((b) => <button key={b.id} type="button" className="chip" aria-pressed={s.build === b.id} onClick={() => set({ build: b.id })}>{b.label}</button>)}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-primary" onClick={save}>Save avatar</button>
            {saved && <span className="text-sm text-mute">Saved</span>}
          </div>
          {error && <p className="text-sm text-[#8a1c43]">{error}</p>}
        </div>
      </div>
    </section>
  );
}
