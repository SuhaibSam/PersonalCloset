"use client";

import { supabase } from "./supabase";

export type NotifyEvent = "friend_request" | "friend_accepted" | "partner_request" | "partner_accepted" | "outfit_for_you" | "friend_idea";

/** Let the other person know (a notification on their phone). Fire and forget: never blocks. */
export function tell(event: NotifyEvent, id: string) {
  (async () => {
    const { data: { session } } = await supabase().auth.getSession();
    if (!session) return;
    await fetch("/api/notify", {
      method: "POST",
      headers: { authorization: `Bearer ${session.access_token}`, "content-type": "application/json" },
      body: JSON.stringify({ event, id }),
      keepalive: true,
    });
  })().catch(() => {});
}
