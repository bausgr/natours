import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { ValidationError, parseOrThrow } from '../utils/validation.js';
import { checkEnv } from '../config/env.js';
import { isValidId } from '../controllers/handlerFactory.js';
import * as Tour from '../models/tourModel.js';
import * as User from '../models/userModel.js';
import * as Review from '../models/reviewModel.js';
import { bookingSchema } from '../schemas/booking.js';
import { passwordSchema, selfUpdateSchema } from '../schemas/user.js';

const errorOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    return err as ValidationError;
  }
  return null;
};

describe('parseOrThrow', () => {
  it('returns the parsed value', () => {
    expect(
      parseOrThrow(z.object({ a: z.coerce.number() }), { a: '2' }),
    ).toEqual({ a: 2 });
  });

  it('throws one ValidationError (400) listing every message once', () => {
    const schema = z.object({
      a: z.string({ error: 'a must be text' }),
      b: z.array(z.string({ error: 'b must be text' })),
    });
    const err = errorOf(() => parseOrThrow(schema, { a: 1, b: [1, 2] }));
    expect(err).toBeInstanceOf(ValidationError);
    expect(err?.statusCode).toBe(400);
    expect(err?.message).toBe(
      'Invalid input data: a must be text. b must be text',
    );
  });
});

describe('allowlists (unknown fields never reach the database)', () => {
  it('drops tour fields that may not be set', () => {
    const { data } = Tour.checkTour(
      { price: 100, ratingsAverage: 5, slug: 'x', createdAt: '2020-01-01' },
      { partial: true },
    );
    expect(data).toEqual({ price: 100 });
  });

  it('updateMe cannot change the role', () => {
    expect(
      selfUpdateSchema.parse({ name: 'Ann', role: 'admin', active: false }),
    ).toEqual({ name: 'Ann' });
  });

  it('the admin update maps the role, ignores the password', () => {
    expect(
      User.checkUser({ role: 'guide', password: 'x' }, { partial: true }),
    ).toEqual({ role: 'guide' });
  });

  it('a review update cannot move the review', () => {
    expect(
      Review.checkReview(
        { review: 'Ok', tour: 'other', user: 'someone' },
        { partial: true },
      ),
    ).toEqual({ review: 'Ok' });
  });
});

describe('field checks', () => {
  it('names each bad location by its index', () => {
    const err = errorOf(() =>
      Tour.checkTour(
        { locations: [{ coordinates: [1, 2] }, { coordinates: ['x', 2] }] },
        { partial: true },
      ),
    );
    expect(err?.message).toContain('locations[1] longitude must be a number');
  });

  it('treats null as no rating', () => {
    expect(Review.checkReview({ rating: null }, { partial: true })).toEqual({});
  });

  it('checks password and confirmation together', () => {
    expect(
      errorOf(() => parseOrThrow(passwordSchema, { password: 'long enough' }))
        ?.message,
    ).toContain('Please confirm your password');
    expect(
      errorOf(() => parseOrThrow(passwordSchema, { passwordConfirm: 'x' }))
        ?.message,
    ).toContain('Please provide a valid password');
  });

  it('bookings keep their messages', () => {
    const err = errorOf(() => parseOrThrow(bookingSchema, { price: 'x' }));
    expect(err?.message).toContain('Booking must belong to a tour!');
    expect(err?.message).toContain('Booking must belong to a user!');
    expect(err?.message).toContain('price must be a number');
    expect(
      parseOrThrow(bookingSchema, {
        tour: 't',
        user: 'u',
        price: '12',
        paid: 'false',
      }),
    ).toEqual({ tour: 't', user: 'u', price: 12, paid: false });
  });

  it('accepts uuids and Mongo ids, nothing else', () => {
    expect(isValidId('5c88fa8cf4afda39709c2955')).toBe(true);
    expect(isValidId('0b8c1f6e-6f0b-4a39-9a43-6c0c6b1f2d3e')).toBe(true);
    expect(isValidId('../etc')).toBe(false);
    expect(isValidId('')).toBe(false);
    expect(isValidId(['a'])).toBe(false);
  });
});

describe('checkEnv', () => {
  const good = {
    NODE_ENV: 'development',
    BASE_URL: 'http://localhost:3000',
    DATABASE_URL: 'postgresql://u:p@localhost:5432/natours',
    JWT_SECRET: 'x'.repeat(32),
    JWT_EXPIRES_IN: '90d',
    JWT_COOKIE_EXPIRES_IN: '90',
    STRIPE_SECRET_KEY: 'sk_test_x',
    STRIPE_WEBHOOK_SECRET: 'whsec_x',
    TRUST_PROXY: '0',
  };

  it('accepts a complete environment', () => {
    expect(checkEnv(good)).toEqual([]);
  });

  it('lists every problem, empty values count as missing', () => {
    const problems = checkEnv({
      NODE_ENV: 'production',
      BASE_URL: 'http://example.com/',
      DATABASE_URL: '',
      JWT_SECRET: 'short',
      JWT_COOKIE_EXPIRES_IN: 'soon',
      TRUST_PROXY: 'yes',
    });
    expect(problems).toEqual([
      'BASE_URL must not end with a slash',
      'DATABASE_URL is missing (e.g. postgresql://USER:PASSWORD@localhost:5432/natours)',
      'JWT_SECRET must be at least 32 characters',
      'JWT_EXPIRES_IN is missing (e.g. 90d)',
      'JWT_COOKIE_EXPIRES_IN must be a number of days (e.g. 90)',
      'STRIPE_SECRET_KEY is missing (sk_test_... locally)',
      'STRIPE_WEBHOOK_SECRET is missing (whsec_... from stripe listen)',
      'TRUST_PROXY must be a whole number of proxy hops (e.g. 1)',
      'BASE_URL must start with https:// in production',
    ]);
  });

  it('refuses a BASE_URL that is not a URL and a non-Postgres database', () => {
    const problems = checkEnv({
      ...good,
      BASE_URL: 'not a url',
      DATABASE_URL: 'mysql://x',
    });
    expect(problems).toContain('BASE_URL is not a valid URL');
    expect(problems).toContain('DATABASE_URL must start with postgresql://');
  });
});

describe('image file names', () => {
  it.each(['default.jpg', 'tour-1-cover.jpg', 'user-6f1c-1700000000.jpeg'])(
    'accepts %s as a photo',
    (photo) => {
      expect(selfUpdateSchema.safeParse({ photo }).success).toBe(true);
    },
  );

  it.each(['../../etc/passwd', 'a/b.jpg', 'x.svg', 'x', 'a b.jpg', ''])(
    'refuses %j as a photo',
    (photo) => {
      expect(selfUpdateSchema.safeParse({ photo }).success).toBe(false);
    },
  );
});
