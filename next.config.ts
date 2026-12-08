import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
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
