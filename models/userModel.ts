// Users in PostgreSQL. Replaces the Mongoose user schema and its middleware:
// - inactive users (active = false) are never found (was the pre-find hook)
// - passwords are hashed with bcrypt here (was the pre-save hook), and a
//   password change sets passwordChangedAt (1 s back, so the new JWT stays valid)
// - output never contains the password, reset token or active flag
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { getPrisma } from '../config/db.js';
import { parseOrThrow } from '../utils/validation.js';
import type { FindManyOptions, QueryFields } from '../utils/apiFilters.js';
import type { Prisma, User } from '../generated/prisma/client.js';
import {
  ROLES,
  adminUserSchema,
  adminUserUpdateSchema,
  fromDbRole,
  passwordSchema,
  selfUpdateSchema,
  signupSchema,
  toDbRole,
  userSchema,
  userUpdateSchema,
  type ApiRole,
} from '../schemas/user.js';
import * as Review from './reviewModel.js';

export { ROLES };

const ACTIVE = { active: true };

// Public fields: what the API and the Pug templates see
const PUBLIC_SELECT = {
  id: true,
  name: true,
  email: true,
  photo: true,
  role: true,
} as const satisfies Prisma.UserSelect;

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  photo: string;
  role: ApiRole;
}

type UserRow = Partial<Pick<User, 'id' | 'name' | 'email' | 'photo' | 'role'>>;
type FullUserRow = Pick<User, 'id' | 'name' | 'email' | 'photo' | 'role'>;

export function serialize(user: FullUserRow): PublicUser;
export function serialize(user: UserRow): Partial<PublicUser>;
export function serialize(user: UserRow): Partial<PublicUser> {
  const out: Partial<PublicUser> = {};
  if (user.id !== undefined) out.id = user.id;
  if (user.name !== undefined) out.name = user.name;
  if (user.email !== undefined) out.email = user.email;
  if (user.photo !== undefined) out.photo = user.photo;
  if (user.role !== undefined) out.role = fromDbRole(user.role);
  return out;
}

//--------------------- VALIDATION ---------------------
// partial: only check the fields that are present (updates)
export const checkUser = (input: unknown, { partial = false } = {}) =>
  parseOrThrow(partial ? userUpdateSchema : userSchema, input ?? {});

export const checkPassword = (password: unknown, passwordConfirm: unknown) => {
  parseOrThrow(passwordSchema, { password, passwordConfirm });
};

const hashPassword = (password: string) => bcrypt.hash(password, 12);

//--------------------- QUERIES ---------------------
// Fields usable in ?filter, ?sort and ?fields (utils/apiFilters.ts)
export const queryFields: QueryFields = {
  id: { type: 'string' },
  name: { type: 'string' },
  email: { type: 'string' },
  photo: { type: 'string' },
  role: {
    type: 'enum',
    values: ROLES,
    toDb: (v) => toDbRole(v as ApiRole),
  },
};
export const defaultSort = 'name';

const selectFor = (fields?: string[] | null): Prisma.UserSelect => {
  if (!fields) return PUBLIC_SELECT;
  const select: Prisma.UserSelect = { id: true };
  fields.forEach((f) => {
    if (f in PUBLIC_SELECT) select[f as keyof typeof PUBLIC_SELECT] = true;
  });
  return select;
};

export const findMany = async ({
  where,
  orderBy,
  fields,
  skip,
  take,
}: FindManyOptions) => {
  const users = await getPrisma().user.findMany({
    where: { AND: [(where ?? {}) as Prisma.UserWhereInput, ACTIVE] },
    orderBy: orderBy as Prisma.UserOrderByWithRelationInput[],
    select: selectFor(fields),
    skip,
    take,
  });
  return users.map((u) => serialize(u as UserRow));
};

export const findById = async (id: string) => {
  const user = await getPrisma().user.findFirst({
    where: { id, ...ACTIVE },
    select: PUBLIC_SELECT,
  });
  return user && serialize(user);
};

