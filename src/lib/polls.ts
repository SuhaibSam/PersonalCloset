"use client";

import type { PollView } from "@/app/api/polls/route";
import { supabase } from "./supabase";

// "Help me choose" polls (server: /api/polls).

export type { PollView };

export async function pollsApi<T = Record<string, unknown>>(init?: { json?: unknown; form?: FormData; query?: string }): Promise<T> {
  const { data } = await supabase().auth.getSession();
  const headers: Record<string, string> = { authorization: `Bearer ${data.session?.access_token ?? ""}` };
  if (init?.json) headers["content-type"] = "application/json";
  const r = await fetch(`/api/polls${init?.query ?? ""}`, {
    method: init?.json || init?.form ? "POST" : "GET", cache: "no-store", headers,
    body: init?.form ?? (init?.json ? JSON.stringify(init.json) : undefined),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `That didn't work (${r.status}).`);
  return j as T;
}

/** "closes in 2 h", "closes in 20 min", "closed" */
export function timeLeft(iso: string) {
  const m = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (m <= 0) return "Voting closed";
  if (m < 60) return `Closes in ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `Closes in ${h} hour${h === 1 ? "" : "s"}`;
  const d = Math.round(h / 24);
  return `Closes in ${d} day${d === 1 ? "" : "s"}`;
}
