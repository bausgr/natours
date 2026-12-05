import { describe, it, expect } from 'vitest';
import * as Tour from '../models/tourModel.js';
import * as User from '../models/userModel.js';
import * as Review from '../models/reviewModel.js';

const validTour = {
  name: 'The Forest Hiker',
  duration: 5,
  maxGroupSize: 25,
  difficulty: 'easy',
  price: 397,
  summary: '  Breathtaking hike  ',
  imageCover: 'tour-1-cover.jpg',
  startLocation: {
    coordinates: [-116.214531, 51.417611],
    address: 'Banff, Canada',
    description: 'Banff',
  },
  locations: [{ coordinates: [-116.2, 51.4], description: 'Day 1', day: 1 }],
  guides: ['a', 'b', 'a'],
};

const messageOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (err) {
    const e = err as { message: string; statusCode?: number };
    return { message: e.message, status: e.statusCode };
  }
  return null;
};

describe('checkTour', () => {
  it('converts a valid tour (lat/lng from [lng, lat], trimmed text)', () => {
    const { data, relations } = Tour.checkTour(validTour);
    expect(data).toMatchObject({
      name: 'The Forest Hiker',
      summary: 'Breathtaking hike',
      startLat: 51.417611,
      startLng: -116.214531,
    });
    expect(relations.locations![0]).toMatchObject({
      lat: 51.4,
      lng: -116.2,
      day: 1,
      sortOrder: 0,
    });
    expect(relations.guides!.map((g) => g.userId)).toEqual(['a', 'b']);
  });

  it('reports every missing required field with the old messages', () => {
    const err = messageOf(() => Tour.checkTour({}));
    expect(err?.status).toBe(400);
    expect(err?.message).toMatch(/^Invalid input data: /);
    [
      'A tour must have a name',
      'A tour must have a duration',
      'A tour must have a group size',
      'A tour must have a difficulty',
      'A tour must have a price',
      'A tour must have a summary',
      'A tour must have a cover image',
    ].forEach((m) => expect(err?.message).toContain(m));
  });

  it('checks name length and difficulty', () => {
    expect(
      messageOf(() => Tour.checkTour({ ...validTour, name: 'Short' }))?.message,
    ).toContain('more or equal to 10 characters');
    expect(
      messageOf(() => Tour.checkTour({ ...validTour, difficulty: 'hard' }))
        ?.message,
    ).toContain('Difficulty is easy,medium or difficult');
  });

  it('keeps priceDiscount below the price, also against the stored price', () => {
    expect(
      messageOf(() => Tour.checkTour({ ...validTour, priceDiscount: 500 }))
        ?.message,
    ).toContain('Discount price (500) should be below the regular price!');
    expect(
      messageOf(() =>
        Tour.checkTour(
          { priceDiscount: 300 },
          { partial: true, stored: { price: 200 } },
        ),
      )?.message,
    ).toContain('Discount price (300)');
    expect(
      Tour.checkTour(
        { priceDiscount: 100 },
        { partial: true, stored: { price: 200 } },
      ).data,
    ).toEqual({ priceDiscount: 100 });
  });

  it('on update only checks the given fields', () => {
    expect(Tour.checkTour({ price: '450' }, { partial: true }).data).toEqual({
      price: 450,
    });
  });

  it('rejects coordinates that are out of range or not numbers', () => {
    expect(
      messageOf(() =>
        Tour.checkTour({
          ...validTour,
          startLocation: { coordinates: [200, 10] },
        }),
      )?.message,
    ).toContain('out of range');
    expect(
      messageOf(() =>
        Tour.checkTour({ ...validTour, duration: 'five' }, { partial: true }),
      )?.message,
    ).toContain('duration must be a number');
  });
});

describe('Tour.serialize', () => {
  it('rebuilds the GeoJSON-like shape and durationWeeks', () => {
    const out = Tour.serialize({
      id: 't1',
      name: 'X',
      duration: 14,
      priceDiscount: null,
      startLat: 1,
      startLng: 2,
      startAddress: 'A',
      startDescription: null,
      locations: [
        { id: 'l1', lat: 3, lng: 4, address: null, description: 'D', day: 2 },
      ],
      guides: [
        {
          user: {
            id: 'u1',
            name: 'G',
            photo: 'p',
            role: 'lead_guide',
            active: true,
          },
        },
        {
          user: {
            id: 'u2',
            name: 'Gone',
            photo: 'p',
            role: 'guide',
            active: false,
          },
        },
      ],
    } as unknown as Tour.TourRow);
    expect(out.startLocation).toEqual({
      type: 'Point',
      coordinates: [2, 1],
      address: 'A',
    });
    expect(out.locations?.[0]).toEqual({
      type: 'Point',
      coordinates: [4, 3],
      id: 'l1',
      description: 'D',
      day: 2,
    });
    expect(out.guides).toEqual([
      { id: 'u1', name: 'G', photo: 'p', role: 'lead-guide' },
    ]);
    expect(out.durationWeeks).toBe(2);
    expect(out).not.toHaveProperty('priceDiscount');
  });
});

