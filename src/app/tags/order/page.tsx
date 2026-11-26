"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Navbar } from "@/components/navigation/navbar";
import { PurchaseSuccessAnimation } from "@/components/ui/purchase-success-animation";
import { WRISTBAND_PRODUCTS, formatNgn } from "@/config/wristbands";

interface StorefrontTagProduct {
  id: string;
  name: string;
  badge: string;
  badgeVariant: "amber" | "neutral" | "positive";
  packLabel: string;
  priceNgn: number;
  image: string;
  description: string;
}

const DEFAULT_STOREFRONT_PRODUCTS: StorefrontTagProduct[] =
  WRISTBAND_PRODUCTS.map((p) => ({
    id: p.id,
    name: p.name,
    badge: p.badge,
    badgeVariant: p.badgeVariant,
    packLabel: p.packLabel,
    priceNgn: p.priceNgn,
    image: p.image,
    description: p.description,
  }));

interface VerifiedWristbandOrder {
  id: string;
  orderReference: string;
  paystackReference: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPriceNgn: number;
  totalAmountNgn: number;
  currency: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  deliveryAddress: string;
  city: string;
  notes?: string | null;
  status: "PENDING" | "PAID" | "FAILED";
  paidAt?: string | null;
  createdAt: string;
}

function TagsOrderContent() {
  const searchParams = useSearchParams();
  const initialProductParam = searchParams.get("product") || "";
  const [products, setProducts] = useState<StorefrontTagProduct[]>(
    DEFAULT_STOREFRONT_PRODUCTS
  );
  const [selectedProductId, setSelectedProductId] = useState(
    DEFAULT_STOREFRONT_PRODUCTS.find((p) => p.id === initialProductParam)?.id ||
      DEFAULT_STOREFRONT_PRODUCTS[0].id
  );
  const [quantity, setQuantity] = useState(1);
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [city, setCity] = useState("");
  const [notes, setNotes] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verifiedOrder, setVerifiedOrder] =
    useState<VerifiedWristbandOrder | null>(null);
  const [showCelebration, setShowCelebration] = useState(false);

  useEffect(() => {
    fetch("/api/tags", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (json.success && Array.isArray(json.data?.tags) && json.data.tags.length > 0) {
          const liveProducts = json.data.tags as StorefrontTagProduct[];
          setProducts(liveProducts);
          if (initialProductParam) {
            const matched = liveProducts.find(
              (p) => p.id.toLowerCase() === initialProductParam.toLowerCase()
            );
            if (matched) setSelectedProductId(matched.id);
          }
        }
      })
      .catch(() => {
        // Keep default catalog on transient failure
      });
  }, [initialProductParam]);

  const selectedProduct =
    products.find((p) => p.id === selectedProductId) || products[0];
  const totalNgn = selectedProduct.priceNgn * quantity;

  const verifyPayment = useCallback(async (reference: string) => {
    setVerifying(true);
    setError(null);
    try {
      const res = await fetch("/api/tags/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Unable to verify payment.");
      }
      if (json.data?.outcome === "PAID" && json.data?.order) {
        setVerifiedOrder(json.data.order);
        setShowCelebration(true);
      } else if (json.data?.outcome === "PENDING") {
        setError(
          "Your payment is still being confirmed by Paystack. Please refresh in a moment."
        );
      } else {
        setError(
          json.data?.failureReason ||
            "Payment did not complete. You can try again below."
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Payment verification failed."
      );
    } finally {
      setVerifying(false);
    }
  }, []);

  useEffect(() => {
    const ref =
      searchParams.get("reference") ||
      searchParams.get("trxref") ||
      searchParams.get("tx_ref");
    if (ref && searchParams.get("verify") === "1") {
      void verifyPayment(ref);
    }
  }, [searchParams, verifyPayment]);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const res = await fetch("/api/tags/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: selectedProduct.id,
          quantity,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          customerPhone: customerPhone.trim(),
          deliveryAddress: deliveryAddress.trim(),
          city: city.trim(),
          notes: notes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Failed to initialize Paystack checkout."
        );
      }

      if (json.data?.checkoutUrl) {
        window.location.href = json.data.checkoutUrl;
      } else {
        throw new Error("No Paystack checkout URL returned.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Checkout failed.");
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-paper text-ink-soft flex flex-col">
      <Navbar />

      <main className="flex-1 v2-container py-8 sm:py-12 space-y-8">
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          <Link href="/#tags" className="hover:text-ink font-semibold">
            ← Back to Wristbands &amp; Tags
          </Link>
          <span>/</span>
          <span className="text-ink font-semibold">Order Online</span>
        </div>

        <div className="max-w-2xl space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-accent">
            Event Wristbands &amp; Access Tags
          </span>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-ink tracking-tight">
            Order Event Wristbands Online
          </h1>
          <p className="text-sm text-ink-muted">
            Select your wristband pack, enter delivery details, and pay securely online via Paystack.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-4 rounded-sm bg-critical/10 border border-critical/30 text-sm text-critical"
          >
            {error}
          </div>
        )}

        {verifying ? (
          <div className="card-v2 p-10 bg-paper text-center space-y-3">
            <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-sm font-semibold text-ink">
              Verifying your Paystack payment...
            </p>
          </div>
        ) : verifiedOrder ? (
          <div
            id="wristband-receipt"
            className="card-v2 p-6 sm:p-8 bg-paper space-y-6 max-w-2xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-line">
              <div>
                <span className="badge-v2 badge-v2--positive">PAID</span>
                <h2 className="font-display text-2xl font-extrabold text-ink mt-2">
                  Wristband Order Confirmed
                </h2>
              </div>
              <div className="text-left sm:text-right">
                <span className="text-xs text-ink-muted block">
                  Order Reference
                </span>
                <span className="font-mono text-sm font-bold text-ink">
                  {verifiedOrder.orderReference}
                </span>
              </div>
            </div>

            <div className="p-4 rounded-sm bg-paper-alt border border-line space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Product</span>
                <span className="font-bold text-ink">
                  {verifiedOrder.productName}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">Quantity</span>
                <span className="font-bold text-ink">
                  {verifiedOrder.quantity}{" "}
                  {verifiedOrder.quantity === 1 ? "pack" : "packs"}
                </span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-line text-sm font-extrabold text-ink">
                <span>Total Paid</span>
                <span>{formatNgn(verifiedOrder.totalAmountNgn)}</span>
              </div>
            </div>

            <div className="text-xs space-y-1 text-ink-soft">
              <p>
                <strong className="text-ink">Customer:</strong>{" "}
                {verifiedOrder.customerName} ({verifiedOrder.customerEmail},{" "}
                {verifiedOrder.customerPhone})
              </p>
              <p>
                <strong className="text-ink">Delivery Address:</strong>{" "}
                {verifiedOrder.deliveryAddress}, {verifiedOrder.city}
              </p>
              {verifiedOrder.notes && (
                <p>
                  <strong className="text-ink">Customization Notes:</strong>{" "}
                  {verifiedOrder.notes}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="btn-v2 btn-v2--outline btn-v2--sm"
              >
                Print Receipt
              </button>
              <Link href="/events" className="btn-v2 btn-v2--primary btn-v2--sm">
                Explore Events
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
            {/* Left: Product Selection */}
            <div className="lg:col-span-2 space-y-4">
              <h2 className="font-display text-lg font-bold text-ink">
                1. Choose Wristband Style
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {products.map((product) => {
                  const selected = product.id === selectedProduct.id;
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => setSelectedProductId(product.id)}
                      className={`text-left card-v2 overflow-hidden transition-all flex flex-col cursor-pointer ${
                        selected
                          ? "border-ink ring-2 ring-amber bg-paper"
                          : "bg-paper-alt hover:border-line-strong"
                      }`}
                    >
                      <div className="relative aspect-[4/3] w-full bg-paper-deep border-b border-line overflow-hidden">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={product.image}
                          alt={product.name}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-4 space-y-1.5 flex-1 flex flex-col justify-between">
                        <div>
                          <span
                            className={`badge-v2 badge-v2--${product.badgeVariant} text-[10px]`}
                          >
                            {product.badge}
                          </span>
                          <h3 className="font-display text-sm font-bold text-ink mt-1.5">
                            {product.name}
                          </h3>
                          <p className="text-[11px] text-ink-muted mt-1">
                            {product.packLabel}
                          </p>
                        </div>
                        <div className="pt-2 border-t border-line flex items-center justify-between">
                          <span className="font-display text-base font-extrabold text-ink">
                            {formatNgn(product.priceNgn)}
                          </span>
                          <span className="text-[11px] font-bold text-accent">
                            {selected ? "Selected ✓" : "Select"}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="card-v2 p-5 bg-paper-alt flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-display text-sm font-bold text-ink">
                    Number of Packs ({selectedProduct.packLabel} each)
                  </h3>
                  <p className="text-xs text-ink-muted">
                    {selectedProduct.description}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    aria-label="Decrease packs"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    className="w-8 h-8 rounded-xs border border-line-strong bg-paper text-ink font-bold"
                  >
                    −
                  </button>
                  <span className="w-8 text-center font-bold text-ink text-sm">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase packs"
                    onClick={() => setQuantity((q) => Math.min(100, q + 1))}
                    className="w-8 h-8 rounded-xs border border-line-strong bg-paper text-ink font-bold"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Delivery & Paystack Checkout */}
            <div className="lg:col-span-1">
              <form
                onSubmit={handleCheckout}
                className="card-v2 bg-paper-alt p-6 space-y-4"
              >
                <div className="pb-3 border-b border-line">
                  <h2 className="font-display text-lg font-bold text-ink">
                    2. Delivery &amp; Payment
                  </h2>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Secure online payment powered by Paystack.
                  </p>
                </div>

                <div className="p-3.5 rounded-sm bg-paper border border-line space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-ink-soft">
                      {quantity} × {selectedProduct.name}
                    </span>
                    <span className="font-bold text-ink">
                      {formatNgn(totalNgn)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm font-extrabold text-ink pt-2 border-t border-line">
                    <span>Total Due</span>
                    <span>{formatNgn(totalNgn)}</span>
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <label htmlFor="wbName" className="label-v2 text-xs">
                      Full Name / Organization *
                    </label>
                    <input
                      id="wbName"
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="wbEmail" className="label-v2 text-xs">
                      Email Address *
                    </label>
                    <input
                      id="wbEmail"
                      type="email"
                      required
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="wbPhone" className="label-v2 text-xs">
                      Phone Number *
                    </label>
                    <input
                      id="wbPhone"
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+234 801 234 5678"
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="wbAddress" className="label-v2 text-xs">
                      Delivery Address *
                    </label>
                    <input
                      id="wbAddress"
                      type="text"
                      required
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      placeholder="Street address"
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="wbCity" className="label-v2 text-xs">
                      City / State *
                    </label>
                    <input
                      id="wbCity"
                      type="text"
                      required
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Lagos"
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="wbNotes" className="label-v2 text-xs">
                      Custom Print / Color Notes (Optional)
                    </label>
                    <textarea
                      id="wbNotes"
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Event text, color preference, etc."
                      className="field-v2 bg-paper text-xs py-2"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-v2 btn-v2--primary w-full"
                >
                  {submitting
                    ? "Connecting to Paystack..."
                    : `Pay ${formatNgn(totalNgn)} with Paystack →`}
                </button>
              </form>
            </div>
          </div>
        )}
      </main>

      {verifiedOrder && (
        <PurchaseSuccessAnimation
          show={showCelebration}
          onClose={() => setShowCelebration(false)}
          eventTitle={`${verifiedOrder.productName} (${verifiedOrder.quantity} ${
            verifiedOrder.quantity === 1 ? "pack" : "packs"
          })`}
          bookingReference={verifiedOrder.orderReference}
          ticketCount={verifiedOrder.quantity}
          isFree={false}
          customerEmail={verifiedOrder.customerEmail}
          targetScrollId="wristband-receipt"
        />
      )}
    </div>
  );
}

export default function TagsOrderPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-paper flex items-center justify-center">
          <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <TagsOrderContent />
    </Suspense>
  );
}
