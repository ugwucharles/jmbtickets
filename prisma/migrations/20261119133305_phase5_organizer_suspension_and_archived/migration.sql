-- AlterEnum
ALTER TYPE "EventStatus" ADD VALUE 'ARCHIVED';

-- AlterTable
ALTER TABLE "OrganizerProfile" ADD COLUMN     "isSuspended" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "suspendedAt" TIMESTAMP(3),
ADD COLUMN     "suspendedReason" TEXT;

-- CreateIndex
CREATE INDEX "OrganizerProfile_isSuspended_idx" ON "OrganizerProfile"("isSuspended");
