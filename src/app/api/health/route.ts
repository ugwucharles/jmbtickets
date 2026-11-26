import { NextResponse } from "next/server";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { APP_CONFIG } from "@/constants";

export const dynamic = "force-dynamic";
export const preferredRegion = "fra1";

export const GET = withErrorHandler(async () => {
  return apiSuccess({
    status: "healthy",
    app: APP_CONFIG.name,
    version: APP_CONFIG.version,
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || "development",
  });
});
