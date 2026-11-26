import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Footer } from "@/components/navigation/footer";
import { ZoomLock } from "@/components/ui/zoom-lock";

const bricolageGrotesque = Bricolage_Grotesque({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-bricolage",
  display: "swap",
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-jakarta",
  display: "swap",
});

const RAW_SITE_URL = (
  process.env.NEXT_PUBLIC_APP_URL || "https://www.jmbticket.com"
).replace(/\/+$/, "");
const SITE_URL = RAW_SITE_URL.includes(".vercel.app")
  ? "https://www.jmbticket.com"
  : RAW_SITE_URL;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "JMBTicket Event Ticketing Platform",
  description:
    "Discover concerts, parties, conferences and live events. Buy tickets securely in minutes, or organize your own events with real-time check-ins.",
  openGraph: {
    type: "website",
    siteName: "JMBTickets",
    title: "JMBTicket Event Ticketing Platform",
    description:
      "Discover concerts, parties, conferences and live events. Buy tickets securely in minutes on JMBTickets.",
    url: SITE_URL,
    images: [
      {
        url: "/brand/icon-512.png",
        width: 512,
        height: 512,
        alt: "JMBTickets",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "JMBTicket Event Ticketing Platform",
    description:
      "Discover concerts, parties, conferences and live events. Buy tickets securely in minutes on JMBTickets.",
    images: ["/brand/icon-512.png"],
  },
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
    <html
      lang="en"
      className={`h-full ${bricolageGrotesque.variable} ${plusJakartaSans.variable}`}
    >
      <body className="antialiased bg-paper text-ink-soft font-sans min-h-screen flex flex-col selection:bg-amber selection:text-ink">
        <ZoomLock />
        <div className="flex-1 flex flex-col">{children}</div>
        <Footer />
      </body>
    </html>
  );
}
