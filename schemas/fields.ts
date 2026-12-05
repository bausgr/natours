// Field schemas shared by the resource schemas. They keep the messages of the
// old hand-written checks ("price must be a number", "A tour must have a name").
import { z } from 'zod';
import { isBlank } from '../utils/validation.js';

// A value that must be present: missing (as decided by isMissing; default
// undefined, null or '') → message, otherwise it goes on to schema.
export const required = <T extends z.ZodType>(
  message: string,
  schema: T,
  isMissing: (v: unknown) => boolean = isBlank,
) =>
  z
    .unknown()
    .superRefine((value, ctx) => {
      if (isMissing(value)) ctx.addIssue({ code: 'custom', message });
    })
    .pipe(schema);

export const text = (field: string) =>
  z.string({ error: `${field} must be text` });

// A stored image file name (never a path): letters, digits, _ - . and an image extension
export const fileName = (field: string) =>
  z
    .string({ error: `${field} must be text` })
    .regex(/^[\w.-]+\.(jpe?g|png|webp)$/i, {
      error: `${field} must be an image file name`,
    });

// Non-blank strings are converted with Number(); booleans, blank strings,
// NaN and Infinity are refused.
const toNumber = (v: unknown) =>
  typeof v === 'string' && v.trim() !== '' ? Number(v) : v;

interface NumberOptions {
  int?: boolean;
  min?: number;
  max?: number;
  minMessage?: string;
  maxMessage?: string;
}

export const numberField = (field: string, opts: NumberOptions = {}) => {
  const between = `${field} must be between ${opts.min} and ${opts.max}`;
  let n = z.number({ error: `${field} must be a number` });
  if (opts.int) {
    n = n.int({ error: `${field} must be a whole number`, abort: true });
  }
  if (opts.min !== undefined) {
    n = n.min(opts.min, { error: opts.minMessage ?? between, abort: true });
  }
  if (opts.max !== undefined) {
    n = n.max(opts.max, { error: opts.maxMessage ?? between });
  }
  return z.preprocess(toNumber, n);
};

// A date string (or Date) that parses to a valid date
export const dateField = (field: string) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? new Date(v) : v),
    z.date({ error: `${field} must be a date` }),
  );

// true / false, also as the strings 'true' / 'false' (form posts)
export const booleanField = (field: string) =>
  z.preprocess(
    (v) => (v === 'true' ? true : v === 'false' ? false : v),
    z.boolean({ error: `${field} must be true or false` }),
  );

export const list = <T extends z.ZodType>(field: string, item: T) =>
  z.array(item, { error: `${field} must be a list` });

// Ids are uuids or (seeded) 24-hex Mongo ids
export const ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
export const idSchema = z.string().regex(ID_PATTERN);
