// Review gating: a user may only review a tour they have booked.
// No database: the booking lookup is mocked.
import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Booking from '../models/bookingModel.js';
import { checkTourBooked } from '../controllers/reviewController.js';
import * as Tour from '../models/tourModel.js';
import Stripe from 'stripe';
import {
  getCheckoutSession,
  paymentProblem,
  webhookCheckout,
} from '../controllers/bookingController.js';

const constructEvent = vi.fn();
const sessionsCreate = vi.fn();

vi.mock('stripe', () => {
  class StripeInvalidRequestError extends Error {}
  return {
    default: class {
      static errors = { StripeInvalidRequestError };
      webhooks = { constructEvent };
      checkout = { sessions: { create: sessionsCreate } };
    },
  };
});
vi.mock('../models/bookingModel.js', () => ({
  exists: vi.fn(),
  createFromPayment: vi.fn(),
}));
vi.mock('../models/tourModel.js', () => ({ findById: vi.fn() }));

const run = async (role: string, body: unknown) => {
  const next = vi.fn() as unknown as NextFunction & ReturnType<typeof vi.fn>;
  const req = { user: { id: 'me', role }, body } as unknown as Request;
  checkTourBooked(req, {} as Response, next);
  await vi.waitFor(() => expect(next).toHaveBeenCalled());
  return (next as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as
    { statusCode?: number; message?: string } | undefined;
};

beforeEach(() => vi.mocked(Booking.exists).mockReset());

describe('checkTourBooked', () => {
  it('refuses a review of a tour the user has not booked (403)', async () => {
    vi.mocked(Booking.exists).mockResolvedValue(false);
    const err = await run('user', { tour: 'tour-1' });
    expect(err?.statusCode).toBe(403);
    expect(err?.message).toBe('You can only review tours you have booked');
    expect(Booking.exists).toHaveBeenCalledWith('me', 'tour-1');
  });

  it('lets a user review a booked tour', async () => {
    vi.mocked(Booking.exists).mockResolvedValue(true);
    expect(await run('user', { tour: 'tour-1' })).toBeUndefined();
  });

  it('lets an admin review any tour without a lookup', async () => {
    expect(await run('admin', { tour: 'tour-1' })).toBeUndefined();
    expect(Booking.exists).not.toHaveBeenCalled();
  });

  it('leaves a missing or malformed tour id to the schema', async () => {
    expect(await run('user', {})).toBeUndefined();
    expect(await run('user', { tour: { $ne: 1 } })).toBeUndefined();
    expect(Booking.exists).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------- webhook
const fakeRes = () => {
  const res = {
    statusCode: 0,
    status: vi.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    send: vi.fn(() => res),
    json: vi.fn(() => res),
  };
  return res;
};

const hook = async (opts: { signature?: string; body?: unknown }) => {
  const res = fakeRes();
  const req = {
    get: (h: string) => (h === 'stripe-signature' ? opts.signature : undefined),
    body: opts.body ?? Buffer.from('{}'),
  } as unknown as Request;
  const next = vi.fn();
  webhookCheckout(req, res as unknown as Response, next);
  await vi.waitFor(() =>
    expect(
      res.status.mock.calls.length + next.mock.calls.length,
    ).toBeGreaterThan(0),
  );
  return res;
};

const paidEvent = (over: Record<string, unknown> = {}) => ({
  type: 'checkout.session.completed',
  data: {
    object: {
      id: 'cs_1',
      payment_status: 'paid',
      amount_total: 49700,
      currency: 'usd',
      metadata: {
        tourId: 't1',
        userId: 'u1',
        amount: '49700',
        currency: 'usd',
      },
      ...over,
    },
  },
});

describe('webhookCheckout', () => {
  beforeEach(() => {
    vi.mocked(Tour.findById).mockResolvedValue({ price: 497 });
    constructEvent.mockReset();
    vi.mocked(Booking.createFromPayment).mockReset();
  });

  it('refuses a request without a signature (400)', async () => {
    const res = await hook({});
    expect(res.statusCode).toBe(400);
    expect(Booking.createFromPayment).not.toHaveBeenCalled();
  });

  it('refuses a bad signature (400)', async () => {
    constructEvent.mockImplementation(() => {
      throw new Error('bad signature');
    });
    expect((await hook({ signature: 'x' })).statusCode).toBe(400);
    expect(Booking.createFromPayment).not.toHaveBeenCalled();
  });

  it('refuses a body that was already parsed (not raw bytes)', async () => {
    expect((await hook({ signature: 'x', body: {} })).statusCode).toBe(400);
  });

  it('creates the booking from a paid session, price in dollars', async () => {
    constructEvent.mockReturnValue(paidEvent());
    vi.mocked(Booking.createFromPayment).mockResolvedValue('created');
    const res = await hook({ signature: 'ok' });
    expect(res.statusCode).toBe(200);
    expect(Booking.createFromPayment).toHaveBeenCalledWith({
      tourId: 't1',
      userId: 'u1',
      price: 497,
      stripeSessionId: 'cs_1',
    });
  });

  it('answers 200 and creates nothing twice when the tour or user is gone', async () => {
    constructEvent.mockReturnValue(paidEvent());
    vi.mocked(Booking.createFromPayment).mockResolvedValue('gone');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await hook({ signature: 'ok' })).statusCode).toBe(200);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('books nothing when the paid amount differs from the session amount, and logs it', async () => {
    constructEvent.mockReturnValue(paidEvent({ amount_total: 100 }));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await hook({ signature: 'ok' })).statusCode).toBe(200);
    expect(Booking.createFromPayment).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('books nothing when the currency is not usd', async () => {
    constructEvent.mockReturnValue(paidEvent({ currency: 'eur' }));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await hook({ signature: 'ok' })).statusCode).toBe(200);
    expect(Booking.createFromPayment).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('still books an older session without an amount in its metadata', async () => {
    constructEvent.mockReturnValue(
      paidEvent({ metadata: { tourId: 't1', userId: 'u1' } }),
    );
    vi.mocked(Booking.createFromPayment).mockResolvedValue('created');
    expect((await hook({ signature: 'ok' })).statusCode).toBe(200);
    expect(Booking.createFromPayment).toHaveBeenCalledOnce();
  });

  it('answers 200 for a repeated event (duplicate)', async () => {
    constructEvent.mockReturnValue(paidEvent());
    vi.mocked(Booking.createFromPayment).mockResolvedValue('duplicate');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await hook({ signature: 'ok' })).statusCode).toBe(200);
    warn.mockRestore();
  });

  it('creates nothing for an unpaid session or another event type', async () => {
    constructEvent.mockReturnValue(paidEvent({ payment_status: 'unpaid' }));
    expect((await hook({ signature: 'ok' })).statusCode).toBe(200);
    constructEvent.mockReturnValue({ type: 'charge.refunded', data: {} });
    expect((await hook({ signature: 'ok' })).statusCode).toBe(200);
    expect(Booking.createFromPayment).not.toHaveBeenCalled();
  });
});

// --------------------------------------------------------------- checkout
const checkout = async (tourId: string) => {
  const res = fakeRes();
  const req = {
    params: { tourId },
    user: { id: 'u1', email: 'a@example.com', role: 'user' },
  } as unknown as Request;
  const next = vi.fn();
  getCheckoutSession(req, res as unknown as Response, next);
  await vi.waitFor(() =>
    expect(
      res.status.mock.calls.length + next.mock.calls.length,
    ).toBeGreaterThan(0),
  );
  return {
    res,
    error: next.mock.calls[0]?.[0] as { statusCode?: number } | undefined,
  };
};

describe('getCheckoutSession', () => {
  beforeEach(() => {
    vi.mocked(Tour.findById).mockReset();
    vi.mocked(Booking.exists).mockReset();
    sessionsCreate.mockReset();
    process.env.BASE_URL = 'http://localhost:3000';
  });

  it('rejects an invalid id (400)', async () => {
    expect((await checkout('bad id!')).error?.statusCode).toBe(400);
  });

  it('404 for an unknown tour', async () => {
    vi.mocked(Tour.findById).mockResolvedValue(null);
    expect((await checkout('t1')).error?.statusCode).toBe(404);
  });

  it('409 when the tour is already booked, no session is created', async () => {
    vi.mocked(Tour.findById).mockResolvedValue({
      name: 'A',
      price: 10,
      slug: 'a',
    });
    vi.mocked(Booking.exists).mockResolvedValue(true);
    expect((await checkout('t1')).error?.statusCode).toBe(409);
    expect(sessionsCreate).not.toHaveBeenCalled();
  });

  it('charges the database price and returns only the Stripe URL', async () => {
    vi.mocked(Tour.findById).mockResolvedValue({
      name: 'A',
      price: 497,
      slug: 'a',
    });
    vi.mocked(Booking.exists).mockResolvedValue(false);
    sessionsCreate.mockResolvedValue({
      id: 'cs_1',
      url: 'https://checkout.stripe.com/x',
    });
    const { res } = await checkout('t1');
    expect(res.statusCode).toBe(200);
    const args = sessionsCreate.mock.calls[0]?.[0] as {
      line_items: { price_data: { unit_amount: number } }[];
      metadata: Record<string, string>;
    };
    expect(args.line_items[0]?.price_data.unit_amount).toBe(49700);
    expect(args.metadata).toEqual({
      tourId: 't1',
      userId: 'u1',
      amount: '49700',
      currency: 'usd',
    });
    expect(res.json).toHaveBeenCalledWith({
      status: 'success',
      session: { url: 'https://checkout.stripe.com/x' },
    });
  });

  it('answers 400, not 500, when Stripe refuses the session (e.g. amount too low)', async () => {
    vi.mocked(Tour.findById).mockResolvedValue({
      name: 'A',
      price: 0.1,
      slug: 'a',
    });
    vi.mocked(Booking.exists).mockResolvedValue(false);
    sessionsCreate.mockRejectedValue(
      new Stripe.errors.StripeInvalidRequestError({
        message: 'Amount must be at least 50 cents',
        type: 'invalid_request_error',
      }),
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await checkout('t1')).error?.statusCode).toBe(400);
    log.mockRestore();
  });
});

describe('paymentProblem', () => {
  it('accepts a matching usd payment', () => {
    expect(
      paymentProblem({
        currency: 'usd',
        amount_total: 100,
        metadata: { amount: '100' },
      }),
    ).toBeUndefined();
  });
  it('flags another currency or amount', () => {
    expect(
      paymentProblem({ currency: 'eur', amount_total: 1, metadata: {} }),
    ).toMatch(/currency/);
    expect(
      paymentProblem({
        currency: 'usd',
        amount_total: 1,
        metadata: { amount: '2' },
      }),
    ).toMatch(/expected 2/);
  });
});