// For protect/isLoggedIn: the public user plus passwordChangedAt
export const findForAuth = async (id: string) => {
  const user = await getPrisma().user.findFirst({
    where: { id, ...ACTIVE },
    select: { ...PUBLIC_SELECT, passwordChangedAt: true },
  });
  if (!user) return null;
  return { user: serialize(user), passwordChangedAt: user.passwordChangedAt };
};

// Login: the user together with the stored hash (never sent to the client)
export const findByEmailWithPassword = async (email: unknown) => {
  if (typeof email !== 'string') return null;
  const user = await getPrisma().user.findFirst({
    where: { email: email.trim().toLowerCase(), ...ACTIVE },
    select: { ...PUBLIC_SELECT, password: true },
  });
  if (!user) return null;
  return { user: serialize(user), password: user.password };
};

export const findPasswordHash = async (id: string) => {
  const user = await getPrisma().user.findFirst({
    where: { id, ...ACTIVE },
    select: { password: true },
  });
  return user ? user.password : null;
};

export const verifyPassword = (
  specifiedPassword: string,
  storedPassword: string,
) => bcrypt.compare(specifiedPassword, storedPassword);

// true = the password was changed after the token was issued (deny access)
export const changedPasswordAfter = (
  passwordChangedAt: Date | null,
  JWTTimestamp: number,
) => {
  if (passwordChangedAt) {
    const changedTimestamp = Math.floor(passwordChangedAt.getTime() / 1000);
    return JWTTimestamp < changedTimestamp;
  }
  return false;
};

// Signup: role is never taken from the input (always the default 'user')
export const create = async (input: {
  name?: unknown;
  email?: unknown;
  password?: unknown;
  passwordConfirm?: unknown;
}) => {
  const data = parseOrThrow(signupSchema, {
    name: input.name,
    email: input.email,
  });
  const { password } = parseOrThrow(passwordSchema, {
    password: input.password,
    passwordConfirm: input.passwordConfirm,
  });
  const user = await getPrisma().user.create({
    data: { ...data, password: await hashPassword(password) },
    select: PUBLIC_SELECT,
  });
  return serialize(user);
};

// Admin update: name, email, role, photo. self: updateMe (name, email, photo).
// Never the password.
export const update = async (
  id: string,
  input: unknown,
  { self = false } = {},
) => {
  const data = parseOrThrow(
    self ? selfUpdateSchema : userUpdateSchema,
    input ?? {},
  );
  const { count } = await getPrisma().user.updateMany({
    where: { id, ...ACTIVE },
    data,
  });
  if (!count) return null;
  return findById(id);
};

// New password (updateMyPassword, resetPassword): hash, mark the change, and
// clear any reset token.
export const setPassword = async (
  id: string,
  password: unknown,
  passwordConfirm: unknown,
) => {
  const checked = parseOrThrow(passwordSchema, { password, passwordConfirm });
  const user = await getPrisma().user.update({
    where: { id },
    data: {
      password: await hashPassword(checked.password),
      passwordChangedAt: new Date(Date.now() - 1000),
      passwordResetToken: null,
      passwordResetExpires: null,
    },
    select: PUBLIC_SELECT,
  });
  return serialize(user);
};

// Older tokens stop working (same mechanism as a password change). Used when
// the e-mail address changes; the caller then issues a fresh token.
export const invalidateSessions = (id: string) =>
  getPrisma().user.update({
    where: { id },
    data: { passwordChangedAt: new Date(Date.now() - 1000) },
  });

export const hashToken = (token: string) =>
  crypto.createHash('sha256').update(token).digest('hex');

// Stores the SHA-256 of a new random token (10 min) and returns the token itself
export const createPasswordResetToken = async (id: string) => {
  const resetToken = crypto.randomBytes(32).toString('hex');
  await getPrisma().user.update({
    where: { id },
    data: {
      passwordResetToken: hashToken(resetToken),
      passwordResetExpires: new Date(Date.now() + 10 * 60 * 1000),
    },
  });
  return resetToken;
};

export const clearPasswordResetToken = (id: string) =>
  getPrisma().user.update({
    where: { id },
    data: { passwordResetToken: null, passwordResetExpires: null },
  });

