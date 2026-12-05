// Tours in PostgreSQL. Replaces the Mongoose tour schema and its middleware:
// - secret tours are never found (was the pre-find hook); also in the stats,
//   the monthly plan and the geo queries
// - guides are always included with only name, photo and role (was populate)
// - the slug is set from the name on create only (a rename keeps the slug)
// - priceDiscount must stay below the price, on create and on update
// - the output keeps the Mongo shape for the views and the map:
//   startLocation / locations as { type: 'Point', coordinates: [lng, lat], ... }
//   and the virtual durationWeeks
import { toSlug } from '../utils/slug.js';
import { getPrisma } from '../config/db.js';
import { Prisma } from '../src/db.js';
import { ValidationError, issueMessages } from '../utils/validation.js';
import type { FindManyOptions, QueryFields } from '../utils/apiFilters.js';
import type {
  Review as ReviewRow,
  Tour,
  TourLocation,
  User,
} from '../generated/prisma/client.js';
import {
  DIFFICULTIES,
  tourSchema,
  tourUpdateSchema,
  type TourInput,
} from '../schemas/tour.js';
import * as UserModel from './userModel.js';
import * as Review from './reviewModel.js';

export { DIFFICULTIES };

const VISIBLE = { secretTour: false };

// includeHidden: also secret tours. Only the admin panel passes it.
export interface Scope {
  includeHidden?: boolean;
}
const visible = (scope?: Scope) => (scope?.includeHidden ? {} : VISIBLE);

const GUIDES_INCLUDE = {
  orderBy: { sortOrder: 'asc' },
  include: {
    user: {
      select: { id: true, name: true, photo: true, role: true, active: true },
    },
  },
} as const satisfies Prisma.Tour$guidesArgs;
const LOCATIONS_INCLUDE = {
  orderBy: { sortOrder: 'asc' },
} as const satisfies Prisma.Tour$locationsArgs;
const FULL_INCLUDE = {
  guides: GUIDES_INCLUDE,
  locations: LOCATIONS_INCLUDE,
} as const satisfies Prisma.TourInclude;

// Columns returned for a tour (createdAt stays hidden, as with select: false)
const SCALARS = [
  'id',
  'name',
  'slug',
  'duration',
  'maxGroupSize',
  'difficulty',
  'ratingsAverage',
  'ratingsQuantity',
  'price',
  'priceDiscount',
  'summary',
  'description',
  'imageCover',
  'images',
  'startDates',
  'secretTour',
] as const satisfies readonly (keyof Tour)[];
type Scalar = (typeof SCALARS)[number];
const START_COLUMNS = [
  'startLat',
  'startLng',
  'startAddress',
  'startDescription',
] as const satisfies readonly (keyof Tour)[];

type GuideUser = Pick<User, 'id' | 'name' | 'photo' | 'role' | 'active'>;
export type TourRow = Partial<Tour> & {
  locations?: TourLocation[];
  guides?: { user: GuideUser | null }[];
  reviews?: (ReviewRow & {
    user: Pick<User, 'id' | 'name' | 'photo' | 'active'> | null;
  })[];
};

export interface GeoPoint {
  type: 'Point';
  coordinates: [number, number];
  [key: string]: unknown;
}

export type TourOut = Partial<Pick<Tour, Scalar>> & {
  startLocation?: GeoPoint | Record<string, never>;
  locations?: GeoPoint[];
  guides?: ReturnType<typeof UserModel.serialize>[];
  durationWeeks?: number;
  reviews?: ReturnType<typeof Review.serialize>[];
};

const point = (
  lat: number,
  lng: number,
  extra: Record<string, unknown>,
): GeoPoint => {
  const out: GeoPoint = { type: 'Point', coordinates: [lng, lat] };
  Object.entries(extra).forEach(([k, v]) => {
    if (v !== null && v !== undefined) out[k] = v;
  });
  return out;
};

