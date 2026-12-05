import type { Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import * as User from '../models/userModel.js';
import type { PublicUser } from '../models/userModel.js';
import type { ApiRole } from '../schemas/user.js';
import { emailSchema, loginSchema } from '../schemas/user.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/appError.js';
import MyEmail from '../utils/email.js';

// JWTs are only ever signed and verified with HS256
const JWT_ALGORITHM = 'HS256';

// What our tokens carry (checked after the signature)
const tokenPayload = z.object({ id: z.string(), iat: z.number() });

// A valid bcrypt hash (cost 12) of a random string nobody knows: used so a login
// with an unknown email costs the same time as one with a wrong password
const DUMMY_HASH =
  '$2b$12$LRRTHYzeWPxgbyBEnIHqQOuDhCQIX2o213xGkyCPKZHpePl3bhb.W';

const jwtSecret = () => process.env.JWT_SECRET ?? '';

// The logged-in user. Only for routes behind protect: without it, this is a bug.
export const currentUser = (req: Request): PublicUser => {
  if (!req.user)
    throw new Error('currentUser() used on a route without protect');
  return req.user;
};

// Auth cookie: httpOnly, SameSite=Lax (not sent on cross-site POSTs), and Secure
// in production or whenever the request came over HTTPS. req.secure is reliable
// because 'trust proxy' is set to the real number of proxies (TRUST_PROXY).
const cookieBase = (req: Request) => ({
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production' || req.secure,
});

const signToken = (id: string) =>
  jwt.sign({ id }, jwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'],
    algorithm: JWT_ALGORITHM,
  });

// Verifies signature, algorithm and expiry, then the payload's shape
const verifyToken = (token: string) =>
  new Promise<z.infer<typeof tokenPayload>>((resolve, reject) => {
    jwt.verify(
      token,
      jwtSecret(),
      { algorithms: [JWT_ALGORITHM] },
      (err, decoded) => {
        if (err) return reject(err);
        const payload = tokenPayload.safeParse(decoded);
        if (!payload.success) {
          return reject(
            new AppError('Invalid token. Please login again!', 401),
          );
        }
        resolve(payload.data);
      },
    );
  });

export const createSendToken = (
  user: PublicUser,
  statusCode: number,
  req: Request,
  res: Response,
) => {
  const token = signToken(user.id);

  res.cookie('jwt', token, {
    ...cookieBase(req),
    // JWT_COOKIE_EXPIRES_IN days in milliseconds
    expires: new Date(
      Date.now() +
        Number(process.env.JWT_COOKIE_EXPIRES_IN) * 24 * 60 * 60 * 1000,
    ),
  });

  // user is the public user (models/userModel.ts): no password in the output
  res.status(statusCode).json({
    status: 'success',
    token,
    data: { user },
  });
};

const body = (req: Request): Record<string, unknown> =>
  req.body && typeof req.body === 'object'
    ? (req.body as Record<string, unknown>)
    : {};

export const signup = catchAsync(async (req, res) => {
  const { name, email, password, passwordConfirm } = body(req);
  // role is never taken from the request: new users always get the default 'user' role
  const newUser = await User.create({ name, email, password, passwordConfirm });
  createSendToken(newUser, 201, req, res);

  // Welcome email after the response: the account exists either way, so a mail
  // failure must not turn a successful signup into a 500. Links come from BASE_URL,
  // never from the request's Host header.
  const url = `${process.env.BASE_URL}/me`;
  new MyEmail(newUser, url)
    .sendWelcome()
    .catch((err: Error) => console.error('Welcome email failed:', err.message));
});

export const login = catchAsync(async (req, res, next) => {
  const { email, password } = body(req);
  // 1) Check if email and password exist
  if (!email || !password) {
    return next(new AppError('Please fill email and password fields!', 400));
  }
  const credentials = loginSchema.safeParse({ email, password });

  // 2) Check if user exists and password is correct. An unknown email is
  // compared against a dummy hash, so the response time does not reveal
  // which emails are registered.
  const found = credentials.success
    ? await User.findByEmailWithPassword(credentials.data.email)
    : null;
  const passwordOk = credentials.success
    ? await User.verifyPassword(
        credentials.data.password,
        found?.password ?? DUMMY_HASH,
      )
    : false;
  if (!credentials.success || !found || !passwordOk) {
    return next(new AppError('Incorrect email or password!', 401));
  }

  // 3) If all is ok, send token to the client
  createSendToken(found.user, 200, req, res);
});

export const logout: RequestHandler = (req, res) => {
  res.cookie('jwt', 'loggedout', {
    ...cookieBase(req),
    expires: new Date(Date.now() + 10 * 1000),
  });
  res.status(200).json({ status: 'success' });
};

const tokenFrom = (req: Request): string | undefined => {
  // A header authorization parameter (Bearer <tokenstring>) or the cookie
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer')) return header.split(' ')[1];
  const cookie: unknown = req.cookies?.jwt;
  return typeof cookie === 'string' && cookie ? cookie : undefined;
};

