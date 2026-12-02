import type { NextConfig } from "next";

const LEGACY_REDIRECT_DESTINATION = "https://jmbticket.com/";

/**
 * Obsolete legacy PHP / Laravel JMBTickets routes to redirect temporarily (HTTP 307)
 * to the live homepage (`https://jmbticket.com/`).
 *
 * IMPORTANT:
 * - Strictly excludes all valid Next.js routes (`/`, `/events`, `/events/:slug`,
 *   `/bookings/*`, `/tickets/*`, `/login`, `/register`, `/forgot-password`,
 *   `/reset-password`, `/verify-email`, `/profile`, `/scanner`, `/organizer/dashboard`,
 *   `/organizer/events/*`, `/organizer/bookings`, `/organizer/financials`,
 *   `/organizer/payment-accounts`, `/organizer/staff`, `/organizer/profile`,
 *   `/organizer/change-password`, `/admin`, `/admin/analytics`, `/admin/bookings`,
 *   `/admin/events/*`, `/admin/financials`, `/admin/organizers/*`,
 *   `/admin/payment-accounts`, `/admin/profile`, `/admin/change-password`,
 *   `/admin/settings`, `/admin/staff`), all `/api/*` endpoints (webhooks, health, APIs),
 *   and all static assets (`/_next/*`, `/legacy-flyers/*`, `/brand/*`).
 * - Uses temporary redirects (`permanent: false` => HTTP 307) while migration is finalized.
 */
const LEGACY_PHP_REDIRECT_SOURCES: string[] = [
  // Legacy customer account & authentication routes
  "/customer",
  "/customer/:path*",
  "/user",
  "/user/:path*",
  "/signup",
  "/sign-up",
  "/signin",
  "/sign-in",
  "/account",
  "/account/:path*",
  "/my-account",
  "/my-account/:path*",

  // Legacy organizer & admin PHP/Laravel routes (disjoint from new Next.js /organizer/* & /admin/* pages)
  "/organizers",
  "/organizers/:path*",
  "/organizer-details/:path*",
  "/organizer/login",
  "/organizer/signup",
  "/organizer/register",
  "/organizer/forget-password",
  "/organizer/reset-password",
  "/organizer/edit-profile",
  "/organizer/logout",
  "/organizer/withdraw",
  "/organizer/withdraw/:path*",
  "/organizer/transcation",
  "/organizer/transcation/:path*",
  "/organizer/event-management/:path*",
  "/organizer/event-booking/:path*",
  "/admin/login",
  "/admin/forget-password",
  "/admin/reset-password",
  "/admin/logout",
  "/admin/event-management/:path*",
  "/admin/event-booking/:path*",
  "/admin/withdraw/:path*",
  "/admin/user-management/:path*",
  "/admin/organizer-management/:path*",
  "/admin/customer-management/:path*",
  "/admin/shop-management/:path*",
  "/admin/blog-management/:path*",
  "/admin/basic-settings/:path*",
  "/admin/menu-builder",

  // Legacy singular event, booking & checkout routes (disjoint from /events/* & /bookings/*)
  "/event/:path*",
  "/event-details/:path*",
  "/booking",
  "/booking/:path*",
  "/event-booking",
  "/event-booking/:path*",
  "/ticket-booking",
  "/ticket-booking/:path*",
  "/check-out",
  "/check-out/:path*",
  "/check-out2",
  "/checkout",
  "/checkout/:path*",
  "/order-complete",
  "/order-complete/:path*",
  "/booking-complete",
  "/booking-complete/:path*",
  "/payment-success",
  "/payment-failed",
  "/payment-cancel",
  "/paystack/notify",
  "/paystack/callback",
  "/flutterwave/notify",
  "/apply-coupon",
  "/addto/wishlist/:path*",
  "/remove/wishlist/:path*",

  // Legacy CMS, quick-link, shop, blog, support & locale routes
  "/contact",
  "/contact-us",
  "/about",
  "/about-us",
  "/faq",
  "/faqs",
  "/blog",
  "/blog/:path*",
  "/blogs",
  "/blogs/:path*",
  "/blog-details/:path*",
  "/shop",
  "/shop/:path*",
  "/product",
  "/product/:path*",
  "/products",
  "/products/:path*",
  "/cart",
  "/cart/:path*",
  "/add-to-cart/:path*",
  "/support",
  "/support-tickets",
  "/support-tickets/:path*",
  "/change-language",
  "/set-locale/:path*",

  // Legacy PHP file extensions (excluding /api/*) and static index.html
  "/:path((?!api/).*\\.php)",
  "/index.html",
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  compress: true,
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 3600,
  },
  async headers() {
    return [
      {
        source: "/wasm/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/(images|legacy-flyers|brand)/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=86400, s-maxage=604800, stale-while-revalidate=2592000",
          },
        ],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/terms-&-conditions",
        destination: "/terms-and-conditions",
        permanent: false,
      },
      ...LEGACY_PHP_REDIRECT_SOURCES.map((source) => ({
        source,
        destination: LEGACY_REDIRECT_DESTINATION,
        permanent: false,
      })),
    ];
  },
};

export default nextConfig;