// keepInactiveGuides: the admin panel keeps deactivated guides in the list, so
// saving a tour form does not silently remove them from the tour.
export const serialize = (
  tour: TourRow,
  { keepInactiveGuides = false } = {},
): TourOut => {
  const out: Record<string, unknown> = {};
  SCALARS.forEach((key) => {
    if (tour[key] !== undefined && tour[key] !== null) out[key] = tour[key];
  });
  const result = out as TourOut;
  if (tour.startLat !== undefined) {
    result.startLocation =
      tour.startLat === null || tour.startLng == null
        ? {}
        : point(tour.startLat, tour.startLng, {
            address: tour.startAddress,
            description: tour.startDescription,
          });
  }
  if (tour.locations) {
    result.locations = tour.locations.map((l) =>
      point(l.lat, l.lng, {
        id: l.id,
        address: l.address,
        description: l.description,
        day: l.day,
      }),
    );
  }
  // Deactivated guides are left out (populate used to skip them)
  if (tour.guides) {
    result.guides = tour.guides
      .map((g) => g.user)
      .filter((u): u is GuideUser =>
        Boolean(u && (u.active || keepInactiveGuides)),
      )
      .map((u) => UserModel.serialize(u));
  }
  if (result.duration !== undefined) result.durationWeeks = result.duration / 7;
  return result;
};

//--------------------- VALIDATION ---------------------
interface StoredPrice {
  price?: number | null;
  priceDiscount?: number | null;
}

// Converts and checks a tour body (schemas/tour.ts; unknown fields are dropped).
// partial: an update, only the present fields are checked.
// stored: the current { price, priceDiscount } on update (for the discount check).
export const checkTour = (
  input: unknown,
  {
    partial = false,
    stored = {},
  }: { partial?: boolean; stored?: StoredPrice } = {},
) => {
  const result = (partial ? tourUpdateSchema : tourSchema).safeParse(
    input ?? {},
  );
  if (!result.success) throw new ValidationError(issueMessages(result.error));
  const parsed: TourInput = result.data;
  const has = (key: keyof TourInput) => Object.hasOwn(parsed, key);

  // The discount must stay below the price. Checked whenever either one is
  // sent; the one not sent comes from the stored tour (update).
  if (has('price') || has('priceDiscount')) {
    const price = has('price') ? parsed.price : stored.price;
    const discount = has('priceDiscount')
      ? parsed.priceDiscount
      : stored.priceDiscount;
    if (
      typeof price === 'number' &&
      typeof discount === 'number' &&
      discount >= price
    ) {
      throw new ValidationError([
        `Discount price (${discount}) should be below the regular price!`,
      ]);
    }
  }

  const { startLocation, locations, guides, ...rest } = parsed;
  const data: Prisma.TourUncheckedUpdateInput = { ...rest };
  if (startLocation) {
    data.startLat = startLocation.lat;
    data.startLng = startLocation.lng;
    data.startAddress = startLocation.address;
    data.startDescription = startLocation.description;
  }
  return { data, relations: { locations, guides } };
};

//--------------------- QUERIES ---------------------
// Fields usable in ?filter and ?sort (utils/apiFilters.ts)
export const queryFields: QueryFields = {
  id: { type: 'string' },
  name: { type: 'string' },
  slug: { type: 'string' },
  duration: { type: 'number' },
  maxGroupSize: { type: 'number' },
  difficulty: { type: 'enum', values: DIFFICULTIES },
  ratingsAverage: { type: 'number' },
  ratingsQuantity: { type: 'number' },
  price: { type: 'number' },
  priceDiscount: { type: 'number' },
  summary: { type: 'string' },
  description: { type: 'string' },
  imageCover: { type: 'string' },
};
// Also selectable with ?fields
export const selectableFields = [
  'images',
  'startDates',
  'startLocation',
  'locations',
  'guides',
];
export const defaultSort = 'price';