export const findByResetToken = async (token: string) => {
  const user = await getPrisma().user.findFirst({
    where: {
      passwordResetToken: hashToken(token),
      passwordResetExpires: { gt: new Date() },
      ...ACTIVE,
    },
    select: PUBLIC_SELECT,
  });
  return user && serialize(user);
};

export const deactivate = (id: string) =>
  getPrisma().user.updateMany({ where: { id }, data: { active: false } });

// Admin delete; returns false when nothing matched. The user's reviews go
// with it (cascade), so the ratings of those tours are recalculated after.
// includeHidden: also deletes a deactivated user (admin panel only).
export const remove = async (id: string, { includeHidden = false } = {}) => {
  const reviewed = await getPrisma().review.findMany({
    where: { userId: id },
    select: { tourId: true },
  });
  const { count } = await getPrisma().user.deleteMany({
    where: { id, ...(includeHidden ? {} : ACTIVE) },
  });
  if (count && reviewed.length) {
    const tourIds = [...new Set(reviewed.map((r) => r.tourId))];
    await Promise.all(tourIds.map((tourId) => Review.calcAvgRatings(tourId)));
  }
  return count > 0;
};

//--------------------- ADMIN PANEL ---------------------
// The admin panel sees every user, deactivated ones too, with the `active`
// flag. Passwords and reset tokens are still never selected.
const ADMIN_SELECT = {
  ...PUBLIC_SELECT,
  active: true,
} as const satisfies Prisma.UserSelect;

export interface AdminUser extends PublicUser {
  active: boolean;
}

const serializeAdmin = (
  user: Pick<User, 'id' | 'name' | 'email' | 'photo' | 'role' | 'active'>,
): AdminUser => ({ ...serialize(user), active: user.active });

export const adminQueryFields: QueryFields = {
  ...queryFields,
  active: { type: 'boolean' },
};

export const adminFindMany = async ({
  where,
  orderBy,
  skip,
  take,
}: FindManyOptions) =>
  (
    await getPrisma().user.findMany({
      where: where ?? {},
      orderBy: orderBy as Prisma.UserOrderByWithRelationInput[],
      select: ADMIN_SELECT,
      skip,
      take,
    })
  ).map(serializeAdmin);

export const adminCount = (where?: Prisma.UserWhereInput) =>
  getPrisma().user.count({ where });

export const adminFindById = async (id: string) => {
  const user = await getPrisma().user.findUnique({
    where: { id },
    select: ADMIN_SELECT,
  });
  return user && serializeAdmin(user);
};

export const adminCountActiveAdmins = () =>
  getPrisma().user.count({ where: { role: 'admin', active: true } });

// Admin create: name, email, role, photo, active + a password (min 8)
export const adminCreate = async (input: unknown) => {
  const raw = (input ?? {}) as Record<string, unknown>;
  const data = parseOrThrow(adminUserSchema, raw);
  const { password } = parseOrThrow(passwordSchema, {
    password: raw.password,
    passwordConfirm: raw.passwordConfirm,
  });
  const user = await getPrisma().user.create({
    data: { ...data, password: await hashPassword(password) },
    select: ADMIN_SELECT,
  });
  return serializeAdmin(user);
};

// Admin update: any of name, email, role, photo, active; and a new password
// when one is sent (an empty password means "keep it").
export const adminUpdate = async (id: string, input: unknown) => {
  const raw = (input ?? {}) as Record<string, unknown>;
  const data: Prisma.UserUncheckedUpdateInput = parseOrThrow(
    adminUserUpdateSchema,
    raw,
  );
  if (raw.password !== undefined && raw.password !== '') {
    const { password } = parseOrThrow(passwordSchema, {
      password: raw.password,
      passwordConfirm: raw.passwordConfirm,
    });
    data.password = await hashPassword(password);
    data.passwordChangedAt = new Date(Date.now() - 1000);
    data.passwordResetToken = null;
    data.passwordResetExpires = null;
  }
  const { count } = await getPrisma().user.updateMany({ where: { id }, data });
  return count ? adminFindById(id) : null;
};

export const adminRemove = (id: string) => remove(id, { includeHidden: true });
