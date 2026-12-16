-- CreateTable
CREATE TABLE "AiAnswerCache" (
    "key" TEXT NOT NULL,
    "feature" "AiFeature" NOT NULL,
    "value" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiAnswerCache_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "AiAnswerCache_createdAt_idx" ON "AiAnswerCache"("createdAt");