// Prisma select for ?fields (null = the full tour with guides and locations)
const queryFor = (
  fields?: string[] | null,
): Pick<Prisma.TourFindManyArgs, 'select' | 'include'> => {
  if (!fields) return { include: FULL_INCLUDE };
  const select: Prisma.TourSelect = { id: true };
  fields.forEach((f) => {
    if ((SCALARS as readonly string[]).includes(f)) select[f as Scalar] = true;
    else if (f === 'startLocation')
      START_COLUMNS.forEach((c) => {
        select[c] = true;
      });
    else if (f === 'locations') select.locations = LOCATIONS_INCLUDE;
    else if (f === 'guides') select.guides = GUIDES_INCLUDE;
  });
  return { select };
};

const REVIEWS_INCLUDE = {
  orderBy: { createdAt: 'desc' },
  include: {
    user: { select: { id: true, name: true, photo: true, active: true } },
  },
} as const satisfies Prisma.Tour$reviewsArgs;

export const findMany = async (
  { where, orderBy, fields, skip, take }: FindManyOptions,
  scope?: Scope,
) => {
  const tours = await getPrisma().tour.findMany({
    where: { AND: [(where ?? {}) as Prisma.TourWhereInput, visible(scope)] },
    orderBy: orderBy as Prisma.TourOrderByWithRelationInput[],
    skip,
    take,
    ...queryFor(fields),
  });
  return tours.map((t) =>
    serialize(t as TourRow, { keepInactiveGuides: scope?.includeHidden }),
  );
};

// withReviews: add the tour's reviews (was the virtual populate)
const findOneTour = async (
  where: Prisma.TourWhereInput,
  { withReviews = false, includeHidden = false } = {},
) => {
  const tour = await getPrisma().tour.findFirst({
    where: { ...where, ...visible({ includeHidden }) },
    include: withReviews
      ? { ...FULL_INCLUDE, reviews: REVIEWS_INCLUDE }
      : FULL_INCLUDE,
  });
  if (!tour) return null;
  const row = tour as TourRow;
  const out = serialize(row, { keepInactiveGuides: includeHidden });
  if (withReviews && row.reviews) {
    out.reviews = row.reviews.map((r) => Review.serialize(r));
  }
  return out;
};

export const findById = (
  id: string,
  options?: { withReviews?: boolean; includeHidden?: boolean },
) => findOneTour({ id }, options);
export const findBySlug = (slug: string, options?: { withReviews?: boolean }) =>
  findOneTour({ slug }, options);

export const findByIds = async (ids: string[]) =>
  (
    await getPrisma().tour.findMany({
      where: { id: { in: ids }, ...VISIBLE },
      include: FULL_INCLUDE,
    })
  ).map((t) => serialize(t));

export const create = async (input: unknown) => {
  const { data, relations } = checkTour(input);
  // tourSchema (not partial) has made name, duration, price... required
  const created = data as Prisma.TourUncheckedCreateInput;
  const tour = await getPrisma().tour.create({
    data: {
      ...created,
      slug: toSlug(created.name),
      locations: { create: relations.locations ?? [] },
      guides: { create: relations.guides ?? [] },
    },
    include: FULL_INCLUDE,
  });
  return serialize(tour);
};

// Returns null when the tour does not exist (or is secret)
export const update = (id: string, input: unknown, scope?: Scope) =>
  getPrisma().$transaction(async (tx) => {
    const stored = await tx.tour.findFirst({
      where: { id, ...visible(scope) },
      select: { price: true, priceDiscount: true },
    });
    if (!stored) return null;
    const { data, relations } = checkTour(input, { partial: true, stored });
    if (relations.locations) {
      data.locations = { deleteMany: {}, create: relations.locations };
    }
    if (relations.guides) {
      data.guides = { deleteMany: {}, create: relations.guides };
    }
    const tour = await tx.tour.update({
      where: { id },
      data,
      include: FULL_INCLUDE,
    });
    return serialize(tour, { keepInactiveGuides: scope?.includeHidden });
  });

