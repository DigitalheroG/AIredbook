-- CreateTable
CREATE TABLE "note_publish_logs" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "note_id" INTEGER NOT NULL,
    "account_id" INTEGER NOT NULL,
    "account_name" TEXT NOT NULL DEFAULT '',
    "note_title" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "error_message" TEXT NOT NULL DEFAULT '',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "note_publish_logs_note_id_fkey" FOREIGN KEY ("note_id") REFERENCES "redbook_notes" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "note_publish_logs_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "social_accounts" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "note_publish_logs_note_id_idx" ON "note_publish_logs"("note_id");

-- CreateIndex
CREATE INDEX "note_publish_logs_account_id_idx" ON "note_publish_logs"("account_id");

-- CreateIndex
CREATE INDEX "note_publish_logs_status_idx" ON "note_publish_logs"("status");

-- CreateIndex
CREATE INDEX "note_publish_logs_created_at_idx" ON "note_publish_logs"("created_at");
