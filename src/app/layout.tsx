import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Footer } from "@/components/navigation/footer";
import { ZoomLock } from "@/components/ui/zoom-lock";

export const metadata: Metadata = {
  title: "JMBTicket Event Ticketing Platform",
  description:
    "Discover concerts, parties, conferences and live events. Buy tickets securely in minutes, or organize your own events with real-time check-ins.",
  icons: {
    icon: [
      { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-48.png", sizes: "48x48", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full">
      <body className="antialiased bg-paper text-ink-soft font-sans min-h-screen flex flex-col selection:bg-amber selection:text-ink">
        <ZoomLock />
        <div className="flex-1 flex flex-col">{children}</div>
        <Footer />
      </body>
    </html>
  );
}
