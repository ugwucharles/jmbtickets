"use client";

import { useCallback, useEffect, useState } from "react";

type QrAccessStatus = "NONE" | "PENDING" | "APPROVED";

interface QrAccessGateProps {
  children: React.ReactNode;
}

/**
 * Wraps organizer QR Scanner and Event Entrance Agents pages.
 * If the signed-in user is an ORGANIZER without APPROVED qrAccessStatus,
 * blurs the underlying page and presents a modal to request access from Admin
 * (or displays a Pending Review status once requested).
 */
export function QrAccessGate({ children }: QrAccessGateProps) {
  const [status, setStatus] = useState<QrAccessStatus | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/organizer/qr-access", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setStatus("APPROVED");
        return;
      }
      const json = await res.json();
      if (json.success && json.data) {
        setRole(json.data.role);
        setStatus(json.data.qrAccessStatus as QrAccessStatus);
      } else {
        setStatus("APPROVED");
      }
    } catch {
      setStatus("APPROVED");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleRequestAccess = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/organizer/qr-access", {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(
          json.error?.message || "Failed to submit access request."
        );
      }
      setStatus(json.data.qrAccessStatus as QrAccessStatus);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to submit request."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isLocked =
    !loading && role === "ORGANIZER" && status !== null && status !== "APPROVED";

  if (!isLocked) {
    return <>{children}</>;
  }

  return (
    <div className="relative min-h-[75vh]">
      {/* Blurred underlying page */}
      <div
        className="blur-md pointer-events-none select-none opacity-60 transition-all"
        aria-hidden="true"
      >
        {children}
      </div>

      {/* Centered Request / Pending Modal */}
      <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-ink/40 backdrop-blur-xs">
        <div
          role="dialog"
          aria-modal="true"
          className="w-full max-w-md card-v2 bg-paper p-6 sm:p-8 shadow-2xl border border-line-strong text-center space-y-4"
        >
          <div className="mx-auto w-14 h-14 rounded-full bg-amber/15 border border-amber/30 flex items-center justify-center text-2xl">
            {status === "PENDING" ? "⏳" : "🔐"}
          </div>

          {status === "PENDING" ? (
            <>
              <span className="badge-v2 badge-v2--amber inline-block">
                Request Pending
              </span>
              <h2 className="font-display text-xl sm:text-2xl font-extrabold text-ink">
                QR &amp; Entrance Agents Request Pending
              </h2>
              <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">
                Your request for QR ticket scanner and event entrance agent privileges has been sent to the platform administrator and is currently{" "}
                <strong className="text-ink">pending approval</strong>. Once granted, this page will unlock automatically.
              </p>
              <button
                type="button"
                onClick={() => void loadStatus()}
                className="btn-v2 btn-v2--outline btn-v2--sm w-full"
              >
                Check Approval Status
              </button>
            </>
          ) : (
            <>
              <span className="badge-v2 badge-v2--neutral inline-block">
                Admin Approval Required
              </span>
              <h2 className="font-display text-xl sm:text-2xl font-extrabold text-ink">
                Request QR Privilege &amp; Event Entrance Agents
              </h2>
              <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">
                Organizers do not have QR check-in privileges enabled by default. Request access from the administrator to unlock the QR ticket scanner and manage event entrance agents.
              </p>

              {error && (
                <div className="p-3 rounded-sm bg-critical/10 border border-critical/30 text-xs text-critical">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleRequestAccess()}
                className="btn-v2 btn-v2--primary w-full py-3 font-bold"
              >
                {submitting
                  ? "Submitting Request..."
                  : "Request QR Privilege & Entrance Agents"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
