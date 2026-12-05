# Natours

Tour booking site, built while following Jonas Schmedtmann's Node.js course and later modernised: PostgreSQL (Prisma 7) instead of MongoDB, strict TypeScript instead of JavaScript, Zod for all input.

- Server-rendered pages (Pug) plus a JSON REST API under `/api/v1`
- Express 4, PostgreSQL, Prisma 7, TypeScript (ES modules, no build step), Zod, Vitest
- Browser code in `public/js` is plain JavaScript bundled by Parcel 1
- Payments with Stripe Checkout, emails with Nodemailer (Mailtrap in development, Brevo in production)

## Setup

Requires Node 22 (`.nvmrc`) and a local PostgreSQL server.

1. `npm install` (also runs `prisma generate`)
2. Create an empty database `natours`.
3. Copy `.env.example` to `.env` and fill it in (see Environment variables).
4. `npm run db:migrate` to create the tables.
5. `npm run db:seed` to load the sample users, tours and reviews from `dev-data/data/`.
6. `npm run build:js` to build the browser bundle.
7. `npm run dev`, then open `http://localhost:3000`.

`node --env-file=.env --import tsx dev-data/data/import-dev-data.ts --delete` empties the tables. Both modes refuse to run when `NODE_ENV=production`.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Server with automatic restart (nodemon) |
| `npm start` | Server without restart |
| `npm run watch:js` / `npm run build:js` | Parcel bundle of `public/js/index.js`. Rebuild after any change in `public/js/` |
| `npm run typecheck` | `tsc --noEmit` (strict, server and tests) |
| `npm run lint` / `npm run format` | ESLint 9 / Prettier 3 |
| `npm test` | Vitest unit tests (no database needed) |
| `npm run db:generate` | Generate the Prisma client into `generated/prisma` |
| `npm run db:migrate` | `prisma migrate dev` |
| `npm run db:seed` | Import the sample data |

## Environment variables

Names only; the values go in `.env`, which is never committed. `.env.example` is the template. The server checks them at startup (`config/env.ts`, a Zod schema) and exits listing what is missing or invalid.

