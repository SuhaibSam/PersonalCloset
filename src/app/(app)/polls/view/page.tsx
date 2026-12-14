"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { pollsApi, timeLeft, type PollView } from "@/lib/polls";

// One poll: vote (friends), or watch the votes come in (the person who asked).

export default function PollPage() {
  return <Suspense fallback={<div className="mt-10"><Spinner /></div>}><Poll /></Suspense>;
}

function Poll() {
  const id = useSearchParams().get("id") ?? "";
  const router = useRouter();
  const [poll, setPoll] = useState<PollView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const [big, setBig] = useState<string | null>(null);

  const load = useCallback(() => {
    pollsApi<{ poll: PollView }>({ query: `?id=${encodeURIComponent(id)}` })
      .then(({ poll }) => { setPoll(poll); setError(null); })
      .catch((e) => setError((e as Error).message));
  }, [id]);
  useEffect(() => { load(); }, [load]);
  // while voting is open, the counts keep up by themselves
  useEffect(() => {
    if (!poll?.open) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 15_000);
    return () => clearInterval(t);
  }, [poll?.open, load]);
  useEffect(() => { if (poll && choice === null && poll.myVote !== null) { setChoice(poll.myVote); setNote(poll.myNote ?? ""); } }, [poll, choice]);

  const act = async (json: Record<string, unknown>, after?: () => void) => {
    setBusy(true); setError(null);
    try { const r = await pollsApi<{ poll?: PollView }>({ json: { id, ...json } }); if (r.poll) setPoll(r.poll); after?.(); }
    catch (e) { setError((e as Error).message); }
    setBusy(false);
  };

  if (!poll) return error ? <div className="mx-auto max-w-xl"><PageTitle>Help me choose</PageTitle><ErrorNote>{error}</ErrorNote></div> : <div className="mt-10"><Spinner /></div>;

  const voting = !poll.mine && poll.open;
  const showCounts = poll.mine || poll.myVote !== null || !poll.open;
  const most = Math.max(1, ...poll.options.map((o) => o.count));
  const lead = poll.options.filter((o) => o.count === most && o.count > 0);

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle>{poll.question}</PageTitle>
      <p className="-mt-2 text-mute">
        {poll.mine ? "Your poll" : `${poll.owner.name} asked`}, {poll.open ? timeLeft(poll.closesAt).toLowerCase() : "voting closed"}. {poll.voted} of {poll.asked} voted.
      </p>
      {!poll.open && lead.length === 1 && <p className="mt-3 rounded-xl bg-ok-soft px-4 py-3 font-semibold">“{lead[0].title}” won with {lead[0].count} vote{lead[0].count === 1 ? "" : "s"}.</p>}
      {!poll.open && lead.length > 1 && <p className="mt-3 rounded-xl bg-chalk px-4 py-3 font-semibold">It&apos;s a tie.</p>}

      <div className={`mt-5 grid gap-3 ${poll.options.length === 3 ? "grid-cols-3" : "grid-cols-2"}`} role={voting ? "radiogroup" : undefined} aria-label={voting ? "Your vote" : undefined}>
        {poll.options.map((o) => {
          const on = choice === o.idx;
          return (
            <div key={o.idx} className={`rounded-2xl bg-paper p-1.5 transition-shadow ${on ? "shadow-[inset_0_0_0_3px_var(--color-cobalt)]" : ""}`}>
              <button className="stage block aspect-[3/4] w-full overflow-hidden rounded-xl" onClick={() => (voting ? setChoice(o.idx) : o.image && setBig(o.image))}
                role={voting ? "radio" : undefined} aria-checked={voting ? on : undefined} aria-label={voting ? `Vote for ${o.title}` : `Show ${o.title} bigger`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {o.image && <img src={o.image} alt="" className="h-full w-full object-contain" />}
              </button>
              <div className="px-1.5 pb-1 pt-2">
                <p className="truncate text-sm font-semibold">{o.title}</p>
                {showCounts && (
                  <>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-chalk"><div className="h-full rounded-full bg-cobalt" style={{ width: `${poll.voted ? (o.count / poll.voted) * 100 : 0}%` }} /></div>
                    <p className="mt-1 text-xs text-mute">{o.count} vote{o.count === 1 ? "" : "s"}{poll.myVote === o.idx ? ", including yours" : ""}</p>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <ErrorNote>{error}</ErrorNote>

      {voting && (
        <section className="mt-5 rounded-2xl bg-paper p-4">
          <label className="block">
            <span className="text-sm font-medium">Say why (optional)</span>
            <input className="field mt-1.5" value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} placeholder="The colour suits you!" />
          </label>
          <button className="btn btn-primary mt-3 w-full justify-center" disabled={choice === null || busy} onClick={() => act({ action: "vote", idx: choice, note })}>
            {busy ? "Saving…" : poll.myVote === null ? (choice === null ? "Tap the one you like" : "Vote") : "Change my vote"}
          </button>
          {poll.myVote !== null && <p className="mt-2 text-center text-sm text-mute" role="status">Your vote is in. You can change it until voting closes.</p>}
        </section>
      )}

      {poll.mine && (
        <section className="mt-5 rounded-2xl bg-paper p-4">
          <h2 className="font-semibold">Votes</h2>
          {(poll.votes ?? []).length === 0 ? <p className="mt-1 text-sm text-mute">No votes yet. Your friends got a notification.</p> : (
            <ul className="mt-2 divide-y divide-line/70">
              {poll.votes!.map((v) => (
                <li key={v.name} className="py-2 text-sm">
                  <b>{v.name}</b> chose {poll.options.find((o) => o.idx === v.idx)?.title}
                  {v.note && <span className="mt-0.5 block text-mute">“{v.note}”</span>}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {poll.open && <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => act({ action: "close" }, load)}>Close voting now</button>}
            <button className={`btn btn-sm ${sure ? "btn-danger" : "btn-ghost"}`} disabled={busy} onBlur={() => setSure(false)}
              onClick={() => (sure ? act({ action: "delete" }, () => router.replace("/polls")) : setSure(true))}>{sure ? "Tap again to delete" : "Delete poll"}</button>
          </div>
        </section>
      )}

      {big && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Outfit" onClick={() => setBig(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={big} alt="Outfit" className="max-h-[85dvh] max-w-full rounded-xl bg-white object-contain" />
          <button className="btn btn-ghost absolute bottom-6 bg-paper" onClick={() => setBig(null)}>Close</button>
        </div>
      )}
    </div>
  );
}
