// Stripe Checkout bookings. A booking is created ONLY by webhookCheckout, after
// Stripe has confirmed the payment and the signature has been verified; never
// from a redirect or from query parameters. The admin panel manages bookings
// through /api/v1/admin (adminController), not through this file.
import type { RequestHandler } from 'express';
import Stripe from 'stripe';
import * as Tour from '../models/tourModel.js';
import * as Booking from '../models/bookingModel.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/appError.js';
import { currentUser } from './authController.js';
import { isValidId } from './handlerFactory.js';

// Created on first use, so importing this file needs no Stripe key
let stripe: Stripe | undefined;
const getStripe = () => {
  stripe ??= new Stripe(process.env.STRIPE_SECRET_KEY ?? '');
  return stripe;
};

export const getCheckoutSession = catchAsync(async (req, res, next) => {
  // 1) The tour being booked (price always comes from the database)
  const { tourId } = req.params;
  if (!isValidId(tourId)) return next(new AppError('Invalid id', 400));
  const tour = await Tour.findById(tourId);
  if (!tour?.name || tour.price === undefined) {
    return next(new AppError('No tour found with that ID', 404));
  }
  // 2) A tour is bought only once per user
  const user = currentUser(req);
  if (await Booking.exists(user.id, tourId)) {
    return next(new AppError('You have already booked this tour', 409));
  }
  const base = process.env.BASE_URL ?? '';
  const unitAmount = Math.round(tour.price * 100);
  // 3) Checkout session (links from BASE_URL, never from the Host header).
  // metadata is what the webhook reads to create the booking; it also records
  // the amount and currency the server asked for, so the webhook can check them.
  let session: Stripe.Checkout.Session;
  try {
    session = await getStripe().checkout.sessions.create({
      payment_method_types: ['card'],
      success_url: `${base}/my-tours?payment=success`,
      cancel_url: `${base}/tour/${tour.slug}`,
      customer_email: user.email,
      client_reference_id: user.id,
      metadata: {
        tourId,
        userId: user.id,
        amount: String(unitAmount),
        currency: 'usd',
      },
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'usd',
            unit_amount: unitAmount,
            product_data: {
              name: `${tour.name} Tour`,
              ...(tour.description && { description: tour.description }),
            },
          },
        },
      ],
      mode: 'payment',
    });
  } catch (err) {
    // e.g. an amount below Stripe's minimum: a clear 400, not a generic 500
    if (err instanceof Stripe.errors.StripeInvalidRequestError) {
      console.error('Stripe refused the checkout session:', err.message);
      return next(
        new AppError(
          'This tour cannot be booked online right now. Please contact us.',
          400,
        ),
      );
    }
    throw err;
  }

  // 4) The browser goes to Stripe's hosted payment page
  res.status(200).json({ status: 'success', session: { url: session.url } });
});

// Why a paid session must NOT become a booking (undefined = fine). Sessions
// made before the amount was kept in metadata are only checked for the currency.
export const paymentProblem = (
  session: Pick<
    Stripe.Checkout.Session,
    'currency' | 'amount_total' | 'metadata'
  >,
): string | undefined => {
  if (session.currency !== 'usd') {
    return `currency is ${session.currency ?? '?'}, expected usd`;
  }
  const expected = session.metadata?.amount;
  if (expected !== undefined && String(session.amount_total) !== expected) {
    return `paid ${session.amount_total ?? '?'}, expected ${expected}`;
  }
  return undefined;
};

// POST /api/v1/bookings/webhook. Mounted in app.ts BEFORE express.json with
// express.raw: the signature is checked against the exact bytes Stripe sent.
export const webhookCheckout: RequestHandler = catchAsync(async (req, res) => {
  const signature = req.get('stripe-signature');
  let event: Stripe.Event;
  try {
    if (!signature || !Buffer.isBuffer(req.body)) throw new Error('No payload');
    event = getStripe().webhooks.constructEvent(
      req.body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET ?? '',
    );
  } catch {
    res.status(400).send('Webhook signature check failed');
    return;
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const { tourId, userId } = session.metadata ?? {};
    if (session.payment_status === 'paid' && tourId && userId) {
      // The session was created by this server with a known amount and
      // currency (kept in its metadata). If the payment differs, no booking is
      // made and the session is logged for a manual look or refund.
      const problem = paymentProblem(session);
      if (problem) {
        console.error(`Paid session ${session.id} not booked: ${problem}`);
        res.status(200).json({ received: true });
        return;
      }
      const result = await Booking.createFromPayment({
        tourId,
        userId,
        price: (session.amount_total ?? 0) / 100,
        stripeSessionId: session.id,
      });
      if (result === 'gone') {
        // Tour or user deleted during checkout: nothing to book. Answer 200 so
        // Stripe stops retrying; the payment needs a manual refund.
        console.error(
          `Paid session ${session.id}: tour or user no longer exists`,
        );
      } else if (result === 'duplicate') {
        // Stripe retried the event, or the user paid twice for one tour
        // (then the second payment needs a manual refund).
        console.warn(`Booking not created again for session ${session.id}`);
      }
    } else if (session.payment_status === 'paid') {
      console.error(`Paid session ${session.id} has no tour/user metadata`);
    }
  }
  // Every other event type is acknowledged and ignored
  res.status(200).json({ received: true });
});
