-- Add optional unique username column for legacy admin & organizer login compatibility.
-- Idempotent DDL so existing environments (Production/Staging) can record this migration via:
--   npx prisma migrate resolve --applied 20261122231100_add_user_username_column
-- without re-running DDL or altering existing user rows.

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "username" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key" ON "User"("username");
