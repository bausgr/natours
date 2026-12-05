# Natours_db: TypeScript + Zod (server only)

## Context

Chris wants Natours_db aligned with the agency stack (global CLAUDE.md): strict TypeScript, Zod on all input, modern lint. Today the server is ~3,500 lines of CommonJS JS; TS exists only in `src/db.ts` and `prisma.config.ts`; validation is the hand-written `Checker` in `utils/validation.js`, used by the 4 data modules and `config/env.js`. Decisions made: **approach A** (strict TS + ESM, layer by layer), **server only** (`public/js` + Parcel 1 stay JS), **no git** (so a folder backup is the rollback point). Express 4, Pug, bcrypt, the API response shapes and all error messages stay the same.

## Approaches (decided)

- **A (picked):** strict TS + ESM (`"type": "module"`), Zod everywhere, ESLint 9 flat + typescript-eslint, converted bottom-up with `allowJs` on until the end. Ends exactly on the agency stack.
- B: same, but stay CommonJS. Less churn, but not the target stack; ESM would be a second pass.
- C: JSDoc + `checkJs`. Rejected: not really TypeScript.

## Design

**Runtime:** keep `node --import tsx` (no build step). `tsconfig.json`: `module`/`moduleResolution` `NodeNext`, `strict`, `noEmit`, `allowJs` during the transition (off at the end), include `app.ts server.ts config controllers models routes utils src dev-data/data tests prisma.config.ts`, exclude `public generated node_modules`. Relative imports use `.js` extensions (NodeNext rule). `__dirname` → `import.meta.dirname`.

**Prisma:** `schema.prisma` generator `moduleFormat = "esm"` → `prisma generate` (writes only to gitignored `generated/`; no schema change, no migration). `config/db.ts` imports `src/db.ts` lazily via `await import()` or statically (Vitest handles TS, so the lazy-load trick is no longer needed; keep `getPrisma()` lazy so tests still need no DB).

**Zod (v4; check Context7 before writing):**
- `utils/validation.ts`: keep `ValidationError` (same "Invalid input data: a. b" message, status 400) and add `parseOrThrow(schema, input)` that maps every Zod issue to the current message text. `Checker`/`isBlank` are removed once nothing uses them.
- Schemas per resource (`schemas/tour.ts`, `user.ts`, `review.ts`, `booking.ts`, `env.ts`, `query.ts`): create schemas, `.partial()` for update; unknown keys stripped, replacing `utils/filterObj.js` and the `TOUR_FIELDS` / allowed-field lists (the schema keys become the allowlist). Cross-field rules (`priceDiscount < price`, `passwordConfirm`) stay where they need the stored row (model update), via `superRefine` or explicit checks that throw `ValidationError`.
- Email: keep `validator.isEmail` inside a `refine` so accepted emails don't change.
- Ids: `factory.isValidId` → `z.string().regex(/^[A-Za-z0-9-]{1,64}$/)`.
- Query: `utils/apiFilters` keeps its allowlist/`column` mapping; value conversion per `queryFields` type uses Zod (`z.coerce` with the same rejects: blank, booleans, non-finite), same 400 messages; `page` 1–10000, `limit` 1–100.
- `config/env.ts`: one Zod schema for all env vars; `checkEnv()` output unchanged (lists missing/invalid, exits).
- Types: `z.infer` drives model input types; Express `req.user` typed via a declaration file (`types/express.d.ts`).

**Order (each layer leaves the app runnable and tests green):**
1. Backup + tooling: deps, tsconfig, ESLint 9 flat config, Prettier 3, `"type": "module"`, Prisma ESM client.
2. `utils/` (+ `validation.ts` with Zod, `filterObj` removed at the end), `config/`.
3. `schemas/` + `models/` (tour, user, review, booking).
4. `controllers/` (handlerFactory first), `routes/`.
5. `app.ts`, `server.ts`, seed script `dev-data/data/import-dev-data.ts` (+ `tour5.js`).
6. Tests → `.ts`; port `tests/validators.test.js` assertions unchanged (it is the contract for messages); add tests for `parseOrThrow`, env schema, query parsing.
7. `allowJs` off; `typecheck`, lint, tests, `build:js` clean. Update project CLAUDE.md (remove "plain JS, no Zod" overrides, new commands) and the readme note.

**Lint/format:** ESLint 9 flat config (`eslint.config.js`): `@eslint/js` recommended + `typescript-eslint` recommended-type-checked + `eslint-config-prettier`; browser globals for `public/js/**` (ignore `bundle.js`); `npm run lint` script added. Prettier 3 with the existing `.prettierrc` (single quotes); one reformat commit-equivalent step.

**Small stack fix:** `engines.node` `"22.x"` + `.nvmrc` `22.x` (global rule: no ranges).

**Left to the builder:** exact Zod issue → message mapping; where each cross-field check lives; typing of the `queryFields` declarations.

## Files, installs and commands (approval list)

- **Backup:** `robocopy "C:\Claude Code\Natours_db" "C:\Claude Code\Natours_db_js_backup" /E /XD node_modules .parcel-cache .cache generated /XF .env`: rollback point (no git); skips `.env`.
- **Install:** `zod`; dev: `@types/express@4 @types/cookie-parser @types/cors @types/morgan @types/multer @types/compression @types/hpp @types/jsonwebtoken @types/nodemailer @types/html-to-text @types/validator @types/bcrypt @types/pug @types/lodash.clonedeep eslint@9 @eslint/js typescript-eslint globals eslint-config-prettier prettier@3`; local `.d.ts` for `xss-clean` (no types).
- **Uninstall (dev):** `eslint-config-airbnb eslint-plugin-import eslint-plugin-jsx-a11y eslint-plugin-node eslint-plugin-prettier eslint-plugin-react` (ESLint 5 toolchain).
- **Commands:** `npm run db:generate` (Prisma client as ESM; no DB access), `npm audit` after installs, `npx prettier --write` on server files.
- **Edit/rename:** `package.json`, `tsconfig.json`, `prisma/schema.prisma` (generator only), `.eslintrc.json` → `eslint.config.js`, `.nvmrc` (new), every server `.js` → `.ts` (app, server, config/*, controllers/*, models/*, routes/*, utils/*, dev-data/data/*.js, tests/*), new `schemas/*.ts`, `types/*.d.ts`, `CLAUDE.md`, design doc `docs/superpowers/specs/2026-12-04-typescript-zod-design.md` (this plan, saved).
- **Not touched:** `public/js/*`, views, `prisma/migrations`, the database, `.env`.

## Verification

- Per global Verify: a subagent runs `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:js`; then `security-reviewer` and `qa-agent` in parallel (project path only), reports saved to temp `.md`, summarized with paths.
- Smoke run (reads Chris's local DB only, no writes): `npm run dev` on a free port; open `/` and a tour page in the browser; `GET /api/v1/tours?price[lt]=1000&fields=name,price`, `GET /api/v1/tours?limit=0` (400, same message), invalid id (400), unknown route (404).
- Writes (login, signup, review create) need a password or create rows: Chris checks those himself, or approves a test account.
