## Security review of C:\Claude Code\Natours_db

I reviewed the code only. I edited no files, ran no commands and did not open `.env`.

### Files read in full
- Server and config: `app.ts`, `server.ts`, `config/env.ts`, `config/db.ts`, `src/db.ts`, `prisma.config.ts`, `prisma/schema.prisma`, `prisma/migrations/20261204073500_init/migration.sql`, `package.json`, `.gitignore`, `.env.example`, `CLAUDE.md`
- Controllers: `authController.ts`, `userController.ts`, `tourController.ts`, `reviewController.ts`, `handlerFactory.ts`, `viewsController.ts`, `bookingController.ts`, `errorController.ts`
- Routes: `userRoutes.ts`, `tourRoutes.ts`, `reviewRoutes.ts`, `viewRoutes.ts`, `bookingRoutes.ts`
- Models: `userModel.ts`, `tourModel.ts`, `reviewModel.ts`, `bookingModel.ts`
- Schemas: `user.ts`, `fields.ts`, `tour.ts`, `review.ts`, `booking.ts`
- Utils: `apiFilters.ts`, `upload.ts`, `email.ts`, `validation.ts`, `appError.ts`, `catchAsync.ts`, `slug.ts`
- Other: `types/express.d.ts`, `dev-data/data/import-dev-data.ts`
- Views: `base.pug`, `_header.pug`, `account.pug`, `login.pug`, `error.pug`, `overview.pug`, `tour.pug`, `resetPassword.pug`, `email/passwordReset.pug`
- Browser code: `public/js/index.js`, `login.js`, `alert.js`, `leaflet.js`, `updateSettings.js`, `stripe.js`

### Searched but not read in full
- `public/js/bundle.js`: searched for `innerHTML`/`insertAdjacentHTML`. It matches the current sources.
- `dev-data/data/users.json`: searched for admin accounts.
- `package-lock.json`: searched for the installed versions of key packages.
- The whole repo, outside `node_modules` and the caches: searched for secrets. Nothing found apart from placeholder examples.

### What is done well
- JWT verification pins HS256, and the secret must be at least 32 characters.
- `protect` loads the user from the database on every request and rejects tokens issued before a password change.
- Reset tokens are random, stored as SHA-256, expire after 10 minutes and are cleared once used. `forgotPassword` gives the same answer whether or not the email exists.
- Every input goes through a Zod allowlist, so no field can be mass-assigned (role is never taken from signup or `updateMe`).
- `?filter`, `?sort` and `?fields` only accept declared fields, so hidden columns cannot be read or probed.
- Raw SQL uses the parameterized `$queryRaw` tagged template only.
- Only the author or an admin can change or delete a review. Secret tours are hidden everywhere.
- Uploads require a login, are checked as real images with sharp, are limited to 4 MB and get server-built file names.
- Pug output is escaped (no `!=`), and the browser code builds alerts and map popups with `textContent`.
- CSRF: cookies are SameSite=Lax and state-changing requests get an Origin / Sec-Fetch-Site check.
- CORS allows only listed origins. `trust proxy` is a number of proxy hops. Logout is a POST.
- Email links are built from `BASE_URL`, never from the Host header.

## High
None found.

## Medium

**M1. 90-day tokens that cannot be revoked, and the token is also in the JSON body**
- Where: `authController.ts:36-40` (sign), `:80-84` (JSON body), `:131-137` (logout); `.env.example:14-16` (`JWT_EXPIRES_IN=90d`).
- Risk:
  - There is no short-lived access token or refresh rotation.
  - Logout only overwrites the browser cookie. A stolen token stays valid for up to 90 days unless the password is changed.
  - Because the token is also returned in the response body (`token`), any XSS can read it, even though the cookie is httpOnly. There is no CSP (see M2).
