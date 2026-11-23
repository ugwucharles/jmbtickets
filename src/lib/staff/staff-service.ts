import { prisma } from "@/lib/prisma";
import { Prisma, UserRole } from "@prisma/client";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "@/lib/api/api-error";
import { hashPassword } from "@/lib/auth/password";

export interface CreateStaffAssignmentParams {
  actorUserId: string;
  actorRole: UserRole;
  organizerId: string;
  eventId?: string | null;
  userId?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  password?: string;
}

export class StaffManagementService {
  /**
   * Resolves a safe projection of staff assignments and staff accounts.
   * For organizers, results are strictly filtered by organizerId.
   */
  static async listStaffOverview(options: {
    organizerId?: string;
    search?: string;
  }) {
    const assignmentWhere: Prisma.StaffAssignmentWhereInput = {
      isActive: true,
    };
    if (options.organizerId) {
      assignmentWhere.organizerId = options.organizerId;
    }
    if (options.search) {
      const q = options.search.trim();
      if (q) {
        assignmentWhere.OR = [
          { user: { email: { contains: q, mode: "insensitive" } } },
          { user: { firstName: { contains: q, mode: "insensitive" } } },
          { user: { lastName: { contains: q, mode: "insensitive" } } },
          {
            organizer: {
              organizationName: { contains: q, mode: "insensitive" },
            },
          },
          { event: { title: { contains: q, mode: "insensitive" } } },
        ];
      }
    }

    const assignments = await prisma.staffAssignment.findMany({
      where: assignmentWhere,
      orderBy: [{ createdAt: "desc" }],
      select: {
        id: true,
        userId: true,
        organizerId: true,
        eventId: true,
        isActive: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            isActive: true,
          },
        },
        organizer: {
          select: {
            id: true,
            organizationName: true,
            slug: true,
            isSuspended: true,
          },
        },
        event: {
          select: {
            id: true,
            title: true,
            slug: true,
            status: true,
            startsAt: true,
          },
        },
      },
    });

    const staffWhere: Prisma.UserWhereInput = {
      role: UserRole.STAFF_SCANNER,
      ...(options.organizerId
        ? {
            staffAssignments: {
              some: { organizerId: options.organizerId, isActive: true },
            },
          }
        : {}),
    };

    const staffAccounts = await prisma.user.findMany({
      where: staffWhere,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        isActive: true,
        createdAt: true,
        _count: {
          select: {
            staffAssignments: { where: { isActive: true } },
            ticketScans: true,
          },
        },
      },
    });

    return {
      assignments: assignments.map((a) => ({
        id: a.id,
        userId: a.userId,
        organizerId: a.organizerId,
        eventId: a.eventId,
        isActive: a.isActive,
        createdAt: a.createdAt.toISOString(),
        user: a.user,
        organizer: a.organizer,
        event: a.event
          ? {
              ...a.event,
              startsAt: a.event.startsAt.toISOString(),
            }
          : null,
      })),
      staffAccounts: staffAccounts.map((s) => ({
        id: s.id,
        email: s.email,
        firstName: s.firstName,
        lastName: s.lastName,
        role: s.role,
        isActive: s.isActive,
        createdAt: s.createdAt.toISOString(),
        assignmentCount: s._count.staffAssignments,
        scanCount: s._count.ticketScans,
      })),
    };
  }

  /**
   * Assigns an existing or newly created STAFF_SCANNER account to an organizer (and optionally a specific event).
   * Prevents cross-organizer event assignments and suspended organizer mutations.
   */
  static async assignStaff(params: CreateStaffAssignmentParams) {
    const organizer = await prisma.organizerProfile.findUnique({
      where: { id: params.organizerId },
      select: {
        id: true,
        organizationName: true,
        isSuspended: true,
        suspendedReason: true,
      },
    });

    if (!organizer) {
      throw new NotFoundError("Organizer profile not found.");
    }

    if (params.actorRole === UserRole.ORGANIZER && organizer.isSuspended) {
      throw new ForbiddenError(
        organizer.suspendedReason
          ? `Organizer account is suspended: ${organizer.suspendedReason}`
          : "Suspended organizers cannot manage staff assignments.",
        "ORGANIZER_SUSPENDED"
      );
    }

    const normalizedEventId = params.eventId ? params.eventId.trim() : null;
    if (normalizedEventId) {
      const event = await prisma.event.findUnique({
        where: { id: normalizedEventId },
        select: { id: true, organizerId: true, title: true },
      });
      if (!event) {
        throw new NotFoundError("Event not found.");
      }
      if (event.organizerId !== organizer.id) {
        throw new ForbiddenError(
          "Cannot assign staff to an event belonging to a different organizer.",
          "CROSS_ORGANIZER_FORBIDDEN"
        );
      }
    }

    let staffUser = params.userId
      ? await prisma.user.findUnique({
          where: { id: params.userId },
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            isActive: true,
          },
        })
      : params.email
      ? await prisma.user.findUnique({
          where: { email: params.email.trim().toLowerCase() },
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            role: true,
            isActive: true,
          },
        })
      : null;

    if (!staffUser) {
      if (!params.email || !params.password) {
        throw new BadRequestError(
          "Staff account not found. To create a new STAFF_SCANNER account, provide email and password (min 6 characters).",
          "STAFF_PROVISIONING_FIELDS_REQUIRED"
        );
      }

      const normalizedEmail = params.email.trim().toLowerCase();
      const emailPrefix = normalizedEmail.split("@")[0] || "Gate";
      const fallbackFirstName =
        emailPrefix.charAt(0).toUpperCase() + emailPrefix.slice(1, 30);

      const hashed = await hashPassword(params.password);
      const createdUser = await prisma.user.create({
        data: {
          email: normalizedEmail,
          firstName: params.firstName?.trim() || fallbackFirstName,
          lastName: params.lastName?.trim() || "Scanner",
          passwordHash: hashed,
          role: UserRole.STAFF_SCANNER,
          emailVerified: new Date(),
          isActive: true,
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          role: true,
          isActive: true,
        },
      });
      staffUser = createdUser;
    } else {
      if (!staffUser.isActive) {
        throw new BadRequestError("Target staff account is deactivated.");
      }
      if (staffUser.role !== UserRole.STAFF_SCANNER) {
        throw new BadRequestError(
          `Only STAFF_SCANNER accounts can be assigned as scanner staff (found role: ${staffUser.role}).`
        );
      }
    }

    // PostgreSQL composite unique treats NULLs as distinct, so check explicitly via findFirst
    const existingAssignment = await prisma.staffAssignment.findFirst({
      where: {
        userId: staffUser.id,
        organizerId: organizer.id,
        eventId: normalizedEventId,
      },
    });

    if (existingAssignment && existingAssignment.isActive) {
      throw new ConflictError(
        "This staff member already has an active assignment for that scope."
      );
    }

    const assignment = await prisma.$transaction(async (tx) => {
      const record = existingAssignment
        ? await tx.staffAssignment.update({
            where: { id: existingAssignment.id },
            data: { isActive: true },
            select: {
              id: true,
              userId: true,
              organizerId: true,
              eventId: true,
              isActive: true,
              createdAt: true,
              user: {
                select: {
                  id: true,
                  email: true,
                  firstName: true,
                  lastName: true,
                  role: true,
                  isActive: true,
                },
              },
              organizer: {
                select: {
                  id: true,
                  organizationName: true,
                  slug: true,
                  isSuspended: true,
                },
              },
              event: {
                select: {
                  id: true,
                  title: true,
                  slug: true,
                  status: true,
                  startsAt: true,
                },
              },
            },
          })
        : await tx.staffAssignment.create({
            data: {
              userId: staffUser!.id,
              organizerId: organizer.id,
              eventId: normalizedEventId,
              isActive: true,
            },
            select: {
              id: true,
              userId: true,
              organizerId: true,
              eventId: true,
              isActive: true,
              createdAt: true,
              user: {
                select: {
                  id: true,
                  email: true,
                  firstName: true,
                  lastName: true,
                  role: true,
                  isActive: true,
                },
              },
              organizer: {
                select: {
                  id: true,
                  organizationName: true,
                  slug: true,
                  isSuspended: true,
                },
              },
              event: {
                select: {
                  id: true,
                  title: true,
                  slug: true,
                  status: true,
                  startsAt: true,
                },
              },
            },
          });

      await tx.auditLog.create({
        data: {
          userId: params.actorUserId,
          action: "STAFF_ASSIGNED",
          entityType: "StaffAssignment",
          entityId: record.id,
          metadata: {
            staffUserId: staffUser!.id,
            staffEmail: staffUser!.email,
            organizerId: organizer.id,
            eventId: normalizedEventId,
          } as Prisma.InputJsonValue,
        },
      });

      return record;
    });

    return {
      id: assignment.id,
      userId: assignment.userId,
      organizerId: assignment.organizerId,
      eventId: assignment.eventId,
      isActive: assignment.isActive,
      createdAt: assignment.createdAt.toISOString(),
      user: assignment.user,
      organizer: assignment.organizer,
      event: assignment.event
        ? {
            ...assignment.event,
            startsAt: assignment.event.startsAt.toISOString(),
          }
        : null,
    };
  }

  /**
   * Removes a staff assignment. Enforces organizer ownership when called by an organizer.
   */
  static async removeAssignment(params: {
    assignmentId: string;
    actorUserId: string;
    actorRole: UserRole;
    organizerIdScope?: string;
  }) {
    const existing = await prisma.staffAssignment.findUnique({
      where: { id: params.assignmentId },
      include: {
        organizer: {
          select: { id: true, isSuspended: true, suspendedReason: true },
        },
        user: { select: { id: true, email: true } },
      },
    });

    if (!existing) {
      throw new NotFoundError("Staff assignment not found.");
    }

    if (
      params.actorRole === UserRole.ORGANIZER &&
      existing.organizerId !== params.organizerIdScope
    ) {
      throw new ForbiddenError(
        "You cannot remove staff assignments belonging to another organizer.",
        "CROSS_ORGANIZER_FORBIDDEN"
      );
    }

    if (
      params.actorRole === UserRole.ORGANIZER &&
      existing.organizer.isSuspended
    ) {
      throw new ForbiddenError(
        existing.organizer.suspendedReason
          ? `Organizer account is suspended: ${existing.organizer.suspendedReason}`
          : "Suspended organizers cannot remove staff assignments.",
        "ORGANIZER_SUSPENDED"
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.staffAssignment.delete({
        where: { id: existing.id },
      });

      await tx.auditLog.create({
        data: {
          userId: params.actorUserId,
          action: "STAFF_ASSIGNMENT_REMOVED",
          entityType: "StaffAssignment",
          entityId: existing.id,
          metadata: {
            staffUserId: existing.userId,
            staffEmail: existing.user.email,
            organizerId: existing.organizerId,
            eventId: existing.eventId,
          } as Prisma.InputJsonValue,
        },
      });
    });

    return { removed: true, id: existing.id };
  }
}
