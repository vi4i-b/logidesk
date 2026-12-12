-- CreateTable
CREATE TABLE IF NOT EXISTS "whatsapp_session_entries" (
    "session_id" VARCHAR(64) NOT NULL,
    "key" VARCHAR(255) NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "whatsapp_session_entries_pkey" PRIMARY KEY ("session_id","key")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "whatsapp_session_entries_session_id_idx"
ON "whatsapp_session_entries"("session_id");
