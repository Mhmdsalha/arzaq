-- CreateTable
CREATE TABLE "AiFeatureSwitch" (
    "feature" "AiFeature" NOT NULL,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiFeatureSwitch_pkey" PRIMARY KEY ("feature")
);

