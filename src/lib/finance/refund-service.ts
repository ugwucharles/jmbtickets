import { UserRole } from "@prisma/client";
import { BadRequestError } from "@/lib/api/api-error";

export type RefundPolicy = "STANDARD" | "EVENT_CANCELLATION";

export interface RequestRefundInput {
  bookingId: string;
  ticketIds?: string[];
  reason: string;
  idempotencyKey?: string;
}

export interface ReviewRefundInput {
  decision: "APPROVED" | "REJECTED";
  reviewNote?: string;
  allowStartedEventOverride?: boolean;
}

const REFUNDS_DISABLED_ERROR_MSG =
  "JMBTickets does not offer refunds. All ticket sales are final.";

/**
 * RefundService — RETIRED
 * Per approved business requirements, JMBTickets does not offer refunds.
 * All active refund requests, approvals, Paystack refund executions, and
 * event cancellation refunds are permanently disabled.
 * Historical refund records remain intact in PostgreSQL for financial reporting.
 */
export class RefundService {
  static async requestRefund(
    _actor: { id: string; role: UserRole },
    _input: RequestRefundInput
  ): Promise<never> {
    void _actor;
    void _input;
    throw new BadRequestError(REFUNDS_DISABLED_ERROR_MSG, "REFUNDS_NOT_SUPPORTED");
  }

  static async reviewRefund(
    _adminUserId: string,
    _refundId: string,
    _input: ReviewRefundInput
  ): Promise<never> {
    void _adminUserId;
    void _refundId;
    void _input;
    throw new BadRequestError(REFUNDS_DISABLED_ERROR_MSG, "REFUNDS_NOT_SUPPORTED");
  }

  static async executeApprovedRefund(
    _refundId: string,
    _actorUserId: string
  ): Promise<never> {
    void _refundId;
    void _actorUserId;
    throw new BadRequestError(REFUNDS_DISABLED_ERROR_MSG, "REFUNDS_NOT_SUPPORTED");
  }

  static async initiateEventCancellationRefunds(
    _adminUserId: string,
    _eventId: string,
    _options?: { reason?: string }
  ): Promise<never> {
    void _adminUserId;
    void _eventId;
    void _options;
    throw new BadRequestError(REFUNDS_DISABLED_ERROR_MSG, "REFUNDS_NOT_SUPPORTED");
  }
}
