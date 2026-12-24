import type { Metadata } from "next";
import "./globals.css";
import "./mobile-app.css";
import "./accessibility-overrides.css";
import "./dark-mode-remediation.css";
import "./launch-experience.css";
import { BRAND_NAME, BRAND_TAGLINE, BRAND_PROMISE } from "@/lib/brand";
import { RuntimeErrorListeners } from "@/components/runtime-error-listeners";
import { SolenosLaunchExperience } from "@/components/brand/SolenosLaunchExperience";

export const metadata: Metadata = {
  metadataBase: new URL("https://solenosai.netlify.app"),
  title: BRAND_NAME,
  description: `${BRAND_TAGLINE} — ${BRAND_PROMISE}`,
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icon", type: "image/png", sizes: "512x512" }],
    apple: [{ url: "/apple-icon", type: "image/png", sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    title: "SolenOS",
    statusBarStyle: "default",
  },
  openGraph: {
    title: BRAND_NAME,
    description: BRAND_TAGLINE,
    siteName: BRAND_NAME,
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: BRAND_NAME,
    description: BRAND_TAGLINE,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="solenos-font-fallbacks">
      <body>
        <RuntimeErrorListeners />
        <SolenosLaunchExperience />
        {children}
      </body>
    </html>
  );
}
