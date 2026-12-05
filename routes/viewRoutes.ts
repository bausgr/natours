import express from 'express';
import * as viewsController from '../controllers/viewsController.js';
import * as authController from '../controllers/authController.js';

const router = express.Router();

// Bookings are never created from a page URL: only the signature-verified Stripe
// webhook (bookingController.webhookCheckout) creates them.
router.get('/', authController.isLoggedIn, viewsController.getOverview);
router.get('/tour/:slug', authController.isLoggedIn, viewsController.getTour);
router.get('/login', authController.isLoggedIn, viewsController.getLoginForm);
router.get('/signup', authController.isLoggedIn, viewsController.getSignupForm);
router.get(
  '/reset-password/:token',
  (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store'); // the token is in the URL
    next();
  },
  viewsController.getResetPasswordForm,
);
// Pages for signed-in users: anonymous visitors (or an expired session) go to
// the login form instead of seeing a 401 error page.
router.get('/me', authController.protectPage, viewsController.getAccount);

router.get('/my-tours', authController.protectPage, viewsController.getMyTours);
router.get(
  '/my-reviews',
  authController.protectPage,
  viewsController.getMyReviews,
);
router.get('/billing', authController.protectPage, viewsController.getBilling);

// Admin panel: anonymous → /login, signed-in non-admin → 403
router.use(
  '/admin',
  authController.isLoggedIn,
  viewsController.requireAdminPage,
);
router.get('/admin', viewsController.getAdminPage('dashboard', 'Dashboard'));
router.get('/admin/users', viewsController.getAdminPage('users', 'Users'));
router.get('/admin/tours', viewsController.getAdminPage('tours', 'Tours'));
router.get('/admin/tours/new', viewsController.getAdminTourForm);
router.get('/admin/tours/:id/edit', viewsController.getAdminTourForm);
router.get(
  '/admin/reviews',
  viewsController.getAdminPage('reviews', 'Reviews'),
);
router.get(
  '/admin/bookings',
  viewsController.getAdminPage('bookings', 'Bookings'),
);

// The old form route POST /submit-user-data was removed: the account page uses
// the API (PATCH /api/v1/users/updateMe), and the route was open to CSRF.

export default router;
