-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "disputeEvidence" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "sellerEvidence" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "sellerRespondedAt" TIMESTAMP(3),
ADD COLUMN     "sellerResponse" TEXT;

-- CreateTable
CREATE TABLE "ReviewInsight" (
    "reviewId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "themes" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReviewInsight_pkey" PRIMARY KEY ("reviewId")
);

-- AddForeignKey
ALTER TABLE "ReviewInsight" ADD CONSTRAINT "ReviewInsight_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "Review"("id") ON DELETE CASCADE ON UPDATE CASCADE;

