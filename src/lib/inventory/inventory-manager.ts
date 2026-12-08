import { Prisma, PrismaClient } from "@prisma/client";
import { BadRequestError, ConflictError } from "@/lib/api/api-error";

export type PrismaTransactionClient = Omit<
  PrismaClient,
  "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
>;

export interface InventoryReservationItem {
  ticketTypeId: string;
  quantity: number;
}

/**
 * ==============================================================================
 * ATOMIC DATABASE-LEVEL INVENTORY CONCURRENCY ENGINE
 * ==============================================================================
 *
 * INVENTORY INVARIANTS:
 * ---------------------
 * For every TicketType row at all times:
 *   1. totalCapacity >= 1
 *   2. availableCapacity >= 0
 *   3. reservedCapacity >= 0
 *   4. soldCapacity = totalCapacity - availableCapacity - reservedCapacity >= 0
 *   5. allocatedCapacity = soldCapacity + reservedCapacity = totalCapacity - availableCapacity
 *   6. availableCapacity + reservedCapacity + soldCapacity === totalCapacity
 *
 * OVERSELLING & RACE CONDITION PREVENTION GUARANTEE:
 * --------------------------------------------------
 * To prevent race conditions when two or more customers purchase the final tickets
 * at the exact same millisecond, or when an organizer updates capacity concurrently,
 * we do NOT rely solely on application-level pre-checks.
 *
 * Instead, we execute PostgreSQL ATOMIC CONDITIONAL ROW UPDATES within an ACID transaction:
 *
 *   UPDATE "TicketType"
 *   SET "availableCapacity" = "availableCapacity" - $quantity,
 *       "reservedCapacity"  = "reservedCapacity"  + $quantity
 *   WHERE "id" = $ticketTypeId
 *     AND "isActive" = true
 *     AND "availableCapacity" >= $quantity
 *     AND "minPerBooking" <= $quantity
 *     AND "maxPerBooking" >= $quantity
 *     AND ("salesStartAt" IS NULL OR "salesStartAt" <= NOW())
 *     AND ("salesEndAt" IS NULL OR "salesEndAt" >= NOW())
 *     AND ("availableCapacity" + "reservedCapacity" <= "totalCapacity")
 *
 * Under PostgreSQL's MVCC:
 * 1. The database takes an exclusive row-level write lock on the TicketType row.
 * 2. All predicates (active status, sales window, min/max per booking, and available
 *    capacity) are evaluated atomically against the committed row state.
 * 3. If concurrent transactions race, the second transaction waits for the row lock;
 *    once it executes, if availableCapacity has dropped below the requested quantity,
 *    0 rows are affected.
 * 4. The transaction checks affected rows and aborts immediately if any item fails,
 *    rolling back all prior reservations atomically.
 * ==============================================================================
 */

function validateReservationItems(items: InventoryReservationItem[]): void {
  if (!Array.isArray(items) || items.length === 0) {
    throw new BadRequestError(
      "At least one ticket item must be specified.",
      "EMPTY_INVENTORY_ITEMS"
    );
  }

  const seenIds = new Set<string>();
  for (const item of items) {
    if (!item.ticketTypeId || typeof item.ticketTypeId !== "string") {
      throw new BadRequestError("Valid ticketTypeId is required.", "INVALID_TICKET_TYPE_ID");
    }
    if (seenIds.has(item.ticketTypeId)) {
      throw new BadRequestError(
        `Duplicate ticket tier ${item.ticketTypeId} in reservation request. Combine quantities into a single item.`,
        "DUPLICATE_TICKET_TIER"
      );
    }
    seenIds.add(item.ticketTypeId);

    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new BadRequestError(
        "Ticket quantity must be a positive integer.",
        "INVALID_TICKET_QUANTITY"
      );
    }
  }
}

/**
 * Atomically reserves capacity for multiple ticket items within an active transaction.
 * Enforces active tier status, sales window, min/max purchase limits, and available capacity.
 * Throws BadRequestError if any check fails.
 */
