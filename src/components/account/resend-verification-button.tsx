"use client";

import { useEffect, useState } from "react";

interface ResendVerificationButtonProps {
  /** Optional email address for unauthenticated resend flows (e.g. expired link on /verify-email). */
  email?: string;
  variant?: "primary" | "outline" | "link";
  className?: string;
  onSuccess?: (message: string) => void;
  onError?: (message: string) => void;
}

export function ResendVerificationButton({
  email,
  variant = "outline",
  className = "",
  onSuccess,
  onError,
}: ResendVerificationButtonProps) {
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleResend = async () => {
    if (sending || cooldown > 0) return;
    setSending(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(email ? { email } : {}),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok || !data?.success) {
        const retryAfter =
          typeof data?.error?.details?.retryAfter === "number"
            ? data.error.details.retryAfter
            : 0;
        if (retryAfter > 0) {
          setCooldown(Math.min(retryAfter, 600));
        }
        const msg =
          data?.error?.message ||
          "Could not resend verification email. Please try again.";
        setFeedback({ type: "error", text: msg });
        onError?.(msg);
        return;
      }

      const msg =
        data.data?.message ||
        "We have sent a new verification email. The link expires in 10 minutes.";
      setFeedback({ type: "success", text: msg });
      setCooldown(60);
      onSuccess?.(msg);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Network error while resending email.";
      setFeedback({ type: "error", text: msg });
      onError?.(msg);
    } finally {
      setSending(false);
    }
  };

  const buttonClass =
    variant === "link"
      ? `text-xs font-bold text-accent hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer ${className}`
      : variant === "primary"
      ? `btn-v2 btn-v2--primary btn-v2--sm ${className}`
      : `btn-v2 btn-v2--outline btn-v2--sm ${className}`;

  const label = sending
    ? "Sending verification email..."
    : cooldown > 0
    ? `Resend email in ${cooldown}s`
    : "Resend verification email";

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleResend}
        disabled={sending || cooldown > 0}
        className={buttonClass}
      >
        {label}
      </button>
      {feedback && (
        <p
          role={feedback.type === "error" ? "alert" : "status"}
          className={`text-xs font-medium ${
            feedback.type === "success" ? "text-positive" : "text-critical"
          }`}
        >
          {feedback.text}
        </p>
      )}
    </div>
  );
}
