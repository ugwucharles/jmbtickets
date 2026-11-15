import { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { UnauthorizedError } from "@/lib/api/api-error";

export const dynamic = "force-dynamic";

export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const user = await getCurrentUser(bearerToken);

  if (!user) {
    throw new UnauthorizedError("You are not authenticated.");
  }

  return apiSuccess({
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      role: user.role,
      emailVerified: user.emailVerified,
      organizerProfile: user.organizerProfile,
      createdAt: user.createdAt,
    },
  });
});
