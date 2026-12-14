-- Sessions can be revoked, and paid plans can end.
ALTER TABLE "User"
ADD COLUMN "sessionVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "storePlanExpiresAt" TIMESTAMP(3);

-- One-time codes stop working after too many wrong attempts.
ALTER TABLE "PasswordResetToken" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EmailVerificationToken" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;

-- Job completion and order disputes.
ALTER TABLE "JobPost" ADD COLUMN "completedAt" TIMESTAMP(3);
ALTER TABLE "Order"
ADD COLUMN "disputeReason" TEXT,
ADD COLUMN "disputedAt" TIMESTAMP(3);

-- Exact money amounts instead of floating point.
ALTER TABLE "Listing" ALTER COLUMN "price" SET DATA TYPE DECIMAL(10,2) USING ROUND("price"::numeric, 2);
ALTER TABLE "Order" ALTER COLUMN "totalPrice" SET DATA TYPE DECIMAL(12,2) USING ROUND("totalPrice"::numeric, 2);
ALTER TABLE "StorePlanPaymentRequest" ALTER COLUMN "amountIls" SET DATA TYPE DECIMAL(10,2) USING ROUND("amountIls"::numeric, 2);
