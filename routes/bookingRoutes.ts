import express from 'express';
import * as bookingController from '../controllers/bookingController.js';
import * as authController from '../controllers/authController.js';

// The webhook (POST /webhook) is registered in app.ts, before the body parsers.
const router = express.Router();

// POST, not GET: it calls Stripe, so the CSRF check in app.ts must cover it
router.post(
  '/checkout-session/:tourId',
  authController.protect,
  bookingController.getCheckoutSession,
);

export default router;
