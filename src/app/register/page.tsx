"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { notifyAuthChanged } from "@/lib/auth/use-auth-session";
import { ResendVerificationButton } from "@/components/account/resend-verification-button";
import { AvatarUploadField } from "@/components/ui/avatar-upload-field";

export default function RegisterPage() {
  const [organizationName, setOrganizationName] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (organizationName.trim().length < 2) {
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
          accountType: "ORGANIZER",
          organizationName: organizationName.trim(),
          logoUrl: logoUrl || undefined,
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
      setRegisteredEmail(data.data?.user?.email || email.trim().toLowerCase());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred."
      );
    } finally {
      setLoading(false);
    }
  }

  if (registeredEmail) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center p-4 bg-paper-alt text-ink-soft">
        <div className="w-full max-w-md p-8 sm:p-10 space-y-6 card-v2 bg-paper shadow-sm text-center my-8">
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

          <div className="w-14 h-14 rounded-full bg-amber-tint border border-amber/40 text-accent flex items-center justify-center mx-auto">
            <svg className="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.9}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-ink">
              We have sent an email to verify your account
            </h1>
            <p className="text-sm text-ink-soft leading-relaxed">
              Check your inbox at{" "}
              <strong className="text-ink">{registeredEmail}</strong> and click the
              verification link to activate your organizer account.
            </p>
          </div>

          <div className="p-3.5 rounded-sm bg-amber-tint border border-amber/40 text-xs text-accent font-medium">
            This verification link expires in <strong>10 minutes</strong>. If you don&apos;t
            see the email, check your spam folder or resend below.
          </div>

          <div className="pt-1 flex flex-col items-center gap-3">
            <ResendVerificationButton
              email={registeredEmail}
              variant="outline"
              className="w-full justify-center"
            />
            <Link
              href="/organizer/dashboard"
              className="btn-v2 btn-v2--primary w-full justify-center"
            >
              Continue to Organizer Dashboard →
            </Link>
            <Link
              href="/profile"
              className="text-xs font-semibold text-ink-muted hover:text-ink"
            >
              Go to Account Settings
            </Link>
          </div>
        </div>
      </div>
    );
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
            Create an Organizer Account
          </h1>
          <p className="text-xs text-ink-muted">
            Sell tickets, host events, and manage payouts on JMBTicket.
            <br />
            <span className="text-ink/80 italic font-medium">
              (Attendees can purchase tickets directly without an account)
            </span>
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
          <AvatarUploadField
            value={logoUrl}
            onChange={setLogoUrl}
            fallbackLabel={organizationName || firstName || "O"}
            label="Brand Avatar / Profile Photo (Optional)"
            disabled={loading}
          />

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
              Official Email Address *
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
              placeholder="+234 800 000 0000"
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
            {loading ? "Creating organizer account..." : "Register as Organizer"}
          </button>
        </form>

        <div className="pt-4 text-center border-t border-line text-xs text-ink-muted">
          Already an organizer or admin?{" "}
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
