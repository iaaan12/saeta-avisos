-- AlterTable
ALTER TABLE "UserConfig" ADD COLUMN "temporaryStopsJson" TEXT NOT NULL DEFAULT '{}',
ADD COLUMN "currentLocationLat" DOUBLE PRECISION,
ADD COLUMN "currentLocationLng" DOUBLE PRECISION,
ADD COLUMN "currentLocationUpdatedAt" TIMESTAMP(3);
