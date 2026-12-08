"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ClosetBrowser } from "@/components/ClosetBrowser";
import { Empty, PageTitle, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import type { Item } from "@/lib/types";

export default function ClosetPage() {
  const { session, profile } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);

  useEffect(() => {
    if (!session) return;
    supabase().from("items").select("*").eq("owner_id", session.user.id).order("created_at", { ascending: false })
      .then(({ data }) => setItems(data ?? []));
  }, [session]);

  const first = profile?.display_name?.split(" ")[0];

  return (
    <>
      <PageTitle action={<Link href="/add" className="btn btn-primary hidden md:inline-flex">+ Add clothes</Link>}>
        {first ? `${first}'s closet` : "Your closet"}
      </PageTitle>
      {items === null ? (
        <Spinner label="Loading your clothes…" />
      ) : items.length === 0 ? (
        <Empty
          title="Your rail is empty"
          body="Take a photo of a few pieces laid out on your bed, or of an outfit you're wearing. Each piece gets cut out and added here."
          href="/add"
          cta="Add your first clothes"
        />
      ) : (
        <ClosetBrowser items={items} />
      )}
    </>
  );
}
