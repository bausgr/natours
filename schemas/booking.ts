// Booking input for the admin panel. (Public bookings are created by the Stripe
// webhook, see controllers/bookingController.ts.)
import { z } from 'zod';
import { booleanField, numberField, required, text } from './fields.js';

const falsy = (v: unknown) => !v;

export const bookingSchema = z.object({
  tour: required('Booking must belong to a tour!', text('tour'), falsy),
  user: required('Booking must belong to a user!', text('user'), falsy),
  price: required(
    'Booking must have a price!',
    numberField('price', {
      min: 0,
      minMessage: 'Booking price can not be negative',
    }),
    (v) => v === undefined,
  ),
  paid: booleanField('paid').optional(),
});

export const bookingUpdateSchema = bookingSchema.partial();

// tour / user → the tourId / userId columns
export const toBookingData = <
  T extends { tour?: string; user?: string; price?: number; paid?: boolean },
>({
  tour,
  user,
  ...rest
}: T) => ({
  ...rest,
  ...(tour !== undefined && { tourId: tour }),
  ...(user !== undefined && { userId: user }),
});
