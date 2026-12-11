import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        // Basic protection on every page and API: no embedding HangTag in other sites' frames
        // (clickjacking), no guessing file types, no full addresses sent to other sites, and only
        // the browser features HangTag uses (location for the weather; nothing else).
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "geolocation=(self), camera=(self), microphone=(), payment=(), usb=()" },
        ],
      },
      {
        // Lets the in-browser AI models use multiple CPU threads on the
        // "Add clothes" page (Chrome/Edge/Firefox). Safari simply ignores it.
        source: "/add",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
    ];
  },
};

export default nextConfig;
