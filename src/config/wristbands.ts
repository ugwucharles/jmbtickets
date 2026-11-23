export interface WristbandProduct {
  id: string;
  name: string;
  badge: string;
  badgeVariant: "amber" | "neutral" | "positive";
  packLabel: string;
  priceNgn: number;
  priceKobo: bigint;
  image: string;
  description: string;
}

export const WRISTBAND_PRODUCTS: WristbandProduct[] = [
  {
    id: "tyvek-pack",
    name: "Tyvek & Paper Wristbands",
    badge: "Single-Day Events",
    badgeVariant: "amber",
    packLabel: "Pack of 100 bands",
    priceNgn: 8500,
    priceKobo: 850000n,
    image: "/images/tags/tag-5.jpeg",
    description:
      "Waterproof, tear-resistant, tamper-evident bands with custom event printing and sequential numbering for concerts and nightlife.",
  },
  {
    id: "woven-fabric",
    name: "Custom Woven Fabric Bands",
    badge: "VIP & Festivals",
    badgeVariant: "neutral",
    packLabel: "Pack of 50 bands",
    priceNgn: 25000,
    priceKobo: 2500000n,
    image: "/images/tags/tag-4.jpeg",
    description:
      "Premium custom-branded fabric bands with one-way black security locks for VIP tables, backstage access, and festivals.",
  },
  {
    id: "color-coded",
    name: "Color-Coded Access Bands",
    badge: "Tiered Access",
    badgeVariant: "positive",
    packLabel: "Pack of 50 bands",
    priceNgn: 18000,
    priceKobo: 1800000n,
    image: "/images/tags/tag-6.jpg",
    description:
      "Vibrant multi-color satin & locking bands to separate Regular, VIP, VVIP, and Staff zones at a glance.",
  },
];

export function getWristbandProductById(
  id: string
): WristbandProduct | undefined {
  return WRISTBAND_PRODUCTS.find((p) => p.id === id);
}

export function formatNgn(amount: number): string {
  return new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: 0,
  }).format(amount);
}
