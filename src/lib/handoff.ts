"use client";

// Passes a shared photo from the /share page to the page that will use it
// (Try it on, Add clothes, Fabric studio) during in-app navigation.
let pending: { files: File[]; for: string } | null = null;

export function handOff(files: File[], to: string) { pending = { files, for: to }; }

/** Takes the photos meant for this page, if any (only once). */
export function takeHandOff(page: string): File[] {
  if (!pending || pending.for !== page) return [];
  const f = pending.files;
  pending = null;
  return f;
}
