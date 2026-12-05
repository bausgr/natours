import { describe, it, expect } from 'vitest';
import ApiFilters, { type QueryModel } from '../utils/apiFilters.js';
import * as Tour from '../models/tourModel.js';
import * as User from '../models/userModel.js';
import * as Review from '../models/reviewModel.js';

const build = (model: QueryModel, query: Record<string, unknown>) =>
  new ApiFilters(model, query)
    .filter()
    .sort()
    .limitFields()
    .paginate()
    .options();

describe('ApiFilters: inherited object keys', () => {
  it('ignores ?constructor=x and ?toString=x instead of failing', () => {
    expect(build(Tour, { constructor: 'x', toString: 'y' }).where).toEqual({});
  });
});

describe('ApiFilters', () => {
  it('uses the defaults: sort by price, page 1, limit 100, all fields', () => {
    expect(build(Tour, {})).toEqual({
      where: {},
      orderBy: [{ price: 'asc' }, { id: 'asc' }],
      fields: null,
      skip: 0,
      take: 100,
    });
  });

  it('converts values to the field type and maps operators', () => {
    const { where } = build(Tour, {
      duration: '5',
      price: { lt: '1000', gte: '400' },
      difficulty: 'easy',
    });
    expect(where).toEqual({
      duration: 5,
      price: { lt: 1000, gte: 400 },
      difficulty: 'easy',
    });
  });

  it('turns repeated values into an in-list', () => {
    const { where } = build(Tour, { difficulty: ['easy', 'medium'] });
    expect(where).toEqual({ difficulty: { in: ['easy', 'medium'] } });
  });

  it('ignores unknown operators and non-string operator values', () => {
    const { where } = build(Tour, {
      price: { ne: '5', $where: '1', gt: { nested: '1' } },
    });
    expect(where).toEqual({});
  });

  it('rejects values of the wrong type with a 400', () => {
    expect(() => build(Tour, { price: 'abc' })).toThrow(/Invalid value/);
    expect(() => build(Tour, { difficulty: 'extreme' })).toThrow(
      /Invalid value/,
    );
    expect(() => build(Tour, { duration: { gte: 'x' } })).toThrow(
      expect.objectContaining({ statusCode: 400 }),
    );
  });

  it('caps a huge page instead of failing', () => {
    expect(build(Tour, { page: '999999999999', limit: '10' })).toMatchObject({
      skip: 99990,
      take: 10,
    });
  });

  it('never filters, sorts or selects hidden fields', () => {
    const user = build(User, {
      password: 'x',
      passwordResetToken: 'x',
      active: 'false',
      sort: 'passwordResetToken,-password',
      fields: 'password,+password,active,name',
    });
    expect(user.where).toEqual({});
    expect(user.orderBy).toEqual([{ name: 'asc' }, { id: 'asc' }]);
    expect(user.fields).toEqual(['name']);

    const tour = build(Tour, { createdAt: '2020-01-01', secretTour: 'true' });
    expect(tour.where).toEqual({});
  });

  it('maps API names to columns (review tour → tourId)', () => {
    const { where, orderBy } = build(Review, {
      tour: 'abc',
      sort: '-rating',
    });
    expect(where).toEqual({ tourId: 'abc' });
    expect(orderBy).toEqual([{ rating: 'desc' }, { id: 'asc' }]);
  });

  it('converts the role lead-guide to the database value', () => {
    expect(build(User, { role: 'lead-guide' }).where).toEqual({
      role: 'lead_guide',
    });
  });

  it('selects listed fields, or all but the excluded ones', () => {
    expect(build(Tour, { fields: 'name,price,startLocation' }).fields).toEqual([
      'name',
      'price',
      'startLocation',
    ]);
    const all = build(Tour, { fields: '-description,-summary' }).fields;
    expect(all).toContain('name');
    expect(all).not.toContain('description');
    expect(all).not.toContain('summary');
  });

  it('pages with page >= 1 and limit 1-100', () => {
    expect(build(Tour, { page: '3', limit: '10' })).toMatchObject({
      skip: 20,
      take: 10,
    });
    expect(build(Tour, { page: '-2', limit: '1000' })).toMatchObject({
      skip: 0,
      take: 100,
    });
    expect(build(Tour, { limit: '0' })).toMatchObject({ take: 100 });
  });
});