describe('checkUser / checkPassword', () => {
  it('lowercases the email and maps lead-guide', () => {
    expect(
      User.checkUser(
        { name: ' Ann ', email: 'Ann@Example.COM', role: 'lead-guide' },
        { partial: true },
      ),
    ).toEqual({ name: 'Ann', email: 'ann@example.com', role: 'lead_guide' });
  });

  it('uses the old messages', () => {
    expect(messageOf(() => User.checkUser({}))?.message).toContain(
      'A user must have a name',
    );
    expect(
      messageOf(() => User.checkUser({ name: 'A', email: 'nope' }))?.message,
    ).toContain('Please provide a valid e-mail');
    expect(
      messageOf(() => User.checkUser({ role: 'boss' }, { partial: true }))
        ?.message,
    ).toContain('Role must be one of');
    expect(
      messageOf(() => User.checkPassword('short', 'short'))?.message,
    ).toContain('at least 8 characters');
    expect(
      messageOf(() => User.checkPassword('long enough', 'different'))?.message,
    ).toContain('Passwords are not the same!');
    expect(
      messageOf(() => User.checkPassword('long enough', 'long enough')),
    ).toBe(null);
  });

  it('serializes without secrets', () => {
    expect(
      User.serialize({
        id: '1',
        name: 'A',
        email: 'a@b.c',
        photo: 'x',
        role: 'admin',
        password: 'hash',
        passwordResetToken: 't',
        active: true,
      } as Parameters<typeof User.serialize>[0]),
    ).toEqual({
      id: '1',
      name: 'A',
      email: 'a@b.c',
      photo: 'x',
      role: 'admin',
    });
  });

  it('changedPasswordAfter compares with the token time', () => {
    const changed = new Date(2000000 * 1000);
    expect(User.changedPasswordAfter(changed, 1999999)).toBe(true);
    expect(User.changedPasswordAfter(changed, 2000001)).toBe(false);
    expect(User.changedPasswordAfter(null, 1)).toBe(false);
  });
});

describe('checkReview', () => {
  it('needs text, tour and user; rating 1-5', () => {
    const err = messageOf(() => Review.checkReview({ rating: 7 }));
    expect(err?.message).toContain('Review can not be empty!');
    expect(err?.message).toContain('Rating must be at most 5');
    expect(err?.message).toContain('Review must belong to a tour');
    expect(err?.message).toContain('Review must belong to a user');
  });

  it('maps tour/user to the columns and allows partial updates', () => {
    expect(
      Review.checkReview({ review: 'Nice', rating: '4', tour: 't', user: 'u' }),
    ).toEqual({ review: 'Nice', rating: 4, tourId: 't', userId: 'u' });
    expect(Review.checkReview({ rating: 2 }, { partial: true })).toEqual({
      rating: 2,
    });
  });
});

describe('review fixes', () => {
  it('shows a deactivated author as a placeholder', () => {
    const out = Review.serialize({
      id: 'r1',
      review: 'Great',
      rating: 5,
      tourId: 't1',
      user: { id: 'u1', name: 'Gone', photo: 'x.jpg', active: false },
    });
    expect(out.user).toEqual({ name: 'Former user', photo: 'default.jpg' });
  });

  it('keeps an active author', () => {
    const out = Review.serialize({
      id: 'r1',
      review: 'Great',
      tourId: 't1',
      user: { id: 'u1', name: 'Ann', photo: 'a.jpg', active: true },
    });
    expect(out.user).toEqual({ id: 'u1', name: 'Ann', photo: 'a.jpg' });
  });
});

describe('tour number and discount fixes', () => {
  it('checks the discount when only the price changes', () => {
    expect(
      messageOf(() =>
        Tour.checkTour(
          { price: 100 },
          { partial: true, stored: { price: 500, priceDiscount: 200 } },
        ),
      )?.message,
    ).toContain('Discount price (200) should be below the regular price!');
    expect(
      Tour.checkTour(
        { price: 300 },
        { partial: true, stored: { price: 500, priceDiscount: 200 } },
      ).data,
    ).toEqual({ price: 300 });
  });

  it('allows removing the discount', () => {
    expect(
      Tour.checkTour(
        { priceDiscount: null },
        { partial: true, stored: { price: 500, priceDiscount: 200 } },
      ).data,
    ).toEqual({ priceDiscount: null });
  });

  it('rejects zero, negative and too large numbers', () => {
    const err = messageOf(() =>
      Tour.checkTour(
        { price: 0, duration: -1, maxGroupSize: 3000000000, priceDiscount: -5 },
        { partial: true },
      ),
    );
    expect(err?.status).toBe(400);
    expect(err?.message).toContain('price must be between');
    expect(err?.message).toContain('duration must be between');
    expect(err?.message).toContain('maxGroupSize must be between');
    expect(err?.message).toContain('priceDiscount must be between');
  });
});
