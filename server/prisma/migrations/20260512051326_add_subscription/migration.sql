-- AlterTable
ALTER TABLE "users" ADD COLUMN "email" TEXT;

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL,
    "tier" TEXT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "payment_ref" TEXT,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "amount" REAL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "subscriptions_user_id_is_active_expires_at_idx" ON "subscriptions"("user_id", "is_active", "expires_at");

-- CreateIndex
CREATE INDEX "subscriptions_payment_ref_idx" ON "subscriptions"("payment_ref");
