import path from 'node:path';
import cors from 'cors';
import express from 'express';
import morgan from 'morgan';

// Named imports: the default imports are "not callable" in Vercel's TS build
import {
  crossOriginOpenerPolicy,
  crossOriginResourcePolicy,
  originAgentCluster,
  referrerPolicy,
  strictTransportSecurity,
  xContentTypeOptions,
  xDnsPrefetchControl,
  xDownloadOptions,
  xFrameOptions,
  xPermittedCrossDomainPolicies,
  xPoweredBy,
  xXssProtection,
} from 'helmet';
import { rateLimit } from 'express-rate-limit';
import hpp from 'hpp';
import cookieParser from 'cookie-parser';
import compression from 'compression';

import AppError from './utils/appError.js';
import globalErrorHandler from './controllers/errorController.js';
import { allowedOrigins, checkEnv } from './config/env.js';
import { blobImageUrl } from './utils/imageStorage.js';

import tourRouter from './routes/tourRoutes.js';
import userRouter from './routes/userRoutes.js';
import reviewRouter from './routes/reviewRoutes.js';
import viewRouter from './routes/viewRoutes.js';
import adminRouter from './routes/adminRoutes.js';
import bookingRouter from './routes/bookingRoutes.js';
import * as bookingController from './controllers/bookingController.js';

// On Vercel this file is the entry (server.ts does not run), so check the
// environment here and fail with a clear message in the function logs.
if (process.env.VERCEL) {
  const problems = checkEnv();
  if (problems.length > 0) {
    throw new Error(`Invalid environment:\n- ${problems.join('\n- ')}`);
  }
}

const app = express();
// Number of proxies in front of the app (0 locally). `true` would trust any
// client-sent X-Forwarded-For header and let anyone bypass the rate limits.
app.set('trust proxy', Number(process.env.TRUST_PROXY) || 0);

// ES modules have no __dirname: import.meta.dirname is this file's folder
app.set('view engine', 'pug');
app.set('views', path.join(import.meta.dirname, 'views'));

// Use cors before all route definitions
// Access-Control-Allow-Origin
const ORIGINS = allowedOrigins(); // BASE_URL's origin + http://localhost:8000
const corsOptions: cors.CorsOptions = {
  origin: ORIGINS, // ← never use '*' in production with credentials
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true, // if you use cookies / auth headers
  maxAge: 86400, // cache preflight 24h
};
app.use(cors(corsOptions));
/* Alt: Backend resides on a different Domain than the Frontend (ex: api.natours.com, natours.com):
app.use(cors({ origin: 'https://www.natours.com' })); */
app.options('*', cors(corsOptions));

// Serving static files
// redirect: false, because public/admin (the admin panel's CSS and JS) is a
// folder: without it /admin would be redirected to /admin/ instead of reaching
// the admin page route.
app.use(
  express.static(path.join(import.meta.dirname, 'public'), { redirect: false }),
);

// Uploaded images live in Vercel Blob (utils/imageStorage.ts): when no static
// file matches, /img/<users|tours>/<file> (an uploaded name, see imageStorage)
// is sent to the Blob URL. Cached for a day only: the redirect is also cached
// when its target is missing, so a year would keep a broken image broken.
app.get('/img/:folder/:file', (req, res, next) => {
  const url = blobImageUrl(req.params.folder, req.params.file);
  if (!url) return next();
  res.set('Cache-Control', 'public, max-age=86400, s-maxage=86400');
  res.redirect(302, url);
});

////////////////////////////////////// 1) GLOBAL MIDDLEWARE  //////////////////////////////////////

// Security HTTP Headers
// Same set as helmet()'s defaults, with the CSP off (see CLAUDE.md)
app.use(
  crossOriginOpenerPolicy(),
  crossOriginResourcePolicy(),
  originAgentCluster(),
  referrerPolicy(),
  strictTransportSecurity(),
  xContentTypeOptions(),
  xDnsPrefetchControl(),
  xDownloadOptions(),
  xFrameOptions(),
  xPermittedCrossDomainPolicies(),
  xPoweredBy(),
  xXssProtection(),
);

