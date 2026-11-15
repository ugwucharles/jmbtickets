"use client";

import { useState, useEffect, Suspense } from "react";
import Link from "next/link";
import Image from "next/image";
import { useSearchParams } from "next/navigation";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  // State: "checking" -> "ready" (shows button) -> "verifying" -> "success" | "error"
  const [phase, setPhase] = useState<
    "checking" | "ready" | "verifying" | "success" | "error"
  >(token ? "checking" : "error");
  const [email, setEmail] = useState<string>("");
  const [message, setMessage] = useState<string>(
    token
      ? "Validating verification link..."
      : "No verification token found in URL."
  );

  // Step 1: Safe read-only inspection on mount (does NOT consume token)
  useEffect(() => {
    if (!token) return;

    let mounted = true;
    fetch(`/api/auth/verify-email?token=${encodeURIComponent(token)}`)
      .then((res) => res.json())
      .then((data) => {
        if (!mounted) return;
        if (data.success && data.data?.valid) {
          setEmail(data.data.email || "");
          setPhase("ready");
          setMessage("Your email address is ready for verification.");
        } else {
          setPhase("error");
          setMessage(
            data.error?.message ||
              "Verification link is invalid or has expired."
          );
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setPhase("error");
        setMessage(
          err instanceof Error
            ? err.message
            : "Failed to validate verification link."
        );
      });

    return () => {
      mounted = false;
    };
  }, [token]);

  // Step 2: User-initiated confirmation (consumes token atomically via POST)
  const handleConfirm = async () => {
    if (!token) return;
    setPhase("verifying");

    try {
      const res = await fetch("/api/auth/verify-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setPhase("success");
        setMessage("Your email address has been successfully verified!");
      } else {
        setPhase("error");
        setMessage(
          data.error?.message ||
            "Verification failed. The token may have already been used or expired."
        );
      }
    } catch (err) {
      setPhase("error");
      setMessage(
        err instanceof Error
          ? err.message
          : "An unexpected error occurred during verification."
      );
    }
  };

  return (
    <div className="w-full max-w-md p-8 sm:p-10 space-y-6 card-v2 bg-paper shadow-sm text-center">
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

      <div className="space-y-2">
        <h1 className="font-display text-2xl font-bold text-ink">
          Verify Email Address
        </h1>
        {email && (
          <p className="text-xs text-ink-muted">
            Verifying account for <strong className="text-ink">{email}</strong>
          </p>
        )}
      </div>

      {phase === "checking" && (
        <div className="space-y-4 py-6">
          <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-ink-muted">{message}</p>
        </div>
      )}

      {phase === "ready" && (
        <div className="space-y-4 py-4">
          <p className="text-sm text-ink-soft">{message}</p>
          <button
            type="button"
            onClick={handleConfirm}
            className="btn-v2 btn-v2--primary w-full"
          >
            Confirm Email Verification
          </button>
        </div>
      )}

      {phase === "verifying" && (
        <div className="space-y-4 py-6">
          <div className="w-8 h-8 border-2 border-amber border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs text-ink-muted">
            Processing verification and updating account...
          </p>
        </div>
      )}

      {phase === "success" && (
        <div className="space-y-4 py-4">
          <div className="w-12 h-12 bg-positive/10 text-positive rounded-full flex items-center justify-center mx-auto text-xl font-bold">
            ✓
          </div>
          <p className="text-sm text-positive font-semibold">{message}</p>
          <div className="pt-2">
            <Link
              href="/login"
              className="btn-v2 btn-v2--primary w-full"
            >
              Sign In to JMBTicket
            </Link>
          </div>
        </div>
      )}

      {phase === "error" && (
        <div className="space-y-4 py-4">
          <div className="w-12 h-12 bg-critical/10 text-critical rounded-full flex items-center justify-center mx-auto text-xl font-bold">
            ✕
          </div>
          <p className="text-sm text-critical font-medium">{message}</p>
          <div className="pt-2">
            <Link
              href="/login"
              className="btn-v2 btn-v2--outline w-full"
            >
              Back to Sign In
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center p-4 bg-paper text-ink-soft">
      <Suspense
        fallback={
          <div className="text-sm text-ink-muted">Loading verification...</div>
        }
      >
        <VerifyEmailContent />
      </Suspense>
    </div>
  );
}
