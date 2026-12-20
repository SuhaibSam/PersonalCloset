"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Empty, ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { pollsApi, timeLeft, type PollView } from "@/lib/polls";

// Help me choose: polls friends asked you to vote on, and your own.

export default function PollsPage() {
  const [data, setData] = useState<{ mine: PollView[]; forMe: PollView[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { pollsApi<{ mine: PollView[]; forMe: PollView[] }>().then(setData).catch((e) => setError((e as Error).message)); }, []);

  const waiting = data?.forMe.filter((p) => p.open && p.myVote === null) ?? [];
  const rest = data?.forMe.filter((p) => !(p.open && p.myVote === null)) ?? [];
  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle action={<Link href="/polls/new" className="btn btn-primary">New poll</Link>}>Help me choose</PageTitle>
      <p className="-mt-2 text-mute">Can&apos;t decide? Put 2 or 3 outfits up and let your friends vote.</p>
      <ErrorNote>{error}</ErrorNote>
      {!data && !error && <div className="mt-10"><Spinner /></div>}
      {data && (
        <>
          {waiting.length > 0 && <Section title="Waiting for your vote" list={waiting} />}
          {data.mine.length > 0 ? <Section title="Your polls" list={data.mine} /> : (
            <div className="mt-6"><Empty title="No polls yet" body="Pick 2 or 3 of your outfits and ask friends which one to wear." href="/polls/new" cta="Start a poll" /></div>
          )}
          {rest.length > 0 && <Section title="Friends' polls" list={rest} />}
        </>
      )}
    </div>
  );
}

function Section({ title, list }: { title: string; list: PollView[] }) {
  return (
    <section className="mt-7">
      <h2 className="mb-3 text-xl font-bold">{title}</h2>
      <ul className="space-y-3">{list.map((p) => <li key={p.id}><PollRow p={p} /></li>)}</ul>
    </section>
  );
}

function PollRow({ p }: { p: PollView }) {
  const lead = p.options.reduce((a, b) => (b.count > a.count ? b : a), p.options[0]);
  return (
    <Link href={`/polls/view?id=${p.id}`} className="flex items-center gap-3 rounded-2xl bg-paper p-3 hover:shadow-[inset_0_0_0_1px_var(--color-line)]">
      <span className="flex shrink-0 -space-x-4">
        {p.options.map((o) => (
          <span key={o.idx} className="stage block h-16 w-12 overflow-hidden rounded-lg border-2 border-paper">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {o.image && <img loading="lazy" decoding="async" src={o.image} alt="" className="h-full w-full object-contain" />}
          </span>
        ))}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{p.question}</span>
        <span className="block truncate text-sm text-mute">
          {p.mine ? `${p.voted} of ${p.asked} voted` : `From ${p.owner.name}`}, {p.open ? timeLeft(p.closesAt) : lead?.count ? `“${lead.title}” won` : "Voting closed"}
        </span>
      </span>
      {!p.mine && p.open && p.myVote === null && <span className="shrink-0 rounded-full bg-rose px-2.5 py-1 text-xs font-semibold text-on-ink">Vote</span>}
    </Link>
  );
}
