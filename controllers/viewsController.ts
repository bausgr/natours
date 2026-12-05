import type { RequestHandler } from 'express';
import * as Tour from '../models/tourModel.js';
import * as Booking from '../models/bookingModel.js';
import * as Review from '../models/reviewModel.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/appError.js';
import { currentUser } from './authController.js';
import { isValidId } from './handlerFactory.js';

export const getOverview = catchAsync(async (req, res) => {
  // 1) Get tour data from collection
  const tours = await Tour.findMany({ orderBy: [{ price: 'asc' }] });
  // 2) Render that template with the data from 1)
  res.status(200).render('overview', {
    title: 'All Tours',
    tours,
  });
});

export const getTour = catchAsync(async (req, res, next) => {
  // 1) Get the data for the requested tour, including reviews and guides
  const tour = await Tour.findBySlug(req.params.slug ?? '', {
    withReviews: true,
  });

  if (!tour) {
    return next(new AppError('There is no tour with that name!', 404));
  }
  // 2) Has the logged-in user already booked it? (a tour is bought only once)
  const user = res.locals.user as { id: string } | undefined;
  const booked =
    user !== undefined && (await Booking.exists(user.id, tour.id as string));
  // 3) Render template using the data from 1)
  res.status(200).render('tour', {
    title: `${tour.name} Tour`,
    tour,
    booked,
  });
});

export const getLoginForm: RequestHandler = (req, res) => {
  res.status(200).render('login', {
    title: 'Log in',
  });
};

export const getSignupForm: RequestHandler = (req, res) => {
  res.status(200).render('signup', {
    title: 'Sign up',
  });
};

export const getAccount: RequestHandler = (req, res) => {
  res.status(200).render('account', {
    title: 'Your account',
  });
};

// Page opened from the password reset email. The token is only put into the
// form; the API (PATCH /api/v1/users/resetPassword/:token) checks it.
export const getResetPasswordForm: RequestHandler = (req, res) => {
  res.status(200).render('resetPassword', {
    title: 'Reset your password',
    token: req.params.token,
  });
};

// Admin panel pages (views/admin). Only the shell is rendered here; the data
// comes from /api/v1/admin, which checks the role again on every request.
// Run after authController.isLoggedIn.
export const requireAdminPage: RequestHandler = (req, res, next) => {
  const user = res.locals.user as { role?: string } | undefined;
  if (!user) return res.redirect('/login');
  if (user.role !== 'admin') {
    return next(new AppError('You do not have permission to this page', 403));
  }
  res.set('Cache-Control', 'no-store');
  next();
};

export const getAdminPage =
  (page: string, title: string): RequestHandler =>
  (req, res) => {
    res.status(200).render(`admin/${page}`, { title, page });
  };

// New tour (no id) or edit tour (:id)
export const getAdminTourForm: RequestHandler = (req, res, next) => {
  const id = req.params.id;
  if (id !== undefined && !isValidId(id)) {
    return next(new AppError('There is no tour with that id!', 404));
  }
  res.status(200).render('admin/tour-form', {
    title: id ? 'Edit tour' : 'New tour',
    page: 'tours',
    tourId: id ?? '',
  });
};

export const getMyTours = catchAsync(async (req, res) => {
  // 1) Find Bookings
  const tourIDs = await Booking.findTourIdsForUser(currentUser(req).id);
  // 2) Find tours with the returned IDs
  const tours = await Tour.findByIds(tourIDs);

  res.status(200).render('overview', { title: 'My Tours', tours });
});

// My reviews: the user's own reviews (edit/delete) and the booked tours they
// have not reviewed yet (write new). The API checks every change again.
export const getMyReviews = catchAsync(async (req, res) => {
  const userId = currentUser(req).id;
  const [reviews, tourIds] = await Promise.all([
    Review.findForUser(userId),
    Booking.findTourIdsForUser(userId),
  ]);
  const reviewed = new Set(reviews.map((r) => r.tour.id));
  const toReview = (await Tour.findByIds(tourIds)).filter(
    (t) => !reviewed.has(t.id as string),
  );
  res.set('Cache-Control', 'no-store');
  res.status(200).render('myReviews', {
    title: 'My reviews',
    reviews,
    toReview,
  });
});

// Billing: the user's bookings with date, tour, amount and payment status
export const getBilling = catchAsync(async (req, res) => {
  const bookings = await Booking.findForUser(currentUser(req).id);
  const total = bookings.reduce((sum, b) => sum + (b.paid ? b.price : 0), 0);
  res.set('Cache-Control', 'no-store');
  res.status(200).render('billing', { title: 'Billing', bookings, total });
});
