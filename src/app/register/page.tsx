"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { notifyAuthChanged } from "@/lib/auth/use-auth-session";

export default function RegisterPage() {
  const router = useRouter();
  const [accountType, setAccountType] = useState<"CUSTOMER" | "ORGANIZER">("CUSTOMER");
  const [organizationName, setOrganizationName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (accountType === "ORGANIZER" && organizationName.trim().length < 2) {
      setError("Please enter your organization or brand name (at least 2 characters).");
      return;
    }

    if (password !== passwordConfirmation) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountType,
          organizationName:
            accountType === "ORGANIZER" ? organizationName.trim() : undefined,
          firstName,
          lastName,
          email,
          password,
          passwordConfirmation,
          phone: phone || undefined,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error?.message || "Registration failed.");
      }

      notifyAuthChanged();
      router.push(
        accountType === "ORGANIZER" ? "/organizer/dashboard" : "/profile"
      );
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
      <div className="w-full max-w-md p-8 sm:p-10 space-y-6 card-v2 bg-paper shadow-sm my-8">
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
            Create an Account
          </h1>
          <p className="text-xs text-ink-muted">
            Join JMBTicket to book tickets and manage your events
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
            <span className="label-v2">Account Type *</span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setAccountType("CUSTOMER")}
                className={`p-3 rounded-sm border text-left transition-colors ${
                  accountType === "CUSTOMER"
                    ? "border-amber bg-amber/10 text-ink"
                    : "border-line bg-paper text-ink-muted hover:text-ink"
                }`}
              >
                <div className="text-xs font-bold">Attendee</div>
                <div className="text-[11px] opacity-80">Buy & view tickets</div>
              </button>
              <button
                type="button"
                onClick={() => setAccountType("ORGANIZER")}
                className={`p-3 rounded-sm border text-left transition-colors ${
                  accountType === "ORGANIZER"
                    ? "border-amber bg-amber/10 text-ink"
                    : "border-line bg-paper text-ink-muted hover:text-ink"
                }`}
              >
                <div className="text-xs font-bold">Event Organizer</div>
                <div className="text-[11px] opacity-80">Create & sell tickets</div>
              </button>
            </div>
          </div>

          {accountType === "ORGANIZER" && (
            <div>
              <label htmlFor="organizationName" className="label-v2">
                Organization / Brand Name *
              </label>
              <input
                id="organizationName"
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                placeholder="e.g. Lagos Live Events"
                className="field-v2 bg-paper"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="firstName" className="label-v2">
                First Name *
              </label>
              <input
                id="firstName"
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Jane"
                className="field-v2 bg-paper"
              />
            </div>
            <div>
              <label htmlFor="lastName" className="label-v2">
                Last Name *
              </label>
              <input
                id="lastName"
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Doe"
                className="field-v2 bg-paper"
              />
            </div>
          </div>

          <div>
            <label htmlFor="email" className="label-v2">
              Email Address *
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@example.com"
              className="field-v2 bg-paper"
            />
          </div>

          <div>
            <label htmlFor="phone" className="label-v2">
              Phone Number (Optional)
            </label>
            <input
              id="phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1234567890"
              className="field-v2 bg-paper"
            />
          </div>

          <div>
            <label htmlFor="password" className="label-v2">
              Password *
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="field-v2 bg-paper"
            />
          </div>

          <div>
            <label htmlFor="passwordConfirmation" className="label-v2">
              Confirm Password *
            </label>
            <input
              id="passwordConfirmation"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={passwordConfirmation}
              onChange={(e) => setPasswordConfirmation(e.target.value)}
              placeholder="Repeat password"
              className="field-v2 bg-paper"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn-v2 btn-v2--primary w-full mt-2"
          >
            {loading ? "Creating account..." : "Create Account"}
          </button>
        </form>

        <div className="pt-4 text-center border-t border-line text-xs text-ink-muted">
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-bold text-accent hover:underline"
          >
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
