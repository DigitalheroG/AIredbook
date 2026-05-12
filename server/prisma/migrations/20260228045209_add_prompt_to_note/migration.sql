-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_redbook_notes" (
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
    "prompt" TEXT NOT NULL DEFAULT '',
    "create_time" TEXT NOT NULL DEFAULT '',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);
INSERT INTO "new_redbook_notes" ("collected_count", "comment_count", "create_time", "created_at", "desc", "fx_wenan", "g_image", "gx_wenan", "id", "image_url", "liked_count", "nickname", "note_url", "share_count", "title", "updated_at") SELECT "collected_count", "comment_count", "create_time", "created_at", "desc", "fx_wenan", "g_image", "gx_wenan", "id", "image_url", "liked_count", "nickname", "note_url", "share_count", "title", "updated_at" FROM "redbook_notes";
DROP TABLE "redbook_notes";
ALTER TABLE "new_redbook_notes" RENAME TO "redbook_notes";
CREATE UNIQUE INDEX "redbook_notes_note_url_key" ON "redbook_notes"("note_url");
CREATE INDEX "redbook_notes_note_url_idx" ON "redbook_notes"("note_url");
CREATE INDEX "redbook_notes_nickname_idx" ON "redbook_notes"("nickname");
CREATE INDEX "redbook_notes_created_at_idx" ON "redbook_notes"("created_at");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
