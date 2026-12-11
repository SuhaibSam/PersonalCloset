import type { Metadata, Viewport } from "next";
import { NativeBridge } from "@/components/NativeBridge";
import { ThemeWatcher } from "@/components/ThemeWatcher";
import "./globals.css";
import { AuthProvider } from "@/lib/auth";
import { THEME_SCRIPT } from "@/lib/theme";
import { AskHost } from "@/components/Ask";

export const metadata: Metadata = {
  title: "HangTag: your closet, online",
  description: "Photograph your clothes, keep your closet in your pocket, and plan outfits with friends and your partner.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "HangTag", statusBarStyle: "default" },
  icons: { icon: "/icon.svg", apple: "/icon-192.png" },
};

export const viewport: Viewport = {
  themeColor: "#eceef1",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Instrument+Sans:wght@400;500;600&display=swap"
        />
      </head>
      <body className="min-h-dvh">
        <AuthProvider>
          <NativeBridge />
          <ThemeWatcher />
          <AskHost />
          <div className="statusbar-shim" aria-hidden="true" />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
