-- CreateTable
CREATE TABLE "redbook_notes" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "note_url" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "nickname" TEXT NOT NULL DEFAULT '',
    "image_url" TEXT NOT NULL DEFAULT '',
    "desc" TEXT NOT NULL DEFAULT '',
    "liked_count" INTEGER NOT NULL DEFAULT 0,
    "collected_count" INTEGER NOT NULL DEFAULT 0,
    "comment_count" INTEGER NOT NULL DEFAULT 0,
    "share_count" INTEGER NOT NULL DEFAULT 0,
    "g_image" TEXT NOT NULL DEFAULT '',
    "gx_wenan" TEXT NOT NULL DEFAULT '',
    "fx_wenan" TEXT NOT NULL DEFAULT '',
    "create_time" TEXT NOT NULL DEFAULT '',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "redbook_notes_note_url_key" ON "redbook_notes"("note_url");

-- CreateIndex
CREATE INDEX "redbook_notes_note_url_idx" ON "redbook_notes"("note_url");

-- CreateIndex
CREATE INDEX "redbook_notes_nickname_idx" ON "redbook_notes"("nickname");

-- CreateIndex
CREATE INDEX "redbook_notes_created_at_idx" ON "redbook_notes"("created_at");
