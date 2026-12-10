"use client";

// Passes a shared or picked photo from the /share page to the page that will use it
// (Try it on, Add clothes, Fabric studio) during in-app navigation.
let pending: { files: File[]; for: string; mode?: string } | null = null;

export function handOff(files: File[], to: string, mode?: string) { pending = { files, for: to, mode }; }

/** Takes the photos meant for this page, if any (only once). */
export function takeHandOff(page: string): File[] {
  return takeHandOffWith(page).files;
}

/** Same, with the options they came with (e.g. the Add page's "worn" mode). */
export function takeHandOffWith(page: string): { files: File[]; mode?: string } {
  if (!pending || pending.for !== page) return { files: [] };
  const p = pending;
  pending = null;
  return { files: p.files, mode: p.mode };
}
