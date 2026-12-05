import type { RequestHandler } from 'express';
import * as Review from '../models/reviewModel.js';
import * as Booking from '../models/bookingModel.js';
import * as factory from './handlerFactory.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/appError.js';
import { currentUser } from './authController.js';

// The body as an object we may add to (a JSON body is always one; anything
// else becomes an empty object, which the schema then rejects field by field)
const bodyOf = (req: Parameters<RequestHandler>[0]) => {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    req.body = {};
  }
  return req.body as Record<string, unknown>;
};

// Middleware for nested POST Route to create Reviews (POST /tours/:tourId/reviews). Declare it as a separate middleware @routes/reviewRoutes.ts.
export const setTourUserIds: RequestHandler = (req, _res, next) => {
  const body = bodyOf(req);
  // On the nested route the tour in the URL wins over the body
  body.tour = req.params.tourId ?? body.tour;
  // Always the logged-in user: a review can never be posted in someone else's name.
  body.user = currentUser(req).id;
  next();
};

// A user may only review a tour they have booked (admins may review any tour).
// Runs after setTourUserIds. A missing or malformed tour id is left to the Zod
// schema, which answers with the usual validation message.
export const checkTourBooked = catchAsync(async (req, _res, next) => {
  const user = currentUser(req);
  if (user.role === 'admin') return next();
  const tourId = (req.body as Record<string, unknown> | undefined)?.tour;
  if (typeof tourId !== 'string' || !factory.isValidId(tourId)) return next();
  if (!(await Booking.exists(user.id, tourId))) {
    return next(new AppError('You can only review tours you have booked', 403));
  }
  next();
});

// Only the author of a review (or an admin) may update or delete it.
export const checkReviewOwner = catchAsync(async (req, res, next) => {
  if (!factory.isValidId(req.params.id)) {
    return next(new AppError('Invalid id', 400));
  }
  const ownerId = await Review.findOwnerId(req.params.id);
  if (!ownerId) {
    return next(new AppError('No document found with that ID', 404));
  }
  const user = currentUser(req);
  if (ownerId !== user.id && user.role !== 'admin') {
    return next(
      new AppError('You can only change or delete your own reviews', 403),
    );
  }
  // (A review cannot be moved to another user or tour: the update schema has
  // only review and rating.)
  next();
});

// Middleware for nested GET Route to get All Reviews (GET /tours/:tourId/reviews). Declare it as a separate middleware @routes/reviewRoutes.ts.
export const setTourIdFilter: RequestHandler = (req, _res, next) => {
  // req.idFilter is used in factory.getAll to filter by tourId if it is present in the params.
  if (req.params.tourId) req.idFilter = { tourId: req.params.tourId };
  next();
};

export const getAllReviews = factory.getAll(Review);
export const getReview = factory.getOne(Review);
// review, rating + tour and user (set by setTourUserIds)
export const createReview = factory.createOne(Review);
// tour and user can't change after creation
export const updateReview = factory.updateOne(Review);
export const deleteReview = factory.deleteOne(Review);