- Fix:
  - Use a 15-minute access token plus a rotating refresh token, stored hashed in the database with reuse detection.
  - Revoke tokens on logout and on password change (a `tokenVersion` column works).
  - Stop returning `token` in the JSON body for browser clients.
  - Add `iss`/`aud` claims and check them.

**M2. CSP is turned off, and static files get no security headers**
- Where: `app.ts:53` (`helmet({ contentSecurityPolicy: false })`); `app.ts:48` (`express.static` is registered before helmet).
- Risk:
  - Nothing limits the damage of an XSS or an injected script.
  - Files served from `public/` (bundle.js, images, `public/overview.html`, `public/tour.html`) get no helmet headers at all.
- Fix:
  - Turn on a CSP. Allow `'self'`, plus unpkg for Leaflet (keep the SRI hashes), the OpenStreetMap tile hosts for images, Google Fonts, and js.stripe.com once bookings are back.
  - Move `helmet()` above `express.static`.

**M2. `forgotPassword` (and `signup`) are not covered by the strict auth limiter**
- Where: `app.ts:71-88`.
- Risk:
  - The limiter has `skipSuccessfulRequests: true`. `forgotPassword` always answers 200, so its requests are never counted. Successful signups are not counted either.
  - The only limit left is the global 100 requests per hour per IP. One IP can send about 100 reset emails an hour to a victim, and that can burn the Brevo sending quota.
- Fix:
  - Give `forgotPassword` and `signup` their own limiter that counts every request (for example 5 per 15 minutes).
  - Add a per-email throttle for reset emails.

**M4. Changing the account email needs no password**
- Where: `userController.ts:32-49`; `schemas/user.ts:46-48`.
- Risk: someone with a stolen session (see M1) can set the email to their own address, then use the password reset to take over the account for good.
- Fix: require `passwordCurrent` when the email changes, and send a notice to the old address.

