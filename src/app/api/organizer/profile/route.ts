import { NextRequest } from "next/server";
import { requireOrganizerRole } from "@/lib/auth/authorization";
import { getOrCreateOrganizerProfile } from "@/lib/events/event-service";
import { requireValidOrigin } from "@/lib/auth/csrf";
import { apiSuccess } from "@/lib/api/api-response";
import { withErrorHandler } from "@/lib/api/error-handler";
import { prisma } from "@/lib/prisma";
import { isCleanDisplayName } from "@/lib/validations/auth.schema";
import {
  isValidOptionalOrganizerAvatar,
  normalizeOptionalOrganizerAvatar,
} from "@/lib/media/avatar-image";
import { z } from "zod";

export const dynamic = "force-dynamic";

const organizerProfileSchema = z
  .object({
    organizationName: z
      .string()
      .trim()
      .min(2)
      .max(100)
      .refine(
        isCleanDisplayName,
        "Organization name cannot contain HTML tags or links."
      ),
    description: z.string().trim().max(1000).optional().nullable(),
    contactEmail: z.string().trim().email(),
    contactPhone: z.string().trim().optional().nullable(),
    website: z.string().trim().url().optional().nullable().or(z.literal("")),
    logoUrl: z
      .string()
      .trim()
      .max(750_000, "Avatar image is too large.")
      .optional()
      .nullable()
      .or(z.literal(""))
      .refine(
        isValidOptionalOrganizerAvatar,
        "Avatar must be a valid PNG, JPEG, or WebP image (512 KB max) or HTTPS URL."
      ),
  })
  .strict();

export const GET = withErrorHandler(async (req: NextRequest) => {
  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const user = await requireOrganizerRole(bearerToken);
  const profile = await getOrCreateOrganizerProfile(user.id, user);

  return apiSuccess(profile);
});

export const POST = withErrorHandler(async (req: NextRequest) => {
  requireValidOrigin(req);

  const authHeader = req.headers.get("authorization");
  const bearerToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : undefined;

  const user = await requireOrganizerRole(bearerToken);
  const currentProfile = await getOrCreateOrganizerProfile(user.id, user);

  const body = await req.json();
  const validated = organizerProfileSchema.parse(body);

  const updated = await prisma.organizerProfile.update({
    where: { id: currentProfile.id },
    data: {
      organizationName: validated.organizationName,
      description: validated.description || null,
      contactEmail: validated.contactEmail,
      contactPhone: validated.contactPhone || null,
      website: validated.website || null,
      logoUrl: normalizeOptionalOrganizerAvatar(validated.logoUrl),
    },
  });

  return apiSuccess(updated);
});
