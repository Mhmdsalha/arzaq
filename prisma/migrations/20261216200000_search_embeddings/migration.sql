-- CreateTable
CREATE TABLE "ProfileEmbedding" (
    "profileId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "vector" BYTEA NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProfileEmbedding_pkey" PRIMARY KEY ("profileId")
);

-- CreateTable
CREATE TABLE "SearchQueryEmbedding" (
    "key" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "vector" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchQueryEmbedding_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "SearchQueryEmbedding_createdAt_idx" ON "SearchQueryEmbedding"("createdAt");

-- AddForeignKey
ALTER TABLE "ProfileEmbedding" ADD CONSTRAINT "ProfileEmbedding_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

