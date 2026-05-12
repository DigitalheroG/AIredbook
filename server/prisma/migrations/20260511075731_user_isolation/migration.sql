/*
  Warnings:

  - The primary key for the `ai_providers` table will be changed. If it partially fails, the table could be left without primary key constraint.
  - Added the required column `user_id` to the `ai_providers` table without a default value. This is not possible if the table is not empty.

*/
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ai_models" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "model_type" TEXT NOT NULL DEFAULT 'llm',
    "provider" TEXT NOT NULL DEFAULT 'openai',
    "model_id" TEXT NOT NULL DEFAULT '',
    "api_key" TEXT NOT NULL DEFAULT '',
    "api_secret" TEXT NOT NULL DEFAULT '',
    "endpoint" TEXT NOT NULL DEFAULT '',
    "capabilities" TEXT NOT NULL DEFAULT '{}',
    "extras" TEXT NOT NULL DEFAULT '{}',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "config" TEXT NOT NULL DEFAULT '{}',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "ai_models_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_ai_models" ("api_key", "api_secret", "capabilities", "config", "created_at", "endpoint", "extras", "id", "is_default", "is_enabled", "model_id", "model_type", "name", "provider", "updated_at") SELECT "api_key", "api_secret", "capabilities", "config", "created_at", "endpoint", "extras", "id", "is_default", "is_enabled", "model_id", "model_type", "name", "provider", "updated_at" FROM "ai_models";
DROP TABLE "ai_models";
ALTER TABLE "new_ai_models" RENAME TO "ai_models";
CREATE INDEX "ai_models_user_id_model_type_idx" ON "ai_models"("user_id", "model_type");
CREATE INDEX "ai_models_user_id_model_type_is_default_idx" ON "ai_models"("user_id", "model_type", "is_default");
CREATE TABLE "new_ai_providers" (
    "user_id" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "api_key" TEXT NOT NULL DEFAULT '',
    "api_secret" TEXT NOT NULL DEFAULT '',
    "endpoint" TEXT NOT NULL DEFAULT '',
    "extras" TEXT NOT NULL DEFAULT '{}',
    "is_hidden" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,

    PRIMARY KEY ("user_id", "provider"),
    CONSTRAINT "ai_providers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_ai_providers" ("api_key", "api_secret", "created_at", "endpoint", "extras", "is_hidden", "name", "provider", "updated_at") SELECT "api_key", "api_secret", "created_at", "endpoint", "extras", "is_hidden", "name", "provider", "updated_at" FROM "ai_providers";
DROP TABLE "ai_providers";
ALTER TABLE "new_ai_providers" RENAME TO "ai_providers";
CREATE INDEX "ai_providers_user_id_idx" ON "ai_providers"("user_id");
CREATE TABLE "new_note_publish_logs" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL DEFAULT 1,
    "note_id" INTEGER NOT NULL,
    "account_id" INTEGER NOT NULL,
    "account_name" TEXT NOT NULL DEFAULT '',
    "note_title" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "error_message" TEXT NOT NULL DEFAULT '',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "note_publish_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "note_publish_logs_note_id_fkey" FOREIGN KEY ("note_id") REFERENCES "redbook_notes" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "note_publish_logs_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "social_accounts" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_note_publish_logs" ("account_id", "account_name", "created_at", "error_message", "id", "note_id", "note_title", "status") SELECT "account_id", "account_name", "created_at", "error_message", "id", "note_id", "note_title", "status" FROM "note_publish_logs";
DROP TABLE "note_publish_logs";
ALTER TABLE "new_note_publish_logs" RENAME TO "note_publish_logs";
CREATE INDEX "note_publish_logs_user_id_idx" ON "note_publish_logs"("user_id");
CREATE INDEX "note_publish_logs_note_id_idx" ON "note_publish_logs"("note_id");
CREATE INDEX "note_publish_logs_account_id_idx" ON "note_publish_logs"("account_id");
CREATE INDEX "note_publish_logs_status_idx" ON "note_publish_logs"("status");
CREATE INDEX "note_publish_logs_created_at_idx" ON "note_publish_logs"("created_at");
CREATE TABLE "new_redbook_notes" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL DEFAULT 1,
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
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "redbook_notes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_redbook_notes" ("collected_count", "comment_count", "create_time", "created_at", "desc", "fx_wenan", "g_image", "gx_wenan", "id", "image_url", "liked_count", "nickname", "note_url", "prompt", "share_count", "title", "updated_at") SELECT "collected_count", "comment_count", "create_time", "created_at", "desc", "fx_wenan", "g_image", "gx_wenan", "id", "image_url", "liked_count", "nickname", "note_url", "prompt", "share_count", "title", "updated_at" FROM "redbook_notes";
DROP TABLE "redbook_notes";
ALTER TABLE "new_redbook_notes" RENAME TO "redbook_notes";
CREATE INDEX "redbook_notes_user_id_idx" ON "redbook_notes"("user_id");
CREATE INDEX "redbook_notes_nickname_idx" ON "redbook_notes"("nickname");
CREATE INDEX "redbook_notes_created_at_idx" ON "redbook_notes"("created_at");
CREATE UNIQUE INDEX "redbook_notes_user_id_note_url_key" ON "redbook_notes"("user_id", "note_url");
CREATE TABLE "new_social_accounts" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'xiaohongshu',
    "avatar" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'active',
    "remark" TEXT NOT NULL DEFAULT '',
    "cookies" TEXT NOT NULL DEFAULT '',
    "main_cookies" TEXT NOT NULL DEFAULT '',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "social_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_social_accounts" ("avatar", "cookies", "created_at", "id", "main_cookies", "name", "platform", "remark", "status", "updated_at") SELECT "avatar", "cookies", "created_at", "id", "main_cookies", "name", "platform", "remark", "status", "updated_at" FROM "social_accounts";
DROP TABLE "social_accounts";
ALTER TABLE "new_social_accounts" RENAME TO "social_accounts";
CREATE INDEX "social_accounts_user_id_idx" ON "social_accounts"("user_id");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
