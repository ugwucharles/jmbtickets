import { NextRequest } from "next/server";
import { revokeCurrentSession } from "@/lib/auth/session";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";

export const POST = withErrorHandler(async (req: NextRequest) => {
  // Enforce CSRF Origin validation
  requireValidOrigin(req);

  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  await revokeCurrentSession(bearerToken);

  return apiSuccess({
    message: "Logged out successfully.",
  });
});