`NODE_ENV`, `PORT`, `BASE_URL` (public URL, no trailing slash, https in production; email links use it), `TRUST_PROXY` (number of proxies in front, default 0), `DATABASE_URL`, `JWT_SECRET` (at least 32 characters), `JWT_EXPIRES_IN`, `JWT_COOKIE_EXPIRES_IN` (days), `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `EMAIL_FROM`, `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USERNAME`, `EMAIL_PASSWORD` (development SMTP), `BREVO_HOST`, `BREVO_PORT`, `BREVO_LOGIN`, `BREVO_PASSWORD` (production SMTP), and on Vercel `BLOB_READ_WRITE_TOKEN` (set by the Vercel Blob integration) with `BLOB_PUBLIC_URL` (the store's public URL, https, no trailing slash).

## Project structure

| Folder / file | Role |
| --- | --- |
| `server.ts` | Connects to the database, then starts the server |
| `app.ts` | Builds the Express app (middleware order matters, see Security) |
| `routes/` | Routers: `viewRoutes` (pages), tours, users, reviews, bookings, admin |
| `controllers/` | Request handlers; `handlerFactory.ts` holds the generic get/create/update/delete |
| `models/` | Data modules over Prisma (`import * as Tour`): queries, hashing, ratings, hidden-data rules |
| `schemas/` | Zod schemas: the allowlist and validation of every input |
| `utils/` | `AppError`, `catchAsync`, `apiFilters` (filter/sort/paginate), upload, email, slug |
| `config/` | `env.ts` (environment check), `db.ts` (Prisma client, created on first use) |
| `views/` | Pug templates (`admin/` for the admin panel, `email/` for emails) |
| `public/` | Static files; `js/` browser code (Parcel), `admin/js/` admin code (plain ES modules) |
| `prisma/` | `schema.prisma` and migrations |
| `tests/` | Vitest tests |
| `dev-data/` | Sample data and the import script |
| `docs/` | Design notes, review reports, admin mockups |

Relative imports end in `.js` (NodeNext); `tsx` finds the `.ts` file.

## Data model

Tables: `users`, `tours`, `tour_locations`, `tour_guides`, `reviews`, `bookings` (`prisma/schema.prisma`).

- A tour has many locations (ordered) and many guides (users, ordered, through `tour_guides`). Guides and locations are loaded with the tour.
- A review belongs to one tour and one user; a user can review a tour only once, and only after booking it.
- A booking belongs to one tour and one user, once per pair. Deleting a user or tour deletes their reviews and bookings.
- Ids are UUID strings. The role `lead_guide` is `lead-guide` in the API.
- A tour's average rating and rating count are recalculated after every review create, update and delete.

## Features

**API** (`/api/v1`)
- `tours`: list with filtering, sorting, field selection and paging (`?price[lte]=1000&sort=price&fields=name,price&page=2&limit=10`), single tour, top 5 cheap, stats, monthly plan, tours within a radius, distances.
- `users`, `reviews`: standard CRUD; reviews are also nested under `/tours/:tourId/reviews`.
- `bookings`: Stripe checkout session and webhook.
- `admin`: everything for the admin panel.
- Responses look like `{ status, results?, data: { data } }`. Errors are JSON for `/api*` and a rendered error page otherwise.

**Authentication and authorisation**
- Signup, login, logout. A JWT (HS256) is sent in an httpOnly `jwt` cookie (SameSite=Lax, Secure in production or over HTTPS) and in the JSON body; a `Bearer` header also works.
- `protect` checks the user still exists and has not changed the password since the token was issued. `restrictTo('admin', ...)` checks roles (`user`, `guide`, `lead-guide`, `admin`).
- Password reset by email (random token, SHA-256 stored, valid 10 minutes). Changing the password needs the current one; so does changing the email.
- Passwords are hashed with bcrypt (cost 12).

**Pages** (Pug)
- Overview, tour page with a Leaflet map, login, signup, reset password, account (`/me`), My bookings, My reviews, Billing.
- Account side menu in `views/_accountNav.pug`.

**Admin panel** (`/admin`, role `admin` only)
- Dashboard, Tours (own edit page), Users, Reviews, Bookings. Lists have search, filters and paging.
- Pages only render a shell; data comes from `/api/v1/admin/*`, which checks `protect` + `restrictTo('admin')` on the server. It also shows deactivated users, secret tours and their reviews.
- An admin cannot delete, demote or deactivate their own account, and the last active admin cannot be removed.
- Code: `routes/adminRoutes.ts`, `controllers/adminController.ts`, `views/admin/*.pug`, `public/admin/js/*.js`. Mockups: `docs/admin-mockups/`.

**Uploads**
- Profile photo and tour images: multer (memory, max 4 MB per file), the real format is checked with sharp (JPEG, PNG, WebP, GIF), then resized and saved as JPEG: in `public/img/` locally, in a Vercel Blob store when `BLOB_READ_WRITE_TOKEN` is set (Vercel's filesystem is read-only). Pages keep using `/img/...`: uploaded names are redirected to the Blob URL. The tour form shrinks images in the browser first (Vercel accepts 4.5 MB per request).

**Email**
- Welcome and password reset. HTML from Pug templates in `views/email/`, plain text via `html-to-text`.

## Bookings with Stripe

- On a tour page a logged-in user clicks **Book tour now!**. The browser sends `POST /api/v1/bookings/checkout-session/:tourId`; the server takes the price from the database, creates a Stripe Checkout session and returns Stripe's payment URL, and `public/js/stripe.js` redirects there. No Stripe.js script and no publishable key are needed.
- A tour can be booked once per user (409 "You have already booked this tour"; the tour page shows a disabled **Already booked** button).
- A booking is created only by Stripe's webhook, `POST /api/v1/bookings/webhook` (`bookingController.webhookCheckout`). It is registered in `app.ts` before `express.json` (it needs the raw body to check the signature with `STRIPE_WEBHOOK_SECRET`) and before the rate limiter. It is idempotent: the unique `stripe_session_id` and the unique (tour, user) pair stop duplicates. The webhook books nothing when the paid currency or amount differs from the session's; a double payment, or a tour or user deleted during payment, is only logged and needs a manual refund.
- After paying, Stripe sends the user to `/my-tours?payment=success`. The webhook can arrive a moment later, so reload if the tour is missing.
- Not built: refunds, cancelling a booking, choosing a tour start date, a booking confirmation email.

**Testing it locally (test keys only)**
1. `stripe login`, then in a second terminal `stripe listen --forward-to localhost:3000/api/v1/bookings/webhook`. It prints a `whsec_...` value.
2. In `.env`: `STRIPE_WEBHOOK_SECRET=whsec_...`, `STRIPE_SECRET_KEY=sk_test_...`, `BASE_URL=http://localhost:3000`. The server refuses to start if either Stripe variable is missing.
3. `npm run dev`, log in as a normal user, book a tour and pay with card `4242 4242 4242 4242` (any future expiry, any CVC).

## Reviews

- A user can review only a tour they have booked (403 otherwise; admins are exempt). Only the author or an admin can edit or delete a review.
- `/my-reviews` lists the user's reviews (edit, delete) and the booked tours still to review.

## Security notes

- `app.ts` middleware order: `trust proxy`, CORS (exact origins), static files, helmet, request logging in development, rate limit 100/hour on `/api`, stricter limiter on login, signup and password routes (10 failed attempts per 15 minutes), CSRF check on POST/PATCH/DELETE (foreign `Origin` or cross-site `Sec-Fetch-Site` gets 403), JSON/urlencoded bodies limited to 10 kb, cookie-parser, `hpp`, compression, routers, 404, error handler.
- All input goes through Zod; the schema keys are the allowlist, so unknown fields are dropped. Query filters only accept fields declared per model.
- Rate limits are in memory, so they reset on restart and do not work across several instances. There is no CSP yet.
- Open items: shorter-lived JWTs with refresh-token rotation, a full CSRF token, a CSP (the admin pages load Tailwind from the Play CDN), database integration tests, orphaned upload files, `priceDiscount` is not applied at checkout.
- Review reports: `docs/reviews/`.

## Deployment

In production set `NODE_ENV=production`, an https `BASE_URL`, `TRUST_PROXY` to the number of proxies, and the Brevo SMTP variables. Cookies become `Secure`, and error details are hidden.
