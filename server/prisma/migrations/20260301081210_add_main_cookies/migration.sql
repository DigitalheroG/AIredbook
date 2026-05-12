-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_social_accounts" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'xiaohongshu',
    "avatar" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'active',
    "remark" TEXT NOT NULL DEFAULT '',
    "cookies" TEXT NOT NULL DEFAULT '',
    "main_cookies" TEXT NOT NULL DEFAULT '',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);
INSERT INTO "new_social_accounts" ("avatar", "cookies", "created_at", "id", "name", "platform", "remark", "status", "updated_at") SELECT "avatar", "cookies", "created_at", "id", "name", "platform", "remark", "status", "updated_at" FROM "social_accounts";
DROP TABLE "social_accounts";
ALTER TABLE "new_social_accounts" RENAME TO "social_accounts";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
