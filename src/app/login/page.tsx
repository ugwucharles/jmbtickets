"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { notifyAuthChanged } from "@/lib/auth/use-auth-session";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data.error?.message || "Login failed. Please check your credentials."
        );
      }

      notifyAuthChanged();

      const role = data.data?.user?.role;
      let targetRedirect =
        role === "SUPER_ADMIN"
          ? "/admin"
          : role === "ORGANIZER"
          ? "/organizer/dashboard"
          : role === "STAFF_SCANNER"
          ? "/scanner"
          : "/profile";

      if (typeof window !== "undefined") {
        const params = new URLSearchParams(window.location.search);
        const requested = params.get("redirect");
        if (requested && requested.startsWith("/") && !requested.startsWith("//")) {
          const isAdminRoute = requested === "/admin" || requested.startsWith("/admin/");
          const isOrganizerRoute =
            requested === "/organizer" || requested.startsWith("/organizer/");
          const canAccessAdmin = role === "SUPER_ADMIN";
          const canAccessOrganizer =
            role === "ORGANIZER" || role === "ADMIN" || role === "SUPER_ADMIN";

          if (
            (!isAdminRoute || canAccessAdmin) &&
            (!isOrganizerRoute || canAccessOrganizer)
          ) {
            targetRedirect = requested;
          }
        }
      }

      router.push(targetRedirect);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-4 bg-paper text-ink-soft">
      <div className="w-full max-w-md p-8 sm:p-10 space-y-6 card-v2 bg-paper shadow-sm">
        <div className="text-center space-y-3">
          <Link href="/" className="inline-block py-1">
            <Image
              src="/brand/logo.png"
              alt="JMBTicket"
              width={145}
              height={32}
              className="h-9 w-auto mx-auto"
              priority
            />
          </Link>
          <h1 className="font-display text-2xl font-bold text-ink">
            Sign In to Your Account
          </h1>
          <p className="text-xs text-ink-muted">
            Enter your credentials to access tickets, bookings, and dashboard
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3.5 text-xs text-critical bg-critical/10 border border-critical/30 rounded-sm"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="label-v2">
              Email Address or Username
            </label>
            <input
              id="email"
              type="text"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com or username"
              className="field-v2 bg-paper"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="password" className="label-v2 mb-0">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs text-accent hover:underline font-semibold"
              >
                Forgot password?
              </Link>
            </div>
            <input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="field-v2 bg-paper"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-v2 btn-v2--primary w-full"
          >
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <div className="pt-4 text-center border-t border-line text-xs text-ink-muted">
          Don&apos;t have an account?{" "}
          <Link
            href="/register"
            className="font-bold text-accent hover:underline"
          >
            Create an account
          </Link>
        </div>
      </div>
    </div>
  );
}
