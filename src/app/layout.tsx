import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";

const appOrigin = (process.env.NEXT_PUBLIC_SAHFEE_ORIGIN || "http://localhost:3000").replace(
  /\/$/,
  ""
);

export const metadata: Metadata = {
  title: "Sahfee — Authentic Physical Ownership & Fraud-Free Marketplace Proofs",
  description:
    "Sahfee guarantees physical possession, authentic ownership, and fraud-free transfer of items on peer-to-peer marketplaces like Facebook Marketplace.",
  metadataBase: new URL(appOrigin),
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512x512.png", sizes: "512x512", type: "image/png" },
      { url: "/icons/icon.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Sahfee",
  },
  openGraph: {
    title: "Sahfee — Instant Marketplace Photo Verification & Live Anchor Capture",
    description:
      "Capture live-anchored, watermark-free marketplace proofs and verify listing screenshots instantly in your browser. Native Android & iOS apps add hardware-isolated capture.",
    url: appOrigin,
    siteName: "Sahfee",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#09090b",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full bg-zinc-950 text-zinc-100 antialiased selection:bg-emerald-500 selection:text-white">
      <body className="min-h-full flex flex-col font-sans bg-zinc-950 text-zinc-100">
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
