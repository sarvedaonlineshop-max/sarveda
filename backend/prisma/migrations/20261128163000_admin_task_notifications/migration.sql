-- Task alerts can be switched off per admin. Existing users stay on.
ALTER TABLE "User" ADD COLUMN "adminTaskNotificationsEnabled" BOOLEAN NOT NULL DEFAULT true;
