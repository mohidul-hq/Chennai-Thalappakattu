import type { Metadata } from "next";
import { Poppins } from "next/font/google";
import "./globals.css";
import { getSettings } from "./actions";
import type { Viewport } from "next";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};
const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings();
  const title = (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : "Hotel POS";
  const description = `Discover the delicious menu at ${title}. Authentic and fresh food.`;
  const image = settings?.frontPageImage || "https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a";

  return {
    metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'),
    title,
    description,
    openGraph: {
      title,
      description,
      siteName: title,
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: `${title} - Front Page`,
        },
      ],
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
    icons: {
      icon: [
        { url: "/icon.png" },
        { url: "/favicon.ico" },
      ],
      shortcut: "/favicon.ico",
      apple: "/icon.png",
    },
  };
}

import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const settings = await getSettings();
  const theme = settings?.theme || "default";

  // AEO / SEO JSON-LD Schema
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    "name": (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : "Hotel POS",
    "image": settings?.frontPageImage || "https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a",
    "telephone": settings?.phone || "+919933205840",
    "address": {
      "@type": "PostalAddress",
      "streetAddress": settings?.address || "Opp. Mahindra Showroom, Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman"
    },
  };

  return (
    <html lang="en" className={`${poppins.variable} h-full antialiased`} data-theme={theme}>
      <body className="min-h-full flex flex-col font-sans bg-background text-foreground">
        <ServiceWorkerRegister />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
        />
        {children}
      </body>
    </html>
  );
}
