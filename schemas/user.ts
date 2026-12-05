// User input. Signup takes only name + email (+ password, see passwordSchema);
// the role is never taken from a signup. The admin may change name, email,
// photo and role; a user (updateMe) only their own name, email and photo.
import { z } from 'zod';
import validator from 'validator';
import { booleanField, fileName, required } from './fields.js';

export const ROLES = ['user', 'guide', 'lead-guide', 'admin'] as const;
export type ApiRole = (typeof ROLES)[number];

// The database enum can't hold a hyphen in its JS name: lead-guide ↔ lead_guide
export const toDbRole = (role: ApiRole) =>
  role === 'lead-guide' ? ('lead_guide' as const) : role;
export type DbRole = ReturnType<typeof toDbRole>;
export const fromDbRole = (role: DbRole): ApiRole =>
  role === 'lead_guide' ? 'lead-guide' : role;

const NAME = 'A user must have a name';
const EMAIL = 'A user must have a e-mail';

export const userSchema = z.object({
  name: required(NAME, z.string({ error: NAME }).trim()),
  email: required(
    EMAIL,
    z
      .string({ error: EMAIL })
      .trim()
      .toLowerCase()
      .refine((email) => validator.isEmail(email), {
        error: 'Please provide a valid e-mail',
      }),
  ),
  photo: fileName('photo').optional(),
  role: z
    .enum(ROLES, { error: `Role must be one of: ${ROLES.join(', ')}` })
    .transform(toDbRole)
    .optional(),
});

// Signup: name and email only
export const signupSchema = userSchema.pick({ name: true, email: true });
// Admin update
export const userUpdateSchema = userSchema.partial();
// updateMe: the user's own name, email and photo (never the role)
export const selfUpdateSchema = userSchema
  .pick({ name: true, email: true, photo: true })
  .partial();

// Admin panel: name, email, photo, role and the active flag. The password is
// checked separately (passwordSchema) because it is only hashed when sent.
export const adminUserSchema = userSchema.extend({
  active: booleanField('active').optional(),
});
export const adminUserUpdateSchema = adminUserSchema.partial();

export const passwordSchema = z
  .object({
    password: required(
      'Please provide a valid password',
      z.string({ error: 'Please provide a valid password' }).min(8, {
        error: 'Password must have at least 8 characters',
      }),
    ),
    passwordConfirm: required('Please confirm your password', z.unknown()),
  })
  .refine((d) => d.passwordConfirm === d.password, {
    error: 'Passwords are not the same!',
  });

export const loginSchema = z.object({
  email: z.string(),
  password: z.string(),
});

export const emailSchema = z.string().trim().min(1);
