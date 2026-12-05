// Bookings in PostgreSQL. Created by the Stripe webhook (bookingController);
// the admin panel manages them too (controllers/adminController.ts).
import { getPrisma } from '../config/db.js';
import { parseOrThrow } from '../utils/validation.js';
import type { FindManyOptions, QueryFields } from '../utils/apiFilters.js';
import type { Booking, Prisma } from '../generated/prisma/client.js';
import {
  bookingSchema,
  bookingUpdateSchema,
  toBookingData,
} from '../schemas/booking.js';

const INCLUDE = {
  user: { select: { id: true, name: true, email: true, photo: true } },
  tour: { select: { id: true, name: true } },
} as const satisfies Prisma.BookingInclude;

type BookingRow = Booking & {
  user?: { id: string; name: string; email: string; photo: string };
  tour?: { id: string; name: string };
};

const serialize = (b: BookingRow) => ({
  id: b.id,
  tour: b.tour ?? b.tourId,
  user: b.user ?? b.userId,
  price: b.price,
  createdAt: b.createdAt,
  paid: b.paid,
});

export const queryFields: QueryFields = {
  id: { type: 'string' },
  price: { type: 'number' },
  paid: { type: 'boolean' },
  createdAt: { type: 'date' },
  tour: { type: 'string', column: 'tourId' },
  user: { type: 'string', column: 'userId' },
};
export const defaultSort = 'createdAt';

export const findMany = async ({
  where,
  orderBy,
  skip,
  take,
}: FindManyOptions) =>
  (
    await getPrisma().booking.findMany({
      where: where as Prisma.BookingWhereInput,
      orderBy: orderBy as Prisma.BookingOrderByWithRelationInput[],
      skip,
      take,
      include: INCLUDE,
    })
  ).map(serialize);

export const findById = async (id: string) => {
  const booking = await getPrisma().booking.findUnique({
    where: { id },
    include: INCLUDE,
  });
  return booking && serialize(booking);
};

export const create = async (input: unknown) => {
  const { tour, user, ...rest } = parseOrThrow(bookingSchema, input ?? {});
  return serialize(
    await getPrisma().booking.create({
      data: { ...rest, tourId: tour, userId: user },
      include: INCLUDE,
    }),
  );
};

export const update = async (id: string, input: unknown) => {
  const { count } = await getPrisma().booking.updateMany({
    where: { id },
    data: toBookingData(parseOrThrow(bookingUpdateSchema, input ?? {})),
  });
  return count ? findById(id) : null;
};

export const remove = async (id: string) => {
  const { count } = await getPrisma().booking.deleteMany({ where: { id } });
  return count > 0;
};

export const findTourIdsForUser = async (userId: string) =>
  (
    await getPrisma().booking.findMany({
      where: { userId },
      select: { tourId: true },
    })
  ).map((b) => b.tourId);

// Has this user booked this tour? (review rights, "Already booked" button)
export const exists = async (userId: string, tourId: string) =>
  (await getPrisma().booking.count({ where: { userId, tourId } })) > 0;

// Booking from a verified Stripe payment (webhook only). The unique
// stripeSessionId and (tour, user) make it safe to run twice: the second time
// answers 'duplicate' and writes nothing. 'gone' = the tour or user was deleted
// while the customer was paying (foreign key error P2003).
export const createFromPayment = async (data: {
  tourId: string;
  userId: string;
  price: number;
  stripeSessionId: string;
}): Promise<'created' | 'duplicate' | 'gone'> => {
  try {
    await getPrisma().booking.create({ data: { ...data, paid: true } });
    return 'created';
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? err.code
        : undefined;
    if (code === 'P2002') return 'duplicate';
    if (code === 'P2003') return 'gone';
    throw err;
  }
};

// A user's own bookings with the tour's name and slug (Billing page), newest first
export const findForUser = async (userId: string) =>
  (
    await getPrisma().booking.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: { tour: { select: { name: true, slug: true } } },
    })
  ).map((b) => ({
    id: b.id,
    price: b.price,
    paid: b.paid,
    createdAt: b.createdAt,
    tour: b.tour,
  }));
