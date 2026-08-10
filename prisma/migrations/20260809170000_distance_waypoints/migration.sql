-- AlterTable
ALTER TABLE "EventDistance" ADD COLUMN "waypoints" JSONB,
ADD COLUMN "coordinates" JSONB;

-- AlterTable
ALTER TABLE "EventRoute" ADD COLUMN "waypoints" JSONB;
