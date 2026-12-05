// Turns req.query into Prisma query options: filter (where), sort (orderBy),
// field selection and paging. Only the fields a model declares in its
// `queryFields` can be filtered or sorted, and only those plus its
// `selectableFields` can be selected. Hidden fields (password, reset token,
// active, createdAt of tours) are never declared, so a query string can't
// read or probe them (?fields=password, ?sort=passwordResetToken).
// Values are converted to the field's type with Zod; a bad value is a 400.
import { z } from 'zod';
import AppError from './appError.js';

export type QueryFieldType = 'string' | 'number' | 'date' | 'boolean' | 'enum';

export interface QueryField {
  type: QueryFieldType;
  // Prisma field name when it differs from the API name (tour → tourId)
  column?: string;
  // Allowed values for 'enum'
  values?: readonly string[];
  // Converts an API value for the DB (role lead-guide → lead_guide)
  toDb?: (value: string) => string;
}

export type QueryFields = Record<string, QueryField>;

export interface QueryModel {
  queryFields: QueryFields;
  selectableFields?: readonly string[];
  defaultSort?: string;
}

export type Where = Record<string, unknown>;
export type OrderBy = Record<string, 'asc' | 'desc'>[];

export interface FindManyOptions {
  where?: Where;
  orderBy?: OrderBy;
  fields?: string[] | null; // null = all fields
  skip?: number;
  take?: number;
}

const OPERATORS = ['gte', 'gt', 'lte', 'lt'];
const RESERVED = ['page', 'sort', 'limit', 'fields'];
const MAX_LIMIT = 100;
const MAX_PAGE = 10000; // a bigger page just returns nothing (no 500)

const nonBlank = z.string().trim().min(1);
const VALUE_SCHEMAS = {
  number: nonBlank.pipe(z.coerce.number()),
  date: nonBlank.pipe(z.coerce.date()),
  boolean: z.enum(['true', 'false']).transform((v) => v === 'true'),
  string: z.string(),
} as const;

// Converts one query-string value to the field's type, or throws a 400.
const convert = (key: string, spec: QueryField, raw: string): unknown => {
  const schema =
    spec.type === 'enum'
      ? z
          .string()
          .trim()
          .pipe(z.enum(spec.values as [string, ...string[]]))
          .transform((v) => (spec.toDb ? spec.toDb(v) : v))
      : VALUE_SCHEMAS[spec.type];
  const result = schema.safeParse(raw);
  if (!result.success) throw new AppError(`Invalid value for ${key}`, 400);
  return result.data;
};

// page / limit: a whole number, clamped into range; anything else → the default
const pageNumber = (fallback: number, max: number) =>
  z.coerce
    .number()
    .int()
    .catch(fallback)
    .transform((n) => (n === 0 ? fallback : Math.min(Math.max(n, 1), max)));

const toInt = (v: unknown) =>
  typeof v === 'string' ? Number.parseInt(v, 10) : undefined;

type QueryString = Record<string, unknown>;

export default class ApiFilters {
  queryFields: QueryFields;
  selectable: string[];
  defaultSort: string;
  queryString: QueryString;
  where: Where = {};
  orderBy: OrderBy = [];
  fields: string[] | null = null;
  skip = 0;
  take = MAX_LIMIT;

  constructor(model: QueryModel, queryString?: QueryString) {
    this.queryFields = model.queryFields;
    this.selectable = [
      ...Object.keys(model.queryFields),
      ...(model.selectableFields ?? []),
    ];
    this.defaultSort = model.defaultSort ?? 'id';
    this.queryString = queryString ?? {};
  }

  column(key: string): string {
    return (
      (Object.hasOwn(this.queryFields, key)
        ? this.queryFields[key]?.column
        : undefined) ?? key
    );
  }

  filter() {
    // 1A) Filtering: only declared fields; a plain value or a list of values
    //     (?difficulty=easy&difficulty=medium → { in: [...] })
    // 1B) Advanced Filtering: ?price[gte]=500 → { price: { gte: 500 } }
    const where: Where = {};
    Object.entries(this.queryString).forEach(([key, value]) => {
      // own keys only: ?constructor=x must not find an inherited function
      const spec = Object.hasOwn(this.queryFields, key)
        ? this.queryFields[key]
        : undefined;
      if (RESERVED.includes(key) || !spec) return;
      const column = this.column(key);
      if (typeof value === 'string') {
        where[column] = convert(key, spec, value);
      } else if (Array.isArray(value)) {
        const strings = value.filter((v): v is string => typeof v === 'string');
        if (strings.length) {
          where[column] = { in: strings.map((v) => convert(key, spec, v)) };
        }
      } else if (value && typeof value === 'object') {
        const ops: Record<string, unknown> = {};
        Object.entries(value as Record<string, unknown>).forEach(([op, v]) => {
          if (OPERATORS.includes(op) && typeof v === 'string') {
            ops[op] = convert(key, spec, v);
          }
        });
        if (Object.keys(ops).length) where[column] = ops;
      }
    });
    this.where = where;
    return this;
  }

  // Splits "a,-b" into checked tokens; unknown fields are dropped.
  tokens(param: unknown, allowed: string[]): string[] {
    if (typeof param !== 'string') return [];
    return param
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t && allowed.includes(t.replace(/^-/, '')));
  }

  sort() {
    // ex.: ?sort=price,-ratingsAverage → [{ price: 'asc' }, { ratingsAverage: 'desc' }]
    let tokens = this.tokens(
      this.queryString.sort,
      Object.keys(this.queryFields),
    );
    if (!tokens.length) tokens = [this.defaultSort];
    this.orderBy = tokens.map((t) => {
      const key = t.replace(/^-/, '');
      const column = this.queryFields[key] ? this.column(key) : key;
      return { [column]: t.startsWith('-') ? 'desc' : 'asc' } as const;
    });
    // Stable order for paging
    if (!this.orderBy.some((o) => o.id)) this.orderBy.push({ id: 'asc' });
    return this;
  }

  limitFields() {
    // ex.: ?fields=name,duration,price → only those (plus id).
    //      ?fields=-description → everything except those.
    const tokens = this.tokens(this.queryString.fields, this.selectable);
    if (!tokens.length) return this;
    const include = tokens.filter((t) => !t.startsWith('-'));
    if (include.length) {
      this.fields = include;
    } else {
      const exclude = tokens.map((t) => t.slice(1));
      this.fields = this.selectable.filter((f) => !exclude.includes(f));
    }
    return this;
  }

  paginate() {
    // ex.: ?page=2&limit=10 → results 11-20. page 1-10000, limit 1-100.
    const page = pageNumber(1, MAX_PAGE).parse(toInt(this.queryString.page));
    const limit = pageNumber(MAX_LIMIT, MAX_LIMIT).parse(
      toInt(this.queryString.limit),
    );
    this.skip = (page - 1) * limit;
    this.take = limit;
    return this;
  }

  // Options for Model.findMany()
  options(): Required<FindManyOptions> {
    return {
      where: this.where,
      orderBy: this.orderBy,
      fields: this.fields,
      skip: this.skip,
      take: this.take,
    };
  }
}
