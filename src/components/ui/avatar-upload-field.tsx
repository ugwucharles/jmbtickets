"use client";

import { useId, useRef, useState } from "react";

interface AvatarUploadFieldProps {
  value: string;
  onChange: (nextDataUrl: string) => void;
  fallbackLabel?: string;
  label?: string;
  helperText?: string;
  disabled?: boolean;
}

const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_SOURCE_BYTES = 10 * 1024 * 1024; // 10 MB source limit before client resize
const TARGET_SIZE = 256; // 256x256 square avatar (~10-20 KB WebP/JPEG)

async function compressSquareAvatar(file: File): Promise<string> {
  if (!ACCEPTED_TYPES.includes(file.type)) {
    throw new Error("Please select a PNG, JPG, or WebP image.");
  }
  if (file.size <= 0) {
    throw new Error("Selected image file is empty.");
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error("Source image must be 10 MB or smaller.");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read selected image."));
      el.src = objectUrl;
    });

    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    if (!sw || !sh) {
      throw new Error("Invalid image dimensions.");
    }

    // Center-crop square
    const side = Math.min(sw, sh);
    const sx = Math.floor((sw - side) / 2);
    const sy = Math.floor((sh - side) / 2);

    const canvas = document.createElement("canvas");
    canvas.width = TARGET_SIZE;
    canvas.height = TARGET_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Image processing is unavailable in this browser.");
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    // Preserve transparency for PNG/WebP if present; otherwise draw cleanly
    ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_SIZE, TARGET_SIZE);

    // Prefer WebP (smaller & supports transparency), fall back to JPEG
    let output = canvas.toDataURL("image/webp", 0.86);
    if (!output.startsWith("data:image/webp")) {
      output = canvas.toDataURL("image/jpeg", 0.86);
    }

    return output;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function AvatarUploadField({
  value,
  onChange,
  fallbackLabel = "O",
  label = "Organizer Avatar / Brand Logo (Optional)",
  helperText = "PNG, JPG or WebP · automatically center-cropped into a crisp square avatar.",
  disabled = false,
}: AvatarUploadFieldProps) {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const initial = (fallbackLabel.trim().charAt(0) || "O").toUpperCase();

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setProcessing(true);
    setLocalError(null);
    try {
      const dataUrl = await compressSquareAvatar(file);
      onChange(dataUrl);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : "Unable to process image."
      );
    } finally {
      setProcessing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="label-v2">
        {label}
      </label>

      <div className="flex items-center gap-3.5 p-3 rounded-md border border-line bg-paper-alt">
        <div className="w-14 h-14 rounded-full overflow-hidden border border-line-strong bg-ink text-paper flex items-center justify-center font-display font-bold text-lg uppercase shrink-0">
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={value}
              alt="Organizer avatar preview"
              className="w-full h-full object-cover"
            />
          ) : (
            <span>{initial}</span>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor={inputId}
              className={`btn-v2 btn-v2--outline btn-v2--sm ${
                disabled || processing
                  ? "opacity-50 pointer-events-none"
                  : "cursor-pointer"
              }`}
            >
              {processing
                ? "Processing..."
                : value
                ? "Change Avatar"
                : "Upload Avatar"}
            </label>

            {value && (
              <button
                type="button"
                disabled={disabled || processing}
                onClick={() => {
                  setLocalError(null);
                  onChange("");
                }}
                className="text-xs font-semibold text-critical hover:underline cursor-pointer disabled:opacity-50"
              >
                Remove
              </button>
            )}
          </div>

          <p className="text-[11px] text-ink-muted leading-snug">
            {helperText}
          </p>
        </div>

        <input
          ref={fileInputRef}
          id={inputId}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={disabled || processing}
          onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
          className="sr-only"
        />
      </div>

      {localError && (
        <p role="alert" className="text-xs text-critical font-medium">
          {localError}
        </p>
      )}
    </div>
  );
}