export const protect = catchAsync(async (req, res, next) => {
  // 1) Get token, check if it exists
  const token = tokenFrom(req);
  if (!token) {
    return next(new AppError('You are not logged in!!!', 401));
  }

  // 2) Validate-verify token
  const decoded = await verifyToken(token);

  // 3) Check if user still exists
  const found = await User.findForAuth(decoded.id);
  if (!found) {
    return next(
      new AppError(
        'The user that belongs to this token has been deleted!!!',
        401,
      ),
    );
  }
  // 4) Check if user changed password after the token was issued. If true, deny access.
  if (User.changedPasswordAfter(found.passwordChangedAt, decoded.iat)) {
    return next(
      new AppError(
        'User has recently changed password! Please login again!!!',
        401,
      ),
    );
  }
  // Grant access to protected Route!
  req.user = found.user;
  res.locals.user = found.user;
  next();
});

// AUTHORIZATION
export const restrictTo =
  (...roles: ApiRole[]): RequestHandler =>
  (req, res, next) => {
    if (!roles.includes(currentUser(req).role)) {
      return next(new AppError('You do not have permission to this page', 403));
    }
    next();
  };

export const forgotPassword = catchAsync(async (req, res, next) => {
  const email = emailSchema.safeParse(body(req).email);
  if (!email.success) {
    return next(new AppError('Please provide your e-mail address', 400));
  }
  // Same answer whether or not the email is registered (no account enumeration)
  const sendGenericAnswer = () =>
    res.status(200).json({
      status: 'success',
      message:
        'If that e-mail address is registered, a reset link has been sent to it.',
    });

  // 1) Get User based on posted email
  const found = await User.findByEmailWithPassword(email.data);
  if (!found) return sendGenericAnswer();
  const { user } = found;

  // 2) Generate the random reset token (its SHA-256 is stored, 10 min)
  const resetToken = await User.createPasswordResetToken(user.id);

  // 3) Send the ORIGINAL token to user's email. The link opens the reset page,
  // built from BASE_URL (never from the request's Host header). The answer does
  // not wait for the mail, so its timing is the same for every address.
  sendGenericAnswer();
  try {
    const resetURL = `${process.env.BASE_URL}/reset-password/${resetToken}`;
    await new MyEmail(user, resetURL).sendPasswordReset();
  } catch (err) {
    console.error(
      'Password reset email failed:',
      err instanceof Error ? err.message : err,
    );
    await User.clearPasswordResetToken(user.id).catch(() => undefined);
  }
});

export const resetPassword = catchAsync(async (req, res, next) => {
  const { password, passwordConfirm } = body(req);
  if (!password || !passwordConfirm) {
    return next(
      new AppError('Please provide a new password and confirm it', 400),
    );
  }
  // 1) Get User based on the Token (stored as SHA-256, not expired)
  const user = await User.findByResetToken(req.params.token ?? '');

  // 2) If token has not expired and there is a user, set the new password
  if (!user) {
    return next(new AppError('Token is invalid or has expired!!!', 400));
  }
  // Checks and hashes it, sets passwordChangedAt and clears the reset token (@userModel.ts)
  const updated = await User.setPassword(user.id, password, passwordConfirm);

  // 3) Log the user in, send JWT
  createSendToken(updated, 200, req, res);
});

export const updatePassword = catchAsync(async (req, res, next) => {
  const { id } = currentUser(req);
  const { passwordCurrent, password, passwordConfirm } = body(req);
  // 1) Get user from collection
  const storedPassword = await User.findPasswordHash(id);
  // 2) Check if posted current password is correct
  if (
    !storedPassword ||
    typeof passwordCurrent !== 'string' ||
    !(await User.verifyPassword(passwordCurrent, storedPassword))
  ) {
    return next(new AppError('Your current password is wrong!!!!', 401));
  }
  // 3) If ok, update password (checked, hashed, passwordChangedAt set @userModel.ts)
  const user = await User.setPassword(id, password, passwordConfirm);

  // 4) Log user in, send JWT
  createSendToken(user, 200, req, res);
});

// Only for rendered pages, no errors!
export const isLoggedIn = catchAsync(async (req, res, next) => {
  const cookie: unknown = req.cookies?.jwt;
  if (typeof cookie === 'string' && cookie) {
    try {
      // 1) Verify token
      const decoded = await verifyToken(cookie);

      // 2) Check if user still exists
      const found = await User.findForAuth(decoded.id);
      if (!found) return next();

      // 3) Check if user changed password after the token was issued
      if (User.changedPasswordAfter(found.passwordChangedAt, decoded.iat)) {
        return next();
      }
      // There is a logged in user
      res.locals.user = found.user; // pass user variable to pug templates (through res.locals)
      return next();
    } catch {
      return next();
    }
  }
  next();
});

// For rendered pages that need a login: isLoggedIn first, then anonymous
// visitors (or an expired session) are redirected to /login. The API keeps
// protect's 401.
export const protectPage: RequestHandler[] = [
  isLoggedIn,
  (req, res, next) => {
    const user = res.locals.user as PublicUser | undefined;
    if (!user) return res.redirect('/login');
    req.user = user;
    res.setHeader('Cache-Control', 'no-store');
    next();
  },
];
