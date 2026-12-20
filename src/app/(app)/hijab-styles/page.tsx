"use client";

import { useEffect, useState } from "react";
import { HijabStyleSheet, NoPhoto } from "@/components/HijabStyleSheet";
import { ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { GOOD_FOR, type HijabStyle } from "@/lib/hijabSuggest";
import { myStyles } from "@/lib/hijabStyles";
import { useSignedUrls } from "@/lib/useSignedUrls";

// Me → Hijab styles: the ways you tie your hijab, with a photo and the steps. Only you see them.

export default function HijabStylesPage() {
  const { session } = useAuth();
  const [list, setList] = useState<HijabStyle[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<HijabStyle | "new" | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { myStyles().then(setList).catch((e) => setError((e as Error).message)); }, []);
  const urls = useSignedUrls((list ?? []).map((s) => s.photo_path));
  if (!session) return null;
  const label = (id: string) => GOOD_FOR.find((g) => g.id === id)?.label ?? id;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex items-start justify-between gap-3">
        <PageTitle>Hijab styles</PageTitle>
        {list && list.length > 0 && <button className="btn btn-primary btn-sm mt-1 shrink-0" onClick={() => setEditing("new")}>Add a style</button>}
      </div>
      <p className="-mt-2 text-mute">The ways you tie your hijab. Link one to an outfit when you plan it. Only you can see these.</p>
      <ErrorNote>{error}</ErrorNote>
      {!list && !error && <div className="mt-10"><Spinner /></div>}
      {list && list.length === 0 && (
        <div className="mt-6 rounded-2xl bg-paper p-6 text-center">
          <p className="font-semibold">No styles yet</p>
          <p className="mt-1 text-sm text-mute">Save how you tie a style you like, with a photo and the steps, so you remember it.</p>
          <button className="btn btn-primary mt-4" onClick={() => setEditing("new")}>Add a style</button>
        </div>
      )}
      <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {(list ?? []).map((s) => {
          const steps = s.steps.split("\n").map((x) => x.trim()).filter(Boolean);
          const isOpen = open === s.id;
          return (
            <li key={s.id} className={`rounded-2xl bg-paper p-2 ${isOpen ? "col-span-2 sm:col-span-3" : ""}`}>
              <div className={isOpen ? "sm:flex sm:gap-4" : ""}>
                <button type="button" className={`stage grid aspect-[4/5] place-items-center overflow-hidden rounded-xl ${isOpen ? "mx-auto w-full max-w-[15rem] sm:mx-0 sm:w-56 sm:shrink-0" : "w-full"}`}
                  onClick={() => setOpen(isOpen ? null : s.id)} aria-expanded={isOpen} aria-label={`${s.name}: ${isOpen ? "hide" : "show"} the steps`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {s.photo_path && urls[s.photo_path]
                    ? <img loading="lazy" decoding="async" src={urls[s.photo_path]} alt="" className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
                    : !s.photo_path && <NoPhoto />}
                </button>
                <div className="min-w-0 flex-1 px-1 pb-1 pt-2">
                  <p className="font-semibold [overflow-wrap:anywhere]">{s.name}</p>
                  <p className="text-xs text-mute">
                    {[s.good_for.map(label).join(", "), s.pins === null ? "" : s.pins === 0 ? "No pins" : `${s.pins}${s.pins >= 4 ? "+" : ""} pin${s.pins === 1 ? "" : "s"}`].filter(Boolean).join(". ")}
                  </p>
                  {!isOpen && <button className="btn btn-ghost btn-sm mt-2" onClick={() => setOpen(s.id)}>How to tie it</button>}
                  {isOpen && (
                    <>
                      {steps.length > 0 ? (
                        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm">{steps.map((st, k) => <li key={k} className="[overflow-wrap:anywhere]">{st}</li>)}</ol>
                      ) : <p className="mt-3 text-sm text-mute">No steps written down yet.</p>}
                      {s.fabrics.length > 0 && <p className="mt-3 text-xs text-mute">Works with {s.fabrics.join(", ").toLowerCase()}.</p>}
                      <div className="mt-3 flex gap-2">
                        <button className="btn btn-ghost btn-sm" onClick={() => setEditing(s)}>Edit</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => setOpen(null)}>Close</button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {editing && (
        <HijabStyleSheet uid={session.user.id} style={editing === "new" ? null : editing}
          photoUrl={editing !== "new" && editing.photo_path ? urls[editing.photo_path] : undefined}
          onClose={() => setEditing(null)}
          onSaved={(s) => setList((l) => (l?.some((x) => x.id === s.id) ? l.map((x) => (x.id === s.id ? s : x)) : [s, ...(l ?? [])]))}
          onDeleted={(id) => setList((l) => l?.filter((x) => x.id !== id) ?? l)} />
      )}
    </div>
  );
}