**M5. The seed data has an admin account with a publicly known password**
- Where: `dev-data/data/users.json` (`admin@natours.io`, role admin, the course's bcrypt hash; the password is published in the course); `import-dev-data.ts:70-75`.
- Risk: the import only refuses to run when `NODE_ENV=production`. If it is ever run against a shared or deployed database whose `NODE_ENV` is unset or `development`, anyone can log in as admin.
- Fix:
  - Refuse to run unless the `DATABASE_URL` host is localhost, or an explicit flag is passed.
  - Or replace the seeded hashes with random passwords printed once.

**M6. Probably vulnerable `multer` version (needs `npm audit` to confirm)**
- Where: `package-lock.json`, `multer` 2.0.1.
- Risk: there are public advisories for multer 2.0.1 (fixed in 2.0.2). Malformed multipart requests can cause a denial of service. `server.ts:4-7` exits the process on `uncaughtException`, which makes a crash worse. Uploads are only reachable after login.
- Fix: upgrade to the latest `multer` 2.x and run `npm audit`.

## Low

- **L1. Dev error mode sends stack traces.** `errorController.ts:16-26`: with `NODE_ENV=development` the API returns `stack` and the full `error` object. `.env.example:2` defaults to `development`. Make sure every deployment sets `NODE_ENV=production`.
- **L2. `http://localhost:8000` is always an allowed origin, in production too.** `config/env.ts:86-91`. Add it only when `NODE_ENV=development`.
- **L3. Email enumeration.**
  - `authController.ts:115-125`: login skips the bcrypt compare when the email is unknown, so response time reveals whether an account exists.
  - `errorController.ts:71-84`: signup answers "This email is already in use".
  - Fix: compare against a dummy hash when the user is not found. Accept the signup message or make it generic.
- **L4. A token issued just before a password change can stay valid.** `userModel.ts:156-165, 220`: `passwordChangedAt` is set to now − 1 s and compared at whole-second precision, so a token issued in that last second can survive the change. A version counter (see M1) removes this.
- **L5. Reset token could be used twice in a race.** `authController.ts:236-243`: `findByResetToken` and `setPassword` are separate steps, so two parallel requests can both use one token. Clear the token with a conditional `updateMany` (where token = hash and not expired) and check that it updated one row.
- **L6. Tour image upload writes files before checking the tour.** `tourController.ts:27-62`: files are written to disk before the tour's existence is checked and before the body is validated. A lead-guide can fill the disk with orphan files. Check that the tour exists first; validate the body before writing.
- **L7. Image paths are free text.** `schemas/user.ts:34` (admin `photo`) and `schemas/tour.ts:124-125` (`imageCover`, `images`) are not restricted to safe file names. They end up only in `img src` (escaped), so the impact is small. Restrict them to `^[\w.-]+\.(jpe?g|png|webp|gif)$`.
- **L8. No length limits on text fields.** `review`, `summary`, `description` and user `name` have no maximum. Only the 10 kb body limit applies. Add `.max()` limits.
- **L9. Tour guides can be any user id.** `schemas/tour.ts:83-85`: `guides` accepts any user id. The tour page then shows that user's name, photo and role, even if they are a plain `user`. Allow only ids of guides and lead-guides.
- **L10. Dependency hygiene.**
  - Unused runtime dependencies: `@xterm/xterm` and `lodash.clonedeep` (no imports found); `ndb` is a dev debugger listed under `dependencies`. Remove them or move `ndb` to devDependencies.
  - `xss-clean` is deprecated and unmaintained. It also rewrites input, including passwords. Pug already escapes output, so drop it.
  - `@babel/polyfill` and `parcel-bundler` 1 are deprecated; Parcel 1 brings many old transitive packages.
  - `axios` 1.10.0 has a later DoS fix (browser bundle only).
  - Run `npm audit`. The lockfile exists, but the project is not a git repository yet.
- **L11. Bookings and Stripe (not wired yet).** `bookingController.ts` computes the price on the server from the tour, which is correct. But:
  - It ignores `priceDiscount`.
  - It sends the whole Stripe session object to the client.
  - `schemas/booking.ts` defaults `paid` to true.
  - There is no webhook.
  - Before enabling: create bookings only from a signature-verified `checkout.session.completed` webhook (raw body, idempotent on the session id, check amount and currency). Return only `session.id`.
  - The publishable test key in `public/js/stripe.js:7` is not a secret.
- **L12. Errors are logged in full.** `errorController.ts:47, 63`: unknown errors are logged with `console.error` in full. Prisma errors can include query values. Log only the error name, code and message.

## Not applicable or not present
- Redis is not used. Rate limits are in memory, which the project's `CLAUDE.md` accepts.
- There is no Vercel config. Uploads are written to local disk (`public/img`), which will not persist if the app is ever deployed serverless.
- There is no cron and no SSRF surface (the server never fetches user-supplied URLs).

## Not checked
- `tests/*.ts` (`apiFilters`, `reviewController`, `validators`, `schemas`)
- `tsconfig.json`, `eslint.config.js`, `.prettierrc`, `.nvmrc`, `prisma/migrations/migration_lock.toml`
- `readme.md` and `docs/superpowers/specs/2026-12-04-typescript-zod-design.md` (searched for secrets only)
- `types/xss-clean.d.ts`
- `views/_footer.pug`, `views/email/_style.pug`, `views/email/baseEmail.pug`, `views/email/welcome.pug`
- `public/overview.html`, `public/tour.html`, `public/css/style.css`, `public/img/*`
- `dev-data/templates/*.pug`, `dev-data/data/tour5.js`, `tours.json`, `tours-simple.json`, `reviews.json` (`users.json` only searched)
- `public/js/bundle.js` and `bundle.js.map` (searched only)
- `.cache/`, `.parcel-cache/`, `node_modules/`, generated Prisma client (`generated/`)
- `.env` (never opened, by rule)

I also could not run `npm audit`, so the dependency findings (M6, L10) are based on the versions in `package-lock.json`.
