-- CreateEnum
DO $$
BEGIN
  CREATE TYPE "driver_reliability" AS ENUM ('HIGH', 'MEDIUM', 'LOW');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable
ALTER TABLE "drivers"
ADD COLUMN IF NOT EXISTS "reliability_tier" "driver_reliability" NOT NULL DEFAULT 'MEDIUM';

-- CreateIndex
CREATE INDEX IF NOT EXISTS "drivers_broker_id_reliability_tier_idx"
ON "drivers"("broker_id", "reliability_tier");