export async function reserveInventoryAtomically(
  tx: PrismaTransactionClient,
  items: InventoryReservationItem[],
  referenceTime: Date = new Date(),
  options?: { skipPreCheck?: boolean }
): Promise<void> {
  validateReservationItems(items);

  for (const item of items) {
    // Optional pre-inspection when tx.ticketType.findUnique is available to give descriptive error codes
    if (
      !options?.skipPreCheck &&
      tx.ticketType &&
      typeof tx.ticketType.findUnique === "function"
    ) {
      const tier = await tx.ticketType.findUnique({
        where: { id: item.ticketTypeId },
      });

      if (!tier) {
        throw new BadRequestError(
          `Ticket tier ${item.ticketTypeId} was not found.`,
          "TICKET_TIER_NOT_FOUND"
        );
      }

      if (!tier.isActive) {
        throw new BadRequestError(
          `Ticket tier "${tier.name}" is inactive and cannot be purchased.`,
          "TICKET_TIER_INACTIVE"
        );
      }

      if (tier.salesStartAt && new Date(tier.salesStartAt) > referenceTime) {
        throw new BadRequestError(
          `Ticket sales for "${tier.name}" have not started yet.`,
          "TICKET_SALES_NOT_STARTED"
        );
      }

      if (tier.salesEndAt && new Date(tier.salesEndAt) < referenceTime) {
        throw new BadRequestError(
          `Ticket sales for "${tier.name}" have ended.`,
          "TICKET_SALES_ENDED"
        );
      }

      if (item.quantity < tier.minPerBooking) {
        throw new BadRequestError(
          `Minimum quantity per order for "${tier.name}" is ${tier.minPerBooking}.`,
          "MIN_PER_BOOKING_VIOLATION"
        );
      }

      if (item.quantity > tier.maxPerBooking) {
        throw new BadRequestError(
          `Maximum quantity per order for "${tier.name}" is ${tier.maxPerBooking}.`,
          "MAX_PER_BOOKING_VIOLATION"
        );
      }

      if (tier.availableCapacity < item.quantity) {
        throw new BadRequestError(
          `Insufficient ticket capacity for "${tier.name}". Requested ${item.quantity}, available ${tier.availableCapacity}.`,
          "INSUFFICIENT_INVENTORY",
          { ticketTypeId: item.ticketTypeId, requestedQuantity: item.quantity }
        );
      }
    }

    // Execute atomic conditional update via Prisma executeRaw
    const rowsAffected = await tx.$executeRaw`
      UPDATE "TicketType"
      SET "availableCapacity" = "availableCapacity" - ${item.quantity},
          "reservedCapacity"  = "reservedCapacity"  + ${item.quantity}
      WHERE "id" = ${item.ticketTypeId}
        AND "isActive" = true
        AND "availableCapacity" >= ${item.quantity}
        AND "minPerBooking" <= ${item.quantity}
        AND "maxPerBooking" >= ${item.quantity}
        AND ("salesStartAt" IS NULL OR "salesStartAt" <= ${referenceTime})
        AND ("salesEndAt" IS NULL OR "salesEndAt" >= ${referenceTime})
        AND ("availableCapacity" + "reservedCapacity" <= "totalCapacity")
    `;

    if (rowsAffected === 0) {
      throw new BadRequestError(
        `Insufficient ticket capacity or invalid purchase eligibility for ticket tier ${item.ticketTypeId}.`,
        "INSUFFICIENT_INVENTORY",
        { ticketTypeId: item.ticketTypeId, requestedQuantity: item.quantity }
      );
    }
  }
}

/**
 * Commits reserved capacity to permanently sold capacity upon successful payment.
 * Atomically decrements `reservedCapacity` only if sufficient reserved capacity is held.
 */
