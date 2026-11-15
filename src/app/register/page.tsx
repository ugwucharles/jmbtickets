"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";

export default function RegisterPage() {
  const router = useRouter();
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

    if (password !== passwordConfirmation) {
      setError("Passwords do not match.");
      return;
    }

    setLoading(true);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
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

      router.push("/profile");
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
