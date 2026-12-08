"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { BUCKET } from "./constants";

import { SUPABASE_KEY, SUPABASE_URL } from "./env";

const url = SUPABASE_URL;
const key = SUPABASE_KEY;

export const isConfigured = Boolean(url && key);

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!client) {
    if (!url || !key) throw new Error("Supabase is not configured.");
    client = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    });
  }
  return client;
}

// ── Signed photo URLs (bucket is private), cached for ~50 minutes ──
const urlCache = new Map<string, { url: string; expires: number }>();
const TTL = 60 * 60;

export async function signedUrls(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now();
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const p of new Set(paths.filter(Boolean))) {
    const hit = urlCache.get(p);
    if (hit && hit.expires > now) out[p] = hit.url;
    else missing.push(p);
  }
  for (let i = 0; i < missing.length; i += 100) {
    const chunk = missing.slice(i, i + 100);
    const { data } = await supabase().storage.from(BUCKET).createSignedUrls(chunk, TTL);
    for (const row of data ?? []) {
      if (row.path && row.signedUrl) {
        out[row.path] = row.signedUrl;
        urlCache.set(row.path, { url: row.signedUrl, expires: now + (TTL - 600) * 1000 });
      }
    }
  }
  return out;
}

export function forgetUrl(path: string) {
  urlCache.delete(path);
}
