// Tour input (create / update). The keys are the allowlist: an admin or
// lead-guide may set only these. ratingsAverage / ratingsQuantity come from
// the reviews, slug from the name, createdAt is automatic.
import { z } from 'zod';
import {
  booleanField,
  dateField,
  fileName,
  list,
  numberField,
  required,
  text,
} from './fields.js';

export const DIFFICULTIES = ['easy', 'medium', 'difficult'] as const;
const MAX_INT = 2147483647; // Postgres integer
const MAX_PRICE = 1000000;

// { coordinates: [lng, lat], address?, description? } → { lat, lng, address, description }
export const pointSchema = (field: string) =>
  z
    .object(
      {
        coordinates: z.tuple(
          [numberField(`${field} longitude`), numberField(`${field} latitude`)],
          { error: `${field}.coordinates must be [lng, lat]` },
        ),
        address: text(`${field}.address`).nullish(),
        description: text(`${field}.description`).nullish(),
      },
      { error: `${field} must be an object with coordinates [lng, lat]` },
    )
    .refine(
      ({ coordinates: [lng, lat] }) =>
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        (Math.abs(lat) <= 90 && Math.abs(lng) <= 180),
      { error: `${field}.coordinates are out of range` },
    )
    .transform(({ coordinates: [lng, lat], address, description }) => ({
      lat,
      lng,
      address: address ?? null,
      description: description ?? null,
    }));

export interface LocationInput {
  lat: number;
  lng: number;
  address: string | null;
  description: string | null;
  day: number | null;
  sortOrder: number;
}

// Each location is checked on its own so the messages name it: locations[2]...
const locationsField = list('locations', z.unknown()).transform((items, ctx) =>
  items.map((loc, i): LocationInput => {
    const field = `locations[${i}]`;
    const addAll = (error: z.ZodError) =>
      error.issues.forEach((issue) =>
        ctx.addIssue({ code: 'custom', message: issue.message }),
      );
    const point = pointSchema(field).safeParse(loc);
    if (!point.success) addAll(point.error);
    let day: number | null = null;
    const rawDay =
      loc && typeof loc === 'object' && 'day' in loc ? loc.day : undefined;
    if (rawDay !== undefined && rawDay !== null) {
      const parsed = numberField(`${field}.day`, { int: true }).safeParse(
        rawDay,
      );
      if (parsed.success) day = parsed.data;
      else addAll(parsed.error);
    }
    const p = point.success
      ? point.data
      : { lat: 0, lng: 0, address: null, description: null };
    return { ...p, day, sortOrder: i };
  }),
);

// Guide user ids, each once, in the given order
const guidesField = list('guides', text('guides')).transform((ids) =>
  [...new Set(ids)].map((userId, sortOrder) => ({ userId, sortOrder })),
);

export const tourSchema = z.object({
  name: required(
    'A tour must have a name',
    text('name')
      .trim()
      .max(40, {
        error: 'A tour name must have less or equal to 40 characters',
      })
      .min(10, {
        error: 'A tour name must have more or equal to 10 characters',
      }),
  ),
  duration: required(
    'A tour must have a duration',
    numberField('duration', { int: true, min: 1, max: MAX_INT }),
  ),
  maxGroupSize: required(
    'A tour must have a group size',
    numberField('maxGroupSize', { int: true, min: 1, max: MAX_INT }),
  ),
  difficulty: required(
    'A tour must have a difficulty',
    z.enum(DIFFICULTIES, { error: 'Difficulty is easy,medium or difficult' }),
  ),
  price: required(
    'A tour must have a price',
    // 0.50 is Stripe's minimum charge in usd
    numberField('price', { min: 0.5, max: MAX_PRICE }),
  ),
  // null or '' removes the discount
  priceDiscount: z
    .preprocess(
      (v) => (v === '' ? null : v),
      numberField('priceDiscount', { min: 0, max: MAX_PRICE }).nullable(),
    )
    .optional(),
  summary: required('A tour must have a summary', text('summary').trim()),
  description: text('description').trim().nullable().optional(),
  imageCover: required(
    'A tour must have a cover image',
    fileName('imageCover'),
  ),
  images: list('images', fileName('images')).optional(),
  startDates: list('startDates', dateField('startDates')).optional(),
  secretTour: booleanField('secretTour').optional(),
  startLocation: pointSchema('startLocation').optional(),
  locations: locationsField.optional(),
  guides: guidesField.optional(),
});

// Update: only the fields that are sent are checked
export const tourUpdateSchema = tourSchema.partial();

export type TourInput = z.output<typeof tourUpdateSchema>;