export async function commitReservedInventory(
  tx: PrismaTransactionClient,
  items: InventoryReservationItem[]
): Promise<void> {
  validateReservationItems(items);

  for (const item of items) {
    const rowsAffected = await tx.$executeRaw`
      UPDATE "TicketType"
      SET "reservedCapacity" = "reservedCapacity" - ${item.quantity}
      WHERE "id" = ${item.ticketTypeId}
        AND "reservedCapacity" >= ${item.quantity}
    `;

    if (rowsAffected === 0) {
      throw new BadRequestError(
        `Cannot commit reserved inventory for ticket tier ${item.ticketTypeId}: insufficient reserved capacity.`,
        "INVALID_RESERVATION_COMMIT",
        { ticketTypeId: item.ticketTypeId, quantity: item.quantity }
      );
    }
  }
}

/**
 * Reclaims available capacity directly into sold state when an administrator
 * approves an EXPIRED or CANCELLED booking whose payment succeeded after expiry.
 * Enforces availableCapacity >= quantity without re-checking sales window or maxPerBooking.
 */
export async function claimAvailableAsSoldInventory(
  tx: PrismaTransactionClient,
  items: InventoryReservationItem[]
): Promise<void> {
  validateReservationItems(items);

  for (const item of items) {
    const rowsAffected = await tx.$executeRaw`
      UPDATE "TicketType"
      SET "availableCapacity" = "availableCapacity" - ${item.quantity}
      WHERE "id" = ${item.ticketTypeId}
        AND "availableCapacity" >= ${item.quantity}
    `;

    if (rowsAffected === 0) {
      const tier =
        tx.ticketType && typeof tx.ticketType.findUnique === "function"
          ? await tx.ticketType.findUnique({
              where: { id: item.ticketTypeId },
              select: { name: true, availableCapacity: true },
            })
          : null;

      throw new ConflictError(
        `Cannot approve booking: ticket tier "${tier?.name || item.ticketTypeId}" has ${tier?.availableCapacity ?? 0} available seat(s), but ${item.quantity} needed. Increase tier capacity first or contact the organizer.`,
        "INSUFFICIENT_INVENTORY",
        {
          ticketTypeId: item.ticketTypeId,
          requestedQuantity: item.quantity,
          availableCapacity: tier?.availableCapacity ?? 0,
        }
      );
    }
  }
}

/**
 * Restores reserved capacity back to available capacity if payment fails, is cancelled,
 * or the booking hold window (e.g. 15 minutes) expires.
 */
export async function releaseReservedInventory(
  tx: PrismaTransactionClient,
  items: InventoryReservationItem[]
): Promise<void> {
  validateReservationItems(items);

  for (const item of items) {
    const rowsAffected = await tx.$executeRaw`
      UPDATE "TicketType"
      SET "availableCapacity" = "availableCapacity" + ${item.quantity},
          "reservedCapacity"  = "reservedCapacity"  - ${item.quantity}
      WHERE "id" = ${item.ticketTypeId}
        AND "reservedCapacity" >= ${item.quantity}
        AND ("availableCapacity" + ${item.quantity}) <= "totalCapacity"
    `;

    if (rowsAffected === 0) {
      throw new BadRequestError(
        `Cannot release reserved inventory for ticket tier ${item.ticketTypeId}: quantity exceeds active reservation or total capacity.`,
        "INVALID_RESERVATION_RELEASE",
        { ticketTypeId: item.ticketTypeId, quantity: item.quantity }
      );
    }
  }
}

/**
 * RETIRED: JMBTickets does not offer refunds.
 * Inventory must never be restored due to a refund event.
 */
export async function restoreRefundedInventory(
  _tx: PrismaTransactionClient,
  _items: InventoryReservationItem[]
): Promise<never> {
  void _tx;
  void _items;
  throw new BadRequestError(
    "JMBTickets does not offer refunds. Refund-based inventory restoration is disabled.",
    "REFUNDS_NOT_SUPPORTED"
  );
}
