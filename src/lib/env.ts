// Clean up the Supabase settings: trims spaces/line breaks and drops anything
// after the domain (e.g. a pasted "/rest/v1/"), so small copy-paste slips don't break the app.
export const SUPABASE_URL =
  (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().match(/^https?:\/\/[^/\s?#]+/i)?.[0] ?? "";
export const SUPABASE_KEY = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").replace(/\s+/g, "");
