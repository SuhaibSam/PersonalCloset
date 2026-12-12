"use client";

import { useEffect, useRef, useState } from "react";
import { ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { deviceInfo, LAST_PAGE } from "@/lib/errorReports";
import { supabase } from "@/lib/supabase";

// Me → Send feedback: tell the site owner about a problem or an idea, with a screenshot if
// it helps. Their replies show here (and come as a notification).

type Kind = "problem" | "idea" | "other";
type Sent = { id: number; kind: Kind; message: string; status: string; reply: string | null; replied_at: string | null; created_at: string };

const KINDS: { id: Kind; label: string; placeholder: string }[] = [
  { id: "problem", label: "A problem", placeholder: "What happened, and what did you expect? For example: “The hijab looks too big on my blue dress.”" },
  { id: "idea", label: "An idea", placeholder: "What would make HangTag better for you?" },
  { id: "other", label: "Other", placeholder: "Tell us anything." },
];

export default function FeedbackPage() {
  const { session } = useAuth();
  const [kind, setKind] = useState<Kind>("problem");
  const [message, setMessage] = useState("");
  const [shot, setShot] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent[] | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const load = () => {
    if (!session) return;
    supabase().from("feedback").select("id, kind, message, status, reply, replied_at, created_at")
      .eq("user_id", session.user.id).order("created_at", { ascending: false }).limit(30)
      .then(({ data }) => setSent((data ?? []) as Sent[]));
  };
  useEffect(load, [session]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot.url); }, [shot]);

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      const blob = await shrink(f);
      setShot({ blob, url: URL.createObjectURL(blob) });
    } catch { setError("Couldn't read that picture. Try another one."); }
  };

  const send = async () => {
    if (!message.trim() || busy) return;
    setBusy(true); setError(null); setDone(null);
    try {
      const { data } = await supabase().auth.getSession();
      const form = new FormData();
      form.set("kind", kind);
      form.set("message", message.trim());
      form.set("app", deviceInfo());
      try { form.set("page", sessionStorage.getItem(LAST_PAGE) ?? ""); } catch { /* no storage */ }
      if (shot) form.set("screenshot", shot.blob, "screenshot.jpg");
      const r = await fetch("/api/feedback", { method: "POST", headers: { authorization: `Bearer ${data.session?.access_token ?? ""}` }, body: form });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `Couldn't send it (${r.status}).`);
      setMessage(""); setShot(null);
      setDone(j.shotFailed ? "Sent, thank you! The screenshot didn't go through, but your message did." : "Sent, thank you! You'll get a notification when there's a reply.");
      load();
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  const current = KINDS.find((k) => k.id === kind)!;
  return (
    <div className="mx-auto max-w-xl">
      <PageTitle>Send feedback</PageTitle>
      <p className="-mt-2 text-mute">Found a problem, or have an idea? It goes straight to the person who runs HangTag.</p>

      <section className="mt-5 rounded-2xl bg-paper p-4">
        <div className="grid grid-cols-3 gap-1 rounded-full bg-chalk p-1" role="radiogroup" aria-label="What is it about?">
          {KINDS.map((k) => (
            <button key={k.id} role="radio" aria-checked={kind === k.id} onClick={() => setKind(k.id)}
              className={`rounded-full px-2 py-2 text-sm font-semibold leading-tight transition-colors ${kind === k.id ? "bg-ink text-on-ink" : "text-mute hover:text-ink"}`}>{k.label}</button>
          ))}
        </div>
        <textarea className="field mt-3 min-h-[8.5rem] resize-y" value={message} maxLength={2000}
          onChange={(e) => setMessage(e.target.value)} placeholder={current.placeholder} aria-label="Your message" />

        <div className="mt-3 flex flex-wrap items-center gap-3">
          {shot ? (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={shot.url} alt="Your screenshot" className="h-16 w-16 rounded-xl border border-line object-cover" />
              <button className="btn btn-ghost btn-sm" onClick={() => setShot(null)}>Remove screenshot</button>
            </div>
          ) : (
            <button className="btn btn-ghost btn-sm" onClick={() => file.current?.click()}>Add a screenshot</button>
          )}
          <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
        <p className="mt-3 text-xs text-mute">To help fix problems, the page you were on and your device ({deviceInfo() || "unknown"}) are sent with it.</p>

        <ErrorNote>{error}</ErrorNote>
        {done && <p className="mt-3 rounded-xl bg-ok-soft px-3 py-2 text-sm text-ink" role="status">{done}</p>}
        <button className="btn btn-primary mt-4 w-full justify-center" disabled={!message.trim() || busy} onClick={send}>
          {busy ? "Sending…" : "Send feedback"}
        </button>
      </section>

      {sent === null ? <div className="mt-8"><Spinner /></div> : sent.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-bold">What you&apos;ve sent</h2>
          <ul className="mt-3 space-y-3">
            {sent.map((f) => (
              <li key={f.id} className="rounded-2xl bg-paper p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-mute">
                  <span>{KINDS.find((k) => k.id === f.kind)?.label} · {new Date(f.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${f.reply || f.status === "done" ? "bg-ok-soft text-ink" : "bg-chalk text-mute"}`}>
                    {f.reply ? "Replied" : f.status === "done" ? "Sorted" : f.status === "seen" ? "Seen" : "Sent"}
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words">{f.message}</p>
                {f.reply && (
                  <div className="mt-3 rounded-xl bg-chalk px-3 py-2.5">
                    <p className="text-xs font-semibold text-mute">Reply</p>
                    <p className="mt-0.5 whitespace-pre-wrap break-words">{f.reply}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** A screenshot, made small enough to send quickly (longest side 1600px, JPEG). */
async function shrink(f: File): Promise<Blob> {
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no picture"))), "image/jpeg", 0.85));
}