export const remove = async (id: string, scope?: Scope) => {
  const { count } = await getPrisma().tour.deleteMany({
    where: { id, ...visible(scope) },
  });
  return count > 0;
};

// Average rating and count from the reviews (was Review.calcAvgRatings)
export const setRatings = (
  tourId: string,
  { quantity, average }: { quantity: number; average: number },
) =>
  getPrisma().tour.updateMany({
    where: { id: tourId },
    data: {
      ratingsQuantity: quantity,
      ratingsAverage: Math.round(average * 10) / 10, // one decimal
    },
  });

//--------------------- STATISTICS ---------------------
// Tours rated 4.5+, grouped by difficulty, cheapest group first.
// Same shape as the old aggregation: { _id: difficulty, avgRating, ... }
export const stats = async () => {
  const groups = await getPrisma().tour.groupBy({
    by: ['difficulty'],
    where: { ratingsAverage: { gte: 4.5 }, ...VISIBLE },
    _avg: { ratingsAverage: true, price: true },
    _min: { price: true },
    _max: { price: true },
    _sum: { ratingsQuantity: true },
    _count: { _all: true },
  });
  return groups
    .map((g) => ({
      _id: g.difficulty,
      avgRating: g._avg.ratingsAverage,
      avgPrice: g._avg.price,
      minPrice: g._min.price,
      maxPrice: g._max.price,
      numRatings: g._sum.ratingsQuantity,
      numTours: g._count._all,
    }))
    .sort((a, b) => (a.avgPrice ?? 0) - (b.avgPrice ?? 0));
};

// Start dates per month (UTC) of one year, busiest month first:
// [{ numTourStats, tours: [names], month }]
export const monthlyPlan = (year: number) =>
  getPrisma().$queryRaw<
    { numTourStats: number; tours: string[]; month: number }[]
  >`
    SELECT COUNT(*)::int AS "numTourStats",
           array_agg(t.name ORDER BY d) AS tours,
           EXTRACT(MONTH FROM d)::int AS month
    FROM tours t, unnest(t.start_dates) AS d
    WHERE t.secret_tour = false
      AND EXTRACT(YEAR FROM d) = ${year}::int
    GROUP BY EXTRACT(MONTH FROM d)
    ORDER BY "numTourStats" DESC, month ASC
    LIMIT 12`;

// Great-circle angle (radians) between the tour's start and (lat, lng): haversine.
// Replaces Mongo's 2dsphere index; fine for a handful of tours.
const angleFrom = (lat: number, lng: number) => Prisma.sql`
  2 * asin(least(1, sqrt(
    power(sin(radians(t.start_lat - ${lat}::float8) / 2), 2) +
    cos(radians(${lat}::float8)) * cos(radians(t.start_lat)) *
    power(sin(radians(t.start_lng - ${lng}::float8) / 2), 2)
  )))`;

// Tours whose start lies within `radius` radians of (lat, lng)
export const findWithin = async (lat: number, lng: number, radius: number) => {
  const rows = await getPrisma().$queryRaw<{ id: string }[]>`
    SELECT t.id FROM tours t
    WHERE t.secret_tour = false AND t.start_lat IS NOT NULL
      AND ${angleFrom(lat, lng)} <= ${radius}::float8`;
  if (!rows.length) return [];
  return findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    orderBy: [{ price: 'asc' }, { id: 'asc' }],
  });
};

// Distance of every tour's start from (lat, lng), nearest first.
// earthRadius in the wanted unit (km or mi).
export const distances = (lat: number, lng: number, earthRadius: number) =>
  getPrisma().$queryRaw<{ id: string; name: string; distance: number }[]>`
    SELECT t.id, t.name, ${angleFrom(lat, lng)} * ${earthRadius}::float8 AS distance
    FROM tours t
    WHERE t.secret_tour = false AND t.start_lat IS NOT NULL
    ORDER BY distance ASC`;
