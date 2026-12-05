// Reviews in PostgreSQL. Replaces the Mongoose review schema and its middleware:
// - the author is included with only name and photo (null when deactivated)
// - one review per user and tour (unique index on tour_id + user_id)
// - the tour's ratingsAverage / ratingsQuantity are recalculated after every
//   create, update and delete (was calcAvgRatings in post hooks)
import { getPrisma } from '../config/db.js';
import { parseOrThrow } from '../utils/validation.js';
import AppError from '../utils/appError.js';
import type { FindManyOptions, QueryFields } from '../utils/apiFilters.js';
import type { Prisma, Review, User } from '../generated/prisma/client.js';
import { reviewCreateSchema, reviewUpdateSchema } from '../schemas/review.js';
import * as Tour from './tourModel.js';

const FORMER_USER = { name: 'Former user', photo: 'default.jpg' };
// Reviews of secret tours are never listed or shown
const VISIBLE_TOUR = { tour: { secretTour: false } };

const USER_INCLUDE = {
  select: { id: true, name: true, photo: true, active: true },
} as const satisfies Prisma.UserDefaultArgs;

type Author = Pick<User, 'id' | 'name' | 'photo' | 'active'>;
export type ReviewRow = Partial<Review> & { user?: Author | null };

export interface ReviewOut {
  id?: string;
  review?: string;
  rating?: number;
  createdAt?: Date;
  tour?: string;
  user?: { id?: string; name: string; photo: string } | string;
}

// Same shape as before: tour is the tour id, user the populated author
export const serialize = (review: ReviewRow): ReviewOut => {
  const out: ReviewOut = {};
  if (review.id != null) out.id = review.id;
  if (review.review != null) out.review = review.review;
  if (review.rating != null) out.rating = review.rating;
  if (review.createdAt != null) out.createdAt = review.createdAt;
  if (review.tourId !== undefined) out.tour = review.tourId;
  if (review.user !== undefined) {
    // A deactivated author is shown as a placeholder (the views read user.name/photo)
    out.user =
      review.user && review.user.active
        ? {
            id: review.user.id,
            name: review.user.name,
            photo: review.user.photo,
          }
        : FORMER_USER;
  } else if (review.userId !== undefined) {
    out.user = review.userId;
  }
  return out;
};

//--------------------- VALIDATION ---------------------
export function checkReview(
  input: unknown,
): ReturnType<typeof reviewCreateSchema.parse>;
export function checkReview(
  input: unknown,
  options: { partial: true },
): ReturnType<typeof reviewUpdateSchema.parse>;
export function checkReview(input: unknown, { partial = false } = {}) {
  return partial
    ? parseOrThrow(reviewUpdateSchema, input ?? {})
    : parseOrThrow(reviewCreateSchema, input ?? {});
}

//--------------------- RATINGS ---------------------
export const calcAvgRatings = async (tourId: string) => {
  const stats = await getPrisma().review.aggregate({
    where: { tourId },
    _count: { _all: true },
    _avg: { rating: true },
  });
  const quantity = stats._count._all;
  const average =
    quantity > 0 && stats._avg.rating !== null ? stats._avg.rating : 4.5;
  await Tour.setRatings(tourId, { quantity, average });
};

//--------------------- QUERIES ---------------------
// Fields usable in ?filter, ?sort and ?fields (utils/apiFilters.ts)
export const queryFields: QueryFields = {
  id: { type: 'string' },
  review: { type: 'string' },
  rating: { type: 'number' },
  createdAt: { type: 'date' },
  tour: { type: 'string', column: 'tourId' },
  user: { type: 'string', column: 'userId' },
};
export const defaultSort = 'createdAt';

const queryFor = (
  fields?: string[] | null,
): Pick<Prisma.ReviewFindManyArgs, 'select' | 'include'> => {
  if (!fields) return { include: { user: USER_INCLUDE } };
  const select: Prisma.ReviewSelect = { id: true };
  fields.forEach((f) => {
    if (f === 'user') select.user = USER_INCLUDE;
    else if (f === 'tour') select.tourId = true;
    else if (f === 'review' || f === 'rating' || f === 'createdAt')
      select[f] = true;
  });
  return { select };
};

// includeHidden: also reviews of secret tours (admin panel only)
// (withReviews: only so findById still fits the DataModel signature that
// handlerFactory.getOne uses; reviews ignore it)
interface Scope {
  includeHidden?: boolean;
  withReviews?: boolean;
}
const visibleTour = (scope?: Scope) =>
  scope?.includeHidden ? {} : VISIBLE_TOUR;

export const findMany = async (
  { where, orderBy, fields, skip, take }: FindManyOptions,
  scope?: Scope,
) =>
  (
    await getPrisma().review.findMany({
      where: {
        AND: [(where ?? {}) as Prisma.ReviewWhereInput, visibleTour(scope)],
      },
      orderBy: orderBy as Prisma.ReviewOrderByWithRelationInput[],
      skip,
      take,
      ...queryFor(fields),
    })
  ).map((r) => serialize(r as ReviewRow));

export const findById = async (id: string, scope?: Scope) => {
  const review = await getPrisma().review.findFirst({
    where: { id, ...visibleTour(scope) },
    include: { user: USER_INCLUDE },
  });
  return review && serialize(review);
};

// A user's own reviews with the tour's name, slug and cover (My reviews page).
// Reviews of secret tours are left out.
export const findForUser = async (userId: string) =>
  (
    await getPrisma().review.findMany({
      where: { userId, ...VISIBLE_TOUR },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      include: {
        tour: {
          select: { id: true, name: true, slug: true, imageCover: true },
        },
      },
    })
  ).map((r) => ({
    id: r.id,
    review: r.review,
    rating: r.rating,
    createdAt: r.createdAt,
    tour: r.tour,
  }));

// For the owner check: the author's id (even when deactivated)
export const findOwnerId = async (id: string) => {
  const review = await getPrisma().review.findUnique({
    where: { id },
    select: { userId: true },
  });
  return review ? review.userId : undefined;
};

const isPrismaCode = (err: unknown, code: string) =>
  typeof err === 'object' && err !== null && 'code' in err && err.code === code;

export const create = async (input: unknown, scope?: Scope) => {
  const data = checkReview(input);
  // Only reviews on a visible tour (the admin panel may also use a secret one)
  const tour = await Tour.findById(data.tourId, scope);
  if (!tour) throw new AppError('No tour found with that ID', 404);
  let review;
  try {
    review = await getPrisma().review.create({
      data,
      include: { user: USER_INCLUDE },
    });
  } catch (err) {
    if (isPrismaCode(err, 'P2002')) {
      throw new AppError('You have already reviewed this tour', 400);
    }
    throw err;
  }
  await calcAvgRatings(review.tourId);
  return serialize(review);
};

// Only review text and rating can change (tour and user stay)
export const update = async (id: string, input: unknown) => {
  const data = checkReview(input, { partial: true });
  const { count } = await getPrisma().review.updateMany({
    where: { id },
    data,
  });
  if (!count) return null;
  const review = await getPrisma().review.findUnique({
    where: { id },
    include: { user: USER_INCLUDE },
  });
  if (!review) return null;
  await calcAvgRatings(review.tourId);
  return serialize(review);
};

export const remove = async (id: string) => {
  const review = await getPrisma().review.findUnique({
    where: { id },
    select: { tourId: true },
  });
  if (!review) return false;
  const { count } = await getPrisma().review.deleteMany({ where: { id } });
  if (count) await calcAvgRatings(review.tourId);
  return count > 0;
};
