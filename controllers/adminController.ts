// Admin panel API (mounted at /api/v1/admin, admin role only, see adminRoutes.ts).
// It reuses the data modules and handlerFactory, with two differences from the
// public API: nothing is hidden (deactivated users, secret tours, reviews of
// secret tours) and lists answer with a total for the pager and accept ?q=
// (text search).
import type { RequestHandler } from 'express';
import sharp from 'sharp';
import { getPrisma } from '../config/db.js';
import * as User from '../models/userModel.js';
import * as Tour from '../models/tourModel.js';
import * as Review from '../models/reviewModel.js';
import * as Booking from '../models/bookingModel.js';
import ApiFilters, {
  type FindManyOptions,
  type QueryFields,
  type Where,
} from '../utils/apiFilters.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/appError.js';
import { assertImage, sharpInput } from '../utils/upload.js';
import { saveImage } from '../utils/imageStorage.js';
import { ROLES } from '../schemas/user.js';
import * as factory from './handlerFactory.js';
import { currentUser } from './authController.js';

//--------------------- ADMIN DATA MODULES ---------------------
// What a list needs from an entity (a handlerFactory DataModel plus count/search)
interface AdminModel extends factory.DataModel {
  count(where: Where): Promise<number>;
  // Builds the where clause for ?q=text
  search(q: string): Where;
}

const contains = (q: string) => ({ contains: q, mode: 'insensitive' as const });

const users: AdminModel = {
  queryFields: User.adminQueryFields,
  defaultSort: User.defaultSort,
  findMany: (o) => User.adminFindMany(o),
  findById: (id) => User.adminFindById(id),
  create: (input) => User.adminCreate(input),
  update: (id, input) => User.adminUpdate(id, input),
  remove: (id) => User.adminRemove(id),
  count: (where) => User.adminCount(where),
  search: (q) => ({ OR: [{ name: contains(q) }, { email: contains(q) }] }),
};

const tourQueryFields: QueryFields = {
  ...Tour.queryFields,
  secretTour: { type: 'boolean' },
};
const HIDDEN = { includeHidden: true };

const tours: AdminModel = {
  queryFields: tourQueryFields,
  selectableFields: Tour.selectableFields,
  defaultSort: 'name',
  findMany: (o: FindManyOptions) => Tour.findMany(o, HIDDEN),
  findById: (id) => Tour.findById(id, HIDDEN),
  create: (input) => Tour.create(input),
  update: (id, input) => Tour.update(id, input, HIDDEN),
  remove: (id) => Tour.remove(id, HIDDEN),
  count: (where) => getPrisma().tour.count({ where }),
  search: (q) => ({ OR: [{ name: contains(q) }, { summary: contains(q) }] }),
};

const reviews: AdminModel = {
  queryFields: Review.queryFields,
  defaultSort: '-createdAt',
  findMany: (o) => Review.findMany(o, HIDDEN),
  findById: (id) => Review.findById(id, HIDDEN),
  create: (input) => Review.create(input, HIDDEN),
  update: (id, input) => Review.update(id, input),
  remove: (id) => Review.remove(id),
  count: (where) => getPrisma().review.count({ where }),
  search: (q) => ({
    OR: [
      { review: contains(q) },
      { tour: { name: contains(q) } },
      { user: { name: contains(q) } },
    ],
  }),
};

const bookings: AdminModel = {
  queryFields: Booking.queryFields,
  defaultSort: '-createdAt',
  findMany: (o) => Booking.findMany(o),
  findById: (id) => Booking.findById(id),
  create: (input) => Booking.create(input),
  update: (id, input) => Booking.update(id, input),
  remove: (id) => Booking.remove(id),
  count: (where) => getPrisma().booking.count({ where }),
  search: (q) => ({
    OR: [
      { tour: { name: contains(q) } },
      { user: { name: contains(q) } },
      { user: { email: contains(q) } },
    ],
  }),
};

//--------------------- LISTS ---------------------
const MAX_SEARCH = 100;

const list = (model: AdminModel) =>
  catchAsync(async (req, res) => {
    const options = new ApiFilters(model, req.query)
      .filter()
      .sort()
      .limitFields()
      .paginate()
      .options();
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q) {
      options.where = {
        AND: [options.where, model.search(q.slice(0, MAX_SEARCH))],
      };
    }
    const [docs, total] = await Promise.all([
      model.findMany(options),
      model.count(options.where),
    ]);
    res.status(200).json({
      status: 'success',
      results: docs.length,
      total,
      data: { data: docs },
    });
  });

export const listUsers = list(users);
export const listTours = list(tours);
export const listReviews = list(reviews);
export const listBookings = list(bookings);

export const getUser = factory.getOne(users);
export const createUser = factory.createOne(users);
export const updateUser = factory.updateOne(users);
export const deleteUser = factory.deleteOne(users);

export const getTour = factory.getOne(tours);
export const createTour = factory.createOne(tours);
export const updateTour = factory.updateOne(tours);
export const deleteTour = factory.deleteOne(tours);

export const getReview = factory.getOne(reviews);
export const createReview = factory.createOne(reviews);
export const updateReview = factory.updateOne(reviews);
export const deleteReview = factory.deleteOne(reviews);

