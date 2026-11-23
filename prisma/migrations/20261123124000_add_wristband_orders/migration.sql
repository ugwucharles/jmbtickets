-- CreateEnum
CREATE TYPE "WristbandOrderStatus" AS ENUM ('PENDING', 'PAID', 'FAILED');

-- CreateTable
CREATE TABLE "WristbandOrder" (
    "id" TEXT NOT NULL,
    "orderReference" TEXT NOT NULL,
    "paystackReference" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "productName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceKobo" BIGINT NOT NULL,
    "totalAmountKobo" BIGINT NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'NGN',
    "customerName" TEXT NOT NULL,
    "customerEmail" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "deliveryAddress" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "notes" TEXT,
    "status" "WristbandOrderStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WristbandOrder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WristbandOrder_orderReference_key" ON "WristbandOrder"("orderReference");

-- CreateIndex
CREATE UNIQUE INDEX "WristbandOrder_paystackReference_key" ON "WristbandOrder"("paystackReference");

-- CreateIndex
CREATE INDEX "WristbandOrder_status_idx" ON "WristbandOrder"("status");

-- CreateIndex
CREATE INDEX "WristbandOrder_customerEmail_idx" ON "WristbandOrder"("customerEmail");

-- CreateIndex
CREATE INDEX "WristbandOrder_createdAt_idx" ON "WristbandOrder"("createdAt");
