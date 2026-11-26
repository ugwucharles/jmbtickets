"use client";

interface QrAccessGateProps {
  children: React.ReactNode;
}

/**
 * QR approval gating is currently disabled so all active organizers can access
 * the QR scanner and event entrance agent management directly.
 */
export function QrAccessGate({ children }: QrAccessGateProps) {
  return <>{children}</>;
}
