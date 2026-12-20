"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Avatar, ErrorNote, PageTitle, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { tell } from "@/lib/notify";
import { personName, type Link as LinkRow, type Profile } from "@/lib/types";
import { ask } from "@/components/Ask";

type Data = { friends: LinkRow[]; partners: LinkRow[]; people: Record<string, Profile> };

export default function FriendsPage() {
  const { session, refresh } = useAuth();
  const uid = session?.user.id ?? "";
  const [data, setData] = useState<Data | null>(null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Profile[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const db = supabase();
    const [{ data: friends }, { data: partners }] = await Promise.all([
      db.from("friendships").select("*").order("created_at", { ascending: false }),
      db.from("partnerships").select("*").order("created_at", { ascending: false }),
    ]);
    const ids = new Set<string>();
    [...(friends ?? []), ...(partners ?? [])].forEach((l) => { ids.add(l.requester_id); ids.add(l.addressee_id); });
    ids.delete(uid);
    const { data: profs } = ids.size ? await db.from("profiles").select("*").in("id", [...ids]) : { data: [] as Profile[] };
    setData({ friends: friends ?? [], partners: partners ?? [], people: Object.fromEntries((profs ?? []).map((p) => [p.id, p])) });
  }, [uid]);

  useEffect(() => { if (uid) load(); }, [uid, load]);

  useEffect(() => {
    const term = q.trim().toLowerCase().replace(/[^a-z0-9_ ]/g, "");
    if (term.length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase().from("profiles").select("*")
        .or(`username.ilike.${term}%,display_name.ilike.%${term}%`).neq("id", uid).limit(8);
      setResults(data ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q, uid]);

  async function act(fn: () => PromiseLike<{ error: any }>) {
    setError("");
    const { error } = await fn();
    if (error) {
      setError(error.code === "23505" ? "There's already a request between you two." : error.message);
    }
    await load();
    await refresh();
  }

  if (!data) return <Spinner label="Loading friends…" />;

  const other = (l: LinkRow) => (l.requester_id === uid ? l.addressee_id : l.requester_id);
  const friendLinks = data.friends.filter((l) => l.status === "accepted");
  const incoming = data.friends.filter((l) => l.status === "pending" && l.addressee_id === uid);
  const outgoing = data.friends.filter((l) => l.status === "pending" && l.requester_id === uid);
  const partnerLink = data.partners.find((l) => l.status === "accepted");
  const partnerIn = data.partners.filter((l) => l.status === "pending" && l.addressee_id === uid);
  const partnerOut = data.partners.find((l) => l.status === "pending" && l.requester_id === uid);
  const linkWith = (pid: string) => data.friends.find((l) => other(l) === pid);

  const db = supabase();
  const addFriend = (pid: string) => act(async () => {
    const r = await db.from("friendships").insert({ requester_id: uid, addressee_id: pid }).select("id").single();
    if (!r.error && r.data) tell("friend_request", r.data.id);
    return r;
  });
  const accept = (table: string, id: string) => act(async () => {
    const r = await db.from(table).update({ status: "accepted" }).eq("id", id);
    if (!r.error) tell(table === "partnerships" ? "partner_accepted" : "friend_accepted", id);
    return r;
  });
  const drop = async (table: string, id: string, question?: string) => { if (!question || (await ask(question, { yes: "Remove", danger: true }))) act(() => db.from(table).delete().eq("id", id)); };
  const askPartner = (pid: string) => act(async () => {
    const r = await db.from("partnerships").insert({ requester_id: uid, addressee_id: pid }).select("id").single();
    if (!r.error && r.data) tell("partner_request", r.data.id);
    return r;
  });

  const Person = ({ p, children, rose }: { p?: Profile; children?: React.ReactNode; rose?: boolean }) => (
    <li className="flex flex-wrap items-center gap-3 rounded-2xl bg-paper p-3">
      <Avatar name={personName(p)} rose={rose} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{personName(p)}</p>
        <p className="truncate text-sm text-mute">@{p?.username}</p>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </li>
  );

  return (
    <>
      <PageTitle>Friends</PageTitle>

      <section className="mb-8">
        <label className="mb-1 block font-medium" htmlFor="find">Find people</label>
        <input id="find" className="field max-w-md" placeholder="Search by username or name…" value={q} onChange={(e) => setQ(e.target.value)} />
        {results.length > 0 && (
          <ul className="mt-3 max-w-xl space-y-2">
            {results.map((p) => {
              const l = linkWith(p.id);
              return (
                <Person key={p.id} p={p}>
                  {!l && <button className="btn btn-primary !py-1.5 text-sm" onClick={() => addFriend(p.id)}>Add friend</button>}
                  {l?.status === "pending" && <span className="text-sm text-mute">Request pending</span>}
                  {l?.status === "accepted" && <Link className="btn btn-ghost !py-1.5 text-sm" href={`/u/${p.username}`}>View closet</Link>}
                </Person>
              );
            })}
          </ul>
        )}
        {q.trim().length >= 2 && results.length === 0 && <p className="mt-2 text-sm text-mute">No one with that name yet. Ask them to sign up and share their username with you.</p>}
        <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>
      </section>

      <div className="grid gap-10 lg:grid-cols-2">
        <section>
          <h2 className="mb-1 text-xl font-bold">Partner</h2>
          <p className="mb-3 text-sm text-mute">Your partner can see your closet and put outfits together for you, and you for them.</p>
          {partnerLink ? (
            <ul>
              <Person p={data.people[other(partnerLink)]} rose>
                <Link className="btn btn-rose !py-1.5 text-sm" href={`/outfits/edit?for=${other(partnerLink)}`}>Make them an outfit</Link>
                <Link className="btn btn-ghost !py-1.5 text-sm" href={`/u/${data.people[other(partnerLink)]?.username}`}>Their closet</Link>
                <button className="btn btn-danger !py-1.5 text-sm" onClick={() => drop("partnerships", partnerLink.id, "Unlink your partner? Outfits you've made stay saved.")}>Unlink</button>
              </Person>
            </ul>
          ) : partnerOut ? (
            <ul>
              <Person p={data.people[partnerOut.addressee_id]} rose>
                <span className="text-sm text-mute">Waiting for them to accept</span>
                <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => drop("partnerships", partnerOut.id)}>Cancel</button>
              </Person>
            </ul>
          ) : (
            <p className="rounded-2xl border border-dashed border-line p-4 text-sm text-mute">
              No partner linked. Add them as a friend first, then tap <b className="text-ink">Link as partner</b> next to their name.
            </p>
          )}
        </section>

        <section>
          <h2 className="mb-3 text-xl font-bold">Requests</h2>
          {incoming.length + partnerIn.length === 0 ? (
            <p className="text-sm text-mute">No new requests.</p>
          ) : (
            <ul className="space-y-2">
              {partnerIn.map((l) => (
                <Person key={l.id} p={data.people[l.requester_id]} rose>
                  <span className="w-full text-sm text-rose sm:w-auto">Wants to link as partners</span>
                  <button className="btn btn-rose !py-1.5 text-sm" onClick={() => accept("partnerships", l.id)}>Accept</button>
                  <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => drop("partnerships", l.id)}>Decline</button>
                </Person>
              ))}
              {incoming.map((l) => (
                <Person key={l.id} p={data.people[l.requester_id]}>
                  <button className="btn btn-primary !py-1.5 text-sm" onClick={() => accept("friendships", l.id)}>Accept</button>
                  <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => drop("friendships", l.id)}>Decline</button>
                </Person>
              ))}
            </ul>
          )}
        </section>

        <section className="lg:col-span-2">
          <h2 className="mb-3 text-xl font-bold">Your friends {friendLinks.length > 0 && <span className="text-mute">{friendLinks.length}</span>}</h2>
          {friendLinks.length === 0 ? (
            <p className="text-sm text-mute">Search for a username above to add your first friend.</p>
          ) : (
            <ul className="grid gap-2 lg:grid-cols-2">
              {friendLinks.map((l) => {
                const p = data.people[other(l)];
                const isPartner = partnerLink && other(partnerLink) === p?.id;
                return (
                  <Person key={l.id} p={p} rose={Boolean(isPartner)}>
                    <Link className="btn btn-ghost !py-1.5 text-sm" href={`/u/${p?.username}`}>View closet</Link>
                    {!partnerLink && !partnerOut && (
                      <button className="btn btn-ghost !py-1.5 text-sm !text-rose" onClick={() => askPartner(p.id)}>Link as partner</button>
                    )}
                    <button className="btn btn-ghost !py-1.5 text-sm" aria-label={`Remove ${personName(p)}`} onClick={() => drop("friendships", l.id, `Remove ${personName(p)} from your friends?`)}>Remove</button>
                  </Person>
                );
              })}
            </ul>
          )}
          {outgoing.length > 0 && (
            <>
              <h3 className="mb-2 mt-6 font-semibold text-mute">Sent requests</h3>
              <ul className="grid gap-2 lg:grid-cols-2">
                {outgoing.map((l) => (
                  <Person key={l.id} p={data.people[l.addressee_id]}>
                    <button className="btn btn-ghost !py-1.5 text-sm" onClick={() => drop("friendships", l.id)}>Cancel</button>
                  </Person>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </>
  );
}
