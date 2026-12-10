/**
 * A page inside HangTag to go to, or the fallback. Blocks links that would leave the site,
 * like "//evil.example" or "https://…", which a crafted login link could otherwise use
 * to send someone to a look-alike page after they sign in.
 */
export const safePath = (p: string | null | undefined, fallback = "/closet") =>
  p && /^\/(?![/\\])/.test(p) ? p : fallback;
