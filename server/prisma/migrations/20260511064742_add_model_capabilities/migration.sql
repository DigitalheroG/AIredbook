-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ai_models" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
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
    "updated_at" DATETIME NOT NULL
);
INSERT INTO "new_ai_models" ("api_key", "api_secret", "config", "created_at", "endpoint", "id", "is_default", "is_enabled", "model_id", "name", "provider", "updated_at") SELECT "api_key", "api_secret", "config", "created_at", "endpoint", "id", "is_default", "is_enabled", "model_id", "name", "provider", "updated_at" FROM "ai_models";
DROP TABLE "ai_models";
ALTER TABLE "new_ai_models" RENAME TO "ai_models";
CREATE INDEX "ai_models_model_type_is_default_idx" ON "ai_models"("model_type", "is_default");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
