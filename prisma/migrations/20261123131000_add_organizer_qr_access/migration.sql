-- CreateEnum
CREATE TYPE "QrAccessStatus" AS ENUM ('NONE', 'PENDING', 'APPROVED');

-- AlterTable
ALTER TABLE "OrganizerProfile" ADD COLUMN "qrAccessStatus" "QrAccessStatus" NOT NULL DEFAULT 'NONE',
ADD COLUMN "qrAccessRequestedAt" TIMESTAMP(3),
ADD COLUMN "qrAccessReviewedAt" TIMESTAMP(3);
