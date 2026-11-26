"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

interface TicketQrCodeProps {
  payload: string;
  ticketNumber: string;
  size?: number;
  className?: string;
}

export function TicketQrCode({
  payload,
  ticketNumber,
  size = 220,
  className = "",
}: TicketQrCodeProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(payload, {
      width: size,
      margin: 3,
      errorCorrectionLevel: "L",
      color: {
        dark: "#0f0e0c",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (active) {
          setDataUrl(url);
          setError(false);
        }
      })
      .catch(() => {
        if (active) setError(true);
      });

    return () => {
      active = false;
    };
  }, [payload, size]);

  if (error) {
    return (
      <div
        className={`flex items-center justify-center bg-paper-alt border border-line rounded-sm text-xs text-critical p-4 ${className}`}
        style={{ width: size, height: size }}
      >
        Unable to render QR code
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        className={`flex items-center justify-center bg-paper-alt border border-line rounded-sm animate-pulse ${className}`}
        style={{ width: size, height: size }}
      >
        <span className="text-[11px] text-ink-muted">Generating QR...</span>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={dataUrl}
      alt={`Ticket QR Code for ${ticketNumber}`}
      width={size}
      height={size}
      className={`rounded-sm border border-line bg-white ${className}`}
    />
  );
}
