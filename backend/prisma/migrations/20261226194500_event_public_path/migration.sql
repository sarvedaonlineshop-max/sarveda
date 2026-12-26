-- AlterTable
ALTER TABLE "Event" ADD COLUMN "publicPath" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Event_publicPath_key" ON "Event"("publicPath");