// Development logging: // Console logger (ex: GET /api/tours/ 200 21.725 ms - 14828)
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Stripe webhook: needs the RAW body to check the signature, so it comes before
// express.json, and before the 100/h limiter (Stripe is not a browser; the
// signature is the protection). No cookies, so no CSRF risk.
app.post(
  '/api/v1/bookings/webhook',
  express.raw({ type: 'application/json', limit: '1mb' }),
  bookingController.webhookCheckout,
);

// Brute-force-attacks protection: Limit # of requests per logged in user in an hour!
const limiter = rateLimit({
  // allow up to 100 requests in an hour (60*60*1000 ms)
  limit: 100,
  windowMs: 60 * 60 * 1000,
  message: 'Too many requests from this IP, please try again in an hour!',
  // the admin panel has its own, higher limit (adminLimiter below)
  skip: (req) => req.originalUrl.startsWith('/api/v1/admin'),
});
app.use('/api', limiter);

// The admin panel makes many small requests (lists, dialogs, searches). Still
// per IP, counted before authentication, in memory (see CLAUDE.md).
const adminLimiter = rateLimit({
  limit: 600,
  windowMs: 60 * 60 * 1000,
  message: {
    status: 'fail',
    message: 'Too many requests from this IP, please try again later!',
  },
});
app.use('/api/v1/admin', adminLimiter);

// Stricter limit on the auth endpoints: 10 FAILED attempts per 15 minutes per IP
// (successful requests are not counted).
const authLimiter = rateLimit({
  limit: 10,
  windowMs: 15 * 60 * 1000,
  skipSuccessfulRequests: true,
  message: {
    status: 'fail',
    message: 'Too many attempts, please try again in 15 minutes!',
  },
});
app.use(
  [
    '/api/v1/users/login',
    '/api/v1/users/signup',
    '/api/v1/users/forgotPassword',
    '/api/v1/users/resetPassword',
    '/api/v1/users/updateMyPassword', // guessing passwordCurrent with a stolen session
    '/api/v1/users/updateMe', // same, for an e-mail change
  ],
  authLimiter,
);

// CSRF protection for cookie auth: refuse state-changing requests that a browser
// sends from another site. Requests without these headers (curl, Postman) carry
// no victim cookies from a browser, so they are let through.
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  const fetchSite = req.get('sec-fetch-site');
  const refused = origin
    ? !ORIGINS.includes(origin) // Origin sent: it must be one we allow
    : fetchSite === 'cross-site' || fetchSite === 'same-site';
  if (refused) {
    return next(new AppError('Cross-site request refused', 403));
  }
  next();
});

////////////////////////////////////// 2) MIDDLEWARE  //////////////////////////////////////

// Reads JSON bodies (POST, PATCH) into req.body, max 10 kb
app.use(express.json({ limit: '10kb' }));

// Pass data (without API) to req.body that come from a urlencoded form (relevant setting @Postman OR html form attribute)
app.use(express.urlencoded({ extended: true, limit: '10kb' }));

// Cookie Parser: parses the Cookie header from incoming requests and populates req.cookies with an object containing the cookies
app.use(cookieParser());

// (express-mongo-sanitize is gone with MongoDB: Prisma queries are
// parameterized, and the data modules only accept values their Zod schemas
// have checked.)

// (xss-clean is gone: it rewrote passwords and descriptions containing < or >.
// Output is escaped by Pug and by esc() in the admin scripts instead.)

// Prevent Parameter pollution, exclude whitelisted fields from prevention.
app.use(
  hpp({
    whitelist: [
      'duration',
      'difficulty',
      'price',
      'ratingsAverage',
      'ratingsQuantity',
      'maxGroupSize',
    ],
  }),
);

app.use(compression());

// Request time (available to every handler)
app.use((req, res, next) => {
  req.requestTime = new Date().toISOString();
  next();
});

////////////////////////////////////// 3) ROUTES  //////////////////////////////////////
app.use('/', viewRouter);
app.use('/api/v1/tours', tourRouter);
app.use('/api/v1/users', userRouter);
app.use('/api/v1/reviews', reviewRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/bookings', bookingRouter);

// Catch-all route
app.all('*', (req, res, next) => {
  next(new AppError(`Can't find ${req.originalUrl} on this server`, 404));
});

// Global error handling middleware
app.use(globalErrorHandler);

export default app;