export const getBooking = factory.getOne(bookings);
export const createBooking = factory.createOne(bookings);
export const updateBooking = factory.updateOne(bookings);
export const deleteBooking = factory.deleteOne(bookings);

//--------------------- ADMIN ACCOUNT GUARD ---------------------
export interface AdminChange {
  actorId: string;
  targetId: string;
  targetRole: string;
  targetActive: boolean;
  deleting: boolean;
  nextRole?: string; // role sent in an update
  nextActive?: boolean; // active flag sent in an update
  activeAdminCount: number;
}

// Returns why the change is refused, or null when it is fine. An admin can't
// delete, demote or deactivate their own account, and the last active admin
// can't be removed by anyone (nobody could sign in to the panel again).
export const adminChangeProblem = (c: AdminChange): string | null => {
  const demoting = c.nextRole !== undefined && c.nextRole !== 'admin';
  const deactivating = c.nextActive === false;
  if (!c.deleting && !demoting && !deactivating) return null;
  if (c.actorId === c.targetId) {
    return 'You cannot delete, demote or deactivate your own account.';
  }
  if (c.targetRole === 'admin' && c.targetActive && c.activeAdminCount <= 1) {
    return 'This is the last active administrator and cannot be removed.';
  }
  return null;
};

const guardUserChange = (deleting: boolean): RequestHandler =>
  catchAsync(async (req, res, next) => {
    const id = req.params.id;
    if (!factory.isValidId(id)) return next(new AppError('Invalid id', 400));
    const target = await User.adminFindById(id);
    if (!target) return next(new AppError('No document found', 404));
    const body = (req.body ?? {}) as Record<string, unknown>;
    const role =
      typeof body.role === 'string' &&
      (ROLES as readonly string[]).includes(body.role)
        ? body.role
        : undefined;
    const active =
      body.active === false || body.active === 'false'
        ? false
        : body.active === true || body.active === 'true'
          ? true
          : undefined;
    const problem = adminChangeProblem({
      actorId: currentUser(req).id,
      targetId: target.id,
      targetRole: target.role,
      targetActive: target.active,
      deleting,
      nextRole: role,
      nextActive: active,
      activeAdminCount: await User.adminCountActiveAdmins(),
    });
    if (problem) return next(new AppError(problem, 409));
    next();
  });

export const guardUserUpdate = guardUserChange(false);
export const guardUserDelete = guardUserChange(true);

//--------------------- USER PHOTO (admin edits someone else) ---------------------
// userController.resizeUserPhoto names the file after the logged-in user; here
// it is the edited user's id (checked: letters, digits and hyphens only).
export const resizeUserPhoto = catchAsync(async (req, res, next) => {
  if (!req.file) return next();
  const id = req.params.id;
  if (!factory.isValidId(id)) return next(new AppError('Invalid id', 400));
  await assertImage(req.file.buffer);
  const filename = `user-${id}-${Date.now()}.jpeg`;
  const jpeg = await sharp(req.file.buffer, sharpInput)
    .resize(500, 500)
    .toFormat('jpeg')
    .jpeg({ quality: 90 })
    .toBuffer();
  await saveImage('users', filename, jpeg);
  (req.body as Record<string, unknown>).photo = filename;
  next();
});

//--------------------- DASHBOARD ---------------------
export const getStats = catchAsync(async (_req, res) => {
  const db = getPrisma();
  const [
    tourCount,
    secretTours,
    userCount,
    inactiveUsers,
    reviewCount,
    ratingAvg,
    bookingCount,
    revenue,
    recentBookings,
    recentReviews,
    topTours,
  ] = await Promise.all([
    db.tour.count(),
    db.tour.count({ where: { secretTour: true } }),
    db.user.count(),
    db.user.count({ where: { active: false } }),
    db.review.count(),
    db.review.aggregate({ _avg: { rating: true } }),
    db.booking.count(),
    db.booking.aggregate({ where: { paid: true }, _sum: { price: true } }),
    db.booking.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 5,
      select: {
        id: true,
        price: true,
        paid: true,
        createdAt: true,
        tour: { select: { name: true } },
        user: { select: { name: true } },
      },
    }),
    db.review.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 5,
      select: {
        id: true,
        review: true,
        rating: true,
        tour: { select: { name: true } },
        user: { select: { name: true } },
      },
    }),
    db.tour.findMany({
      orderBy: [{ ratingsAverage: 'desc' }, { ratingsQuantity: 'desc' }],
      take: 3,
      select: {
        id: true,
        name: true,
        ratingsAverage: true,
        ratingsQuantity: true,
      },
    }),
  ]);

  res.status(200).json({
    status: 'success',
    data: {
      tours: tourCount,
      secretTours,
      users: userCount,
      inactiveUsers,
      reviews: reviewCount,
      averageRating:
        ratingAvg._avg.rating === null
          ? null
          : Math.round(ratingAvg._avg.rating * 10) / 10,
      bookings: bookingCount,
      revenue: revenue._sum.price ?? 0,
      recentBookings,
      recentReviews,
      topTours,
    },
  });
});
