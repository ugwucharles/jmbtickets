"use client";

import { useRef, useState } from "react";

interface BannerUploadFieldProps {
  value: string;
  onChange: (value: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
  disabled?: boolean;
}

const ACCEPTED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
]);
const TARGET_UPLOAD_BYTES = 900 * 1024;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const CLIENT_OPTIMIZE_THRESHOLD = 700 * 1024;
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

function resolveNormalizedMime(file: File): "image/png" | "image/jpeg" | "image/webp" | null {
  const rawType = (file.type || "").toLowerCase().trim();
  if (rawType === "image/jpg" || rawType === "image/jpeg") return "image/jpeg";
  if (rawType === "image/png") return "image/png";
  if (rawType === "image/webp") return "image/webp";

  const lowerName = (file.name || "").toLowerCase();
  if (lowerName.endsWith(".png")) return "image/png";
  if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")) return "image/jpeg";
  if (lowerName.endsWith(".webp")) return "image/webp";
  return null;
}

function sanitizeSafeUploadFileName(
  rawName: string,
  mime: "image/png" | "image/jpeg" | "image/webp"
): string {
  const ext =
    mime === "image/webp" ? ".webp" : mime === "image/png" ? ".png" : ".jpg";
  const base = (rawName || "banner")
    .replace(/\.[^.]+$/, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${base || "banner"}${ext}`;
}

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Could not read image file."));
      }
    };
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.readAsDataURL(file);
  });
}

async function prepareBannerFile(
  file: File,
  detectedMime: "image/png" | "image/jpeg" | "image/webp"
): Promise<File> {
  if (file.size <= CLIENT_OPTIMIZE_THRESHOLD && ACCEPTED_MIME_TYPES.has(detectedMime)) {
    return new File([file], sanitizeSafeUploadFileName(file.name, detectedMime), {
      type: detectedMime,
    });
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () =>
        reject(new Error("Could not decode the selected image file."));
      image.src = objectUrl;
    });

    const preferredOutputMime =
      detectedMime === "image/webp" ? "image/webp" : "image/jpeg";

    for (const maxWidth of [1600, 1200, 960]) {
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const targetWidth = Math.max(1, Math.round(img.width * scale));
      const targetHeight = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        throw new Error("Unable to optimize image in this browser.");
      }
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      for (const quality of [0.85, 0.72, 0.58]) {
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, preferredOutputMime, quality)
        );
        if (blob && blob.size <= TARGET_UPLOAD_BYTES) {
          const actualMime = (
            blob.type === "image/webp" ||
            blob.type === "image/png" ||
            blob.type === "image/jpeg"
              ? blob.type
              : preferredOutputMime
          ) as "image/png" | "image/jpeg" | "image/webp";
          return new File(
            [blob],
            sanitizeSafeUploadFileName(file.name, actualMime),
            { type: actualMime }
          );
        }
      }
    }

    if (file.size <= MAX_UPLOAD_BYTES) {
      return new File([file], sanitizeSafeUploadFileName(file.name, detectedMime), {
        type: detectedMime,
      });
    }

    throw new Error(
      "Image is still larger than 2 MB after optimization. Please choose a smaller image file."
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function BannerUploadField({
  value,
  onChange,
  onUploadingChange,
  disabled = false,
}: BannerUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [fileLabel, setFileLabel] = useState<string | null>(null);

  const setUploadBusy = (busy: boolean) => {
    setUploading(busy);
    onUploadingChange?.(busy);
  };

  const handleFile = async (file: File | undefined | null) => {
    if (!file || disabled || uploading) return;

    setUploadError(null);

    const detectedMime = resolveNormalizedMime(file);
    if (!detectedMime) {
      setUploadError(
        "Unsupported file type. Please upload a PNG, JPEG, or WebP image file."
      );
      return;
    }

    if (file.size > MAX_SOURCE_BYTES) {
      setUploadError(
        "Selected file is too large (max 15 MB before automatic optimization)."
      );
      return;
    }

    setUploadBusy(true);
    try {
      const prepared = await prepareBannerFile(file, detectedMime);
      const dataUrl = await fileToDataUrl(prepared);

      const res = await fetch("/api/organizer/events/banner", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl }),
      });

      const rawText = await res.text();
      let json: {
        success?: boolean;
        data?: { bannerUrl?: string; sizeBytes?: number };
        error?: { message?: string };
      } | null = null;
      try {
        json = JSON.parse(rawText);
      } catch {
        json = null;
      }

      if (res.status === 401) {
        throw new Error(
          "Your session expired or you are not signed in. Please sign in and reload this page."
        );
      }

      if (!res.ok || !json?.success || !json.data?.bannerUrl) {
        throw new Error(
          json?.error?.message ||
            (res.status === 413
              ? "Banner image exceeds upload size limit. Please try a smaller image."
              : `Failed to upload event banner image (HTTP ${res.status}).`)
        );
      }

      onChange(json.data.bannerUrl);
      const sizeKb = Math.max(
        1,
        Math.round((json.data.sizeBytes || prepared.size) / 1024)
      );
      setFileLabel(`${file.name} (${sizeKb} KB)`);
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : "Failed to upload event banner image."
      );
    } finally {
      setUploadBusy(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  };

  return (
    <div id="flyer" className="space-y-3">
      <label className="label-v2">Event Flyer / Banner Image (File Upload Only)</label>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
        disabled={disabled || uploading}
        onChange={(e) => void handleFile(e.target.files?.[0])}
        className="hidden"
      />

      {value ? (
        <div className="border border-line rounded-sm overflow-hidden bg-paper-warm">
          <div className="relative h-48 sm:h-56 w-full bg-paper-deep border-b border-line">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={value}
              src={value}
              alt="Event banner preview"
              className="w-full h-full object-cover"
            />
            {uploading && (
              <div className="absolute inset-0 bg-ink/50 flex items-center justify-center text-white text-xs font-semibold">
                Uploading replacement banner...
              </div>
            )}
          </div>
          <div className="p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-ink-muted truncate">
              {fileLabel ? `Uploaded: ${fileLabel}` : "Uploaded banner image ready"}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={disabled || uploading}
                onClick={() => inputRef.current?.click()}
                className="btn-v2 btn-v2--primary btn-v2--sm"
              >
                {uploading ? "Uploading..." : "Replace Flyer"}
              </button>
              <button
                type="button"
                disabled={disabled || uploading}
                onClick={() => {
                  onChange("");
                  setFileLabel(null);
                  setUploadError(null);
                }}
                className="btn-v2 btn-v2--sm border border-critical/30 text-critical hover:bg-critical/10 bg-paper"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => !disabled && !uploading && inputRef.current?.click()}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !disabled && !uploading) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled && !uploading) setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragActive(false);
            void handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`border-2 border-dashed rounded-sm p-6 text-center transition-colors cursor-pointer ${
            dragActive
              ? "border-amber bg-amber/10"
              : "border-line hover:border-amber bg-paper-warm"
          } ${disabled || uploading ? "opacity-60 cursor-not-allowed" : ""}`}
        >
          <div className="space-y-2">
            <div className="text-sm font-semibold text-ink">
              {uploading
                ? "Uploading banner image..."
                : "Click to choose a banner image or drag and drop"}
            </div>
            <p className="text-xs text-ink-muted">
              Manual file upload only (PNG, JPEG, or WebP up to 2 MB; external image URLs are disabled).
            </p>
            <div>
              <span className="btn-v2 btn-v2--secondary btn-v2--sm inline-block mt-1">
                {uploading ? "Uploading..." : "Choose Image File"}
              </span>
            </div>
          </div>
        </div>
      )}

      {uploadError && (
        <p role="alert" className="text-xs text-critical font-medium">
          {uploadError}
        </p>
      )}
    </div>
  );
}
