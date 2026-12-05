-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "stripe_session_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "bookings_stripe_session_id_key" ON "bookings"("stripe_session_id");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_tour_id_user_id_key" ON "bookings"("tour_id", "user_id");
