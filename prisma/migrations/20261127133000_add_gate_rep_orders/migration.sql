-- CreateEnum
CREATE TYPE "GateRepOrderStatus" AS ENUM ('PENDING', 'PAID', 'ASSIGNED', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "GateRepOrder" (
    "id" TEXT NOT NULL,
    "orderReference" TEXT NOT NULL,
    "paystackReference" TEXT NOT NULL,
    "organizerId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "repCount" INTEGER NOT NULL,
    "unitPriceKobo" BIGINT NOT NULL,
    "totalAmountKobo" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "contactName" TEXT NOT NULL,
    "contactEmail" TEXT NOT NULL,
    "contactPhone" TEXT NOT NULL,
    "notes" TEXT,
    "status" "GateRepOrderStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "assignedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GateRepOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GateRepOrder_orderReference_key" ON "GateRepOrder"("orderReference");

-- CreateIndex
CREATE UNIQUE INDEX "GateRepOrder_paystackReference_key" ON "GateRepOrder"("paystackReference");

-- CreateIndex
CREATE INDEX "GateRepOrder_organizerId_idx" ON "GateRepOrder"("organizerId");

-- CreateIndex
CREATE INDEX "GateRepOrder_eventId_idx" ON "GateRepOrder"("eventId");

-- CreateIndex
CREATE INDEX "GateRepOrder_status_idx" ON "GateRepOrder"("status");

-- CreateIndex
CREATE INDEX "GateRepOrder_createdAt_idx" ON "GateRepOrder"("createdAt");

-- AddForeignKey
ALTER TABLE "GateRepOrder" ADD CONSTRAINT "GateRepOrder_organizerId_fkey" FOREIGN KEY ("organizerId") REFERENCES "OrganizerProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GateRepOrder" ADD CONSTRAINT "GateRepOrder_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;
