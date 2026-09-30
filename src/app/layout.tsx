import type { Metadata } from "next";
import { Poppins } from "next/font/google";
import "./globals.css";
import { getSettings } from "./actions";

export const dynamic = 'force-dynamic';

const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSettings();
  const title = settings?.restaurantName || "Shifa Hotel";
  return {
    title,
    description: `Digital Menu for ${title}`,
    icons: {
      icon: "/icon.png",
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const settings = await getSettings();
  const theme = settings?.theme || "default";

  return (
    <html lang="en" className={`${poppins.variable} h-full antialiased`} data-theme={theme}>
      <body className="min-h-full flex flex-col font-sans bg-background text-foreground">
        {children}
      </body>
    </html>
  );
}
