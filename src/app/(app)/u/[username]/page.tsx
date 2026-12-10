"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ClosetBrowser } from "@/components/ClosetBrowser";
import { Avatar, Empty, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { personName, type Item, type Profile } from "@/lib/types";

export default function PersonClosetPage() {
  const { username } = useParams<{ username: string }>();
  const { session, partner } = useAuth();
  const [person, setPerson] = useState<Profile | null | undefined>(undefined);
  const [items, setItems] = useState<Item[] | null>(null);

  useEffect(() => {
    const db = supabase();
    db.from("profiles").select("*").eq("username", decodeURIComponent(username)).maybeSingle().then(async ({ data: p }) => {
      setPerson(p ?? null);
      if (!p) return;
      const { data } = await db.from("items").select("*").eq("owner_id", p.id).order("created_at", { ascending: false });
      setItems(data ?? []);
    });
  }, [username]);

  if (person === undefined) return <Spinner label="Loading…" />;
  if (!person) return <Empty title="No one by that name" body={`There's no HangTag user called @${username}.`} href="/friends" cta="Back to friends" />;
  if (person.id === session?.user.id) return <Empty title="That's you" body="This is how your closet looks to friends." href="/closet" cta="Go to your closet" />;

  const isPartner = partner?.id === person.id;
  const name = personName(person);

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Avatar name={name} size={52} rose={isPartner} />
        <div className="flex-1">
          <h1 className="text-3xl font-bold sm:text-4xl">{name}'s closet</h1>
          <p className="text-mute">@{person.username}{isPartner && <span className="text-rose"> — your partner</span>}</p>
        </div>
        {isPartner && <Link href={`/outfits/edit?for=${person.id}`} className="btn btn-rose">Make {name.split(" ")[0]} an outfit</Link>}
        {!isPartner && items && items.length > 0 && person.friend_ideas !== false && (
          <Link href={`/outfits/edit?for=${person.id}`} className="btn btn-primary">Suggest an outfit</Link>
        )}
      </div>
      {items === null ? (
        <Spinner />
      ) : items.length === 0 ? (
        <Empty
          title="Nothing to see here yet"
          body={`Either ${name} hasn't added clothes yet, or you're not friends. Only friends (with sharing switched on) and partners can see someone's closet.`}
          href="/friends"
          cta="Go to friends"
        />
      ) : (
        <ClosetBrowser items={items} />
      )}
    </>
  );
}
