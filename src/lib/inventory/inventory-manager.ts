import { Prisma, PrismaClient } from "@prisma/client";
import { BadRequestError } from "@/lib/api/api-error";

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
 * OVERSELLING PREVENTION GUARANTEE:
 * --------------------------------
 * To prevent race conditions when two or more customers purchase the final tickets
 * at the exact same millisecond, we do NOT use application-level checks or rely
 * solely on optimistic versioning.
 *
 * Instead, we execute PostgreSQL ATOMIC CONDITIONAL ROW UPDATES within an ACID transaction:
 *
 *   UPDATE "TicketType"
 *   SET "availableCapacity" = "availableCapacity" - $quantity,
 *       "reservedCapacity"  = "reservedCapacity"  + $quantity
 *   WHERE "id" = $ticketTypeId
 *     AND "availableCapacity" >= $quantity
 *
 * Under PostgreSQL's MVCC:
 * 1. The database takes an exclusive row-level write lock on the TicketType row.
 * 2. The predicate `availableCapacity >= $quantity` is evaluated against the
 *    committed row state.
 * 3. If concurrent transactions race, the second transaction is queued; once it executes,
 *    if availableCapacity has dropped below requested quantity, 0 rows are affected.
 * 4. The transaction checks affected rows and aborts if any item fails, rolling back
 *    all prior reservations atomically.
 * ==============================================================================
 */

/**
 * Atomically reserves capacity for multiple ticket items within an active transaction.
 * Throws BadRequestError if capacity is insufficient for any item.
 */
export async function reserveInventoryAtomically(
  tx: PrismaTransactionClient,
  items: InventoryReservationItem[]
): Promise<void> {
  for (const item of items) {
    if (item.quantity <= 0) {
      throw new BadRequestError("Ticket quantity must be greater than zero");
    }

    // Execute atomic conditional update via Prisma executeRaw
    const rowsAffected = await tx.$executeRaw`
      UPDATE "TicketType"
      SET "availableCapacity" = "availableCapacity" - ${item.quantity},
          "reservedCapacity"  = "reservedCapacity"  + ${item.quantity}
      WHERE "id" = ${item.ticketTypeId}
        AND "availableCapacity" >= ${item.quantity}
    `;

    if (rowsAffected === 0) {
      throw new BadRequestError(
        `Insufficient ticket capacity for ticket tier ${item.ticketTypeId}. Please select fewer tickets or choose another tier.`,
        "INSUFFICIENT_INVENTORY",
        { ticketTypeId: item.ticketTypeId, requestedQuantity: item.quantity }
      );
    }
  }
}

/**
 * Commits reserved capacity to permanently sold capacity upon successful payment.
 * Decrements `reservedCapacity`.
 */
export async function commitReservedInventory(
  tx: PrismaTransactionClient,
  items: InventoryReservationItem[]
): Promise<void> {
  for (const item of items) {
    await tx.$executeRaw`
      UPDATE "TicketType"
      SET "reservedCapacity" = GREATEST("reservedCapacity" - ${item.quantity}, 0)
      WHERE "id" = ${item.ticketTypeId}
    `;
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
  for (const item of items) {
    await tx.$executeRaw`
      UPDATE "TicketType"
      SET "availableCapacity" = "availableCapacity" + ${item.quantity},
          "reservedCapacity"  = GREATEST("reservedCapacity" - ${item.quantity}, 0)
      WHERE "id" = ${item.ticketTypeId}
    `;
  }
}

/**
 * Restores capacity when a confirmed booking is refunded or revoked.
 */
export async function restoreRefundedInventory(
  tx: PrismaTransactionClient,
  items: InventoryReservationItem[]
): Promise<void> {
  for (const item of items) {
    await tx.$executeRaw`
      UPDATE "TicketType"
      SET "availableCapacity" = "availableCapacity" + ${item.quantity}
      WHERE "id" = ${item.ticketTypeId}
    `;
  }
}
