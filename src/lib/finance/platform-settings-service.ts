import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  CommissionRule,
  DEFAULT_COMMISSION_RULE,
  koboToNairaString,
} from "@/lib/finance/fee-calculator";
import {
  UpdateCommissionSettingsInput,
  updateCommissionSettingsSchema,
} from "@/lib/validations/finance.schema";

export const COMMISSION_CONFIG_KEY = "commission_config";

interface StoredCommissionConfig {
  rateBps: number;
  flatFeeKobo: string;
  minPaidTicketPriceKobo: string;
  currency: "NGN";
}

export interface CommissionSettingsDTO {
  rateBps: number;
  ratePercent: string;
  flatFeeKobo: string;
  flatFeeNaira: string;
  minPaidTicketPriceKobo: string;
  minPaidTicketPriceNaira: string;
  currency: "NGN";
  updatedAt: string | null;
  updatedBy: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
  } | null;
}

function parseStoredRule(value: unknown): CommissionRule {
  if (!value || typeof value !== "object") {
    return DEFAULT_COMMISSION_RULE;
  }
  const obj = value as Record<string, unknown>;
  const rateBps =
    typeof obj.rateBps === "number" && Number.isInteger(obj.rateBps)
      ? obj.rateBps
      : DEFAULT_COMMISSION_RULE.rateBps;

  const flatFeeKobo =
    typeof obj.flatFeeKobo === "string" || typeof obj.flatFeeKobo === "number"
      ? BigInt(obj.flatFeeKobo)
      : DEFAULT_COMMISSION_RULE.flatFeeKobo;

  const minPaidTicketPriceKobo =
    typeof obj.minPaidTicketPriceKobo === "string" ||
    typeof obj.minPaidTicketPriceKobo === "number"
      ? BigInt(obj.minPaidTicketPriceKobo)
      : DEFAULT_COMMISSION_RULE.minPaidTicketPriceKobo;

  return {
    rateBps,
    flatFeeKobo,
    minPaidTicketPriceKobo,
    currency: "NGN",
  };
}

export class PlatformSettingsService {
  /**
   * Returns the active commission rule in integer kobo (`BigInt`),
   * seeding the default `commission_config` row if not yet present.
   */
  static async getCommissionRule(): Promise<CommissionRule> {
    const existing = await prisma.platformSetting.findUnique({
      where: { key: COMMISSION_CONFIG_KEY },
    });

    if (!existing) {
      const seeded = await prisma.platformSetting.upsert({
        where: { key: COMMISSION_CONFIG_KEY },
        update: {},
        create: {
          key: COMMISSION_CONFIG_KEY,
          value: {
            rateBps: DEFAULT_COMMISSION_RULE.rateBps,
            flatFeeKobo: DEFAULT_COMMISSION_RULE.flatFeeKobo.toString(),
            minPaidTicketPriceKobo:
              DEFAULT_COMMISSION_RULE.minPaidTicketPriceKobo.toString(),
            currency: "NGN",
          } satisfies StoredCommissionConfig as unknown as Prisma.InputJsonValue,
          description:
            "Platform ticket commission configuration (basis points + per-paid-ticket fixed fee in kobo).",
        },
      });
      return parseStoredRule(seeded.value);
    }

    return parseStoredRule(existing.value);
  }

  /**
   * Returns formatted commission settings and recent audit history for SUPER_ADMIN UI.
   */
  static async getAdminCommissionSettings() {
    const rule = await this.getCommissionRule();
    const record = await prisma.platformSetting.findUnique({
      where: { key: COMMISSION_CONFIG_KEY },
      include: {
        updatedBy: {
          select: { id: true, email: true, firstName: true, lastName: true },
        },
      },
    });

    const auditHistory = await prisma.auditLog.findMany({
      where: {
        action: "PLATFORM_SETTINGS_UPDATED",
        entityType: "PlatformSetting",
      },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        metadata: true,
        createdAt: true,
        user: {
          select: { id: true, email: true, firstName: true, lastName: true },
        },
      },
    });

    const settings: CommissionSettingsDTO = {
      rateBps: rule.rateBps,
      ratePercent: (rule.rateBps / 100).toFixed(2),
      flatFeeKobo: rule.flatFeeKobo.toString(),
      flatFeeNaira: koboToNairaString(rule.flatFeeKobo),
      minPaidTicketPriceKobo: rule.minPaidTicketPriceKobo.toString(),
      minPaidTicketPriceNaira: koboToNairaString(rule.minPaidTicketPriceKobo),
      currency: "NGN",
      updatedAt: record?.updatedAt ? record.updatedAt.toISOString() : null,
      updatedBy: record?.updatedBy || null,
    };

    return {
      settings,
      auditHistory: auditHistory.map((row) => ({
        id: row.id,
        createdAt: row.createdAt.toISOString(),
        actor: row.user,
        metadata: row.metadata,
      })),
    };
  }

  /**
   * Updates the platform commission settings atomically with strict validation and AuditLog.
   * Only affects future bookings; historical snapshots remain untouched.
   */
  static async updateCommissionSettings(
    input: UpdateCommissionSettingsInput,
    actorUserId: string
  ): Promise<CommissionSettingsDTO> {
    const validated = updateCommissionSettingsSchema.parse(input);
    const previousRule = await this.getCommissionRule();

    const nextStored: StoredCommissionConfig = {
      rateBps: validated.rateBps,
      flatFeeKobo: validated.flatFeeKobo.toString(),
      minPaidTicketPriceKobo: validated.minPaidTicketPriceKobo.toString(),
      currency: "NGN",
    };

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.platformSetting.upsert({
        where: { key: COMMISSION_CONFIG_KEY },
        update: {
          value: nextStored as unknown as Prisma.InputJsonValue,
          updatedById: actorUserId,
        },
        create: {
          key: COMMISSION_CONFIG_KEY,
          value: nextStored as unknown as Prisma.InputJsonValue,
          description:
            "Platform ticket commission configuration (basis points + per-paid-ticket fixed fee in kobo).",
          updatedById: actorUserId,
        },
        include: {
          updatedBy: {
            select: { id: true, email: true, firstName: true, lastName: true },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: "PLATFORM_SETTINGS_UPDATED",
          entityType: "PlatformSetting",
          entityId: saved.id,
          metadata: {
            key: COMMISSION_CONFIG_KEY,
            before: {
              rateBps: previousRule.rateBps,
              flatFeeKobo: previousRule.flatFeeKobo.toString(),
              minPaidTicketPriceKobo:
                previousRule.minPaidTicketPriceKobo.toString(),
            },
            after: nextStored,
          } as unknown as Prisma.InputJsonValue,
        },
      });

      return saved;
    });

    const nextRule = parseStoredRule(updated.value);
    return {
      rateBps: nextRule.rateBps,
      ratePercent: (nextRule.rateBps / 100).toFixed(2),
      flatFeeKobo: nextRule.flatFeeKobo.toString(),
      flatFeeNaira: koboToNairaString(nextRule.flatFeeKobo),
      minPaidTicketPriceKobo: nextRule.minPaidTicketPriceKobo.toString(),
      minPaidTicketPriceNaira: koboToNairaString(nextRule.minPaidTicketPriceKobo),
      currency: "NGN",
      updatedAt: updated.updatedAt.toISOString(),
      updatedBy: updated.updatedBy || null,
    };
  }
}
