CREATE TYPE "PurchaseFulfillment" AS ENUM ('DROPSHIP', 'WAREHOUSE');
CREATE TYPE "PurchaseApprovalStatus" AS ENUM ('NOT_REQUESTED', 'PENDING', 'APPROVED', 'NEEDS_UPDATE', 'DENIED');

ALTER TABLE "PurchaseOrder"
  ADD COLUMN "fulfillment" "PurchaseFulfillment" NOT NULL DEFAULT 'WAREHOUSE',
  ADD COLUMN "approvalStatus" "PurchaseApprovalStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
  ADD COLUMN "pdfS3Key" TEXT,
  ADD COLUMN "approvalRequestedAt" TIMESTAMP(3),
  ADD COLUMN "approvalDecidedAt" TIMESTAMP(3);
