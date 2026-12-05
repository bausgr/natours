// CSRF check, login redirect for pages, and the error handler's mappings.
// No database: the user lookup that `protect` / `isLoggedIn` do is mocked.
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as User from '../models/userModel.js';
import errorHandler from '../controllers/errorController.js';
import AppError from '../utils/appError.js';

vi.mock('../models/userModel.js', async (importOriginal) => {
  const actual = await importOriginal<typeof User>();
  return { ...actual, findForAuth: vi.fn(), findPasswordHash: vi.fn() };
});

const SECRET = 'x'.repeat(40);
const signedIn = (role: 'user' | 'admin') => {
  vi.mocked(User.findForAuth).mockResolvedValue({
    user: { id: 'u1', name: 'N', email: 'n@example.com', photo: 'p.jpg', role },
    passwordChangedAt: null,
  });
  const token = jwt.sign({ id: 'u1' }, SECRET, { algorithm: 'HS256' });
  return { Cookie: `jwt=${token}` };
};

let server: Server;
let base = '';

beforeAll(async () => {
  process.env.JWT_SECRET = SECRET;
  process.env.BASE_URL = 'http://localhost:3000';
  const { default: app } = await import('../app.js');
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const post = (path: string, headers: Record<string, string>) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: '{}',
  });

describe('CSRF check', () => {
  it('refuses a foreign Origin (403)', async () => {
    expect(
      (await post('/api/v1/users/logout', { Origin: 'https://evil.example' }))
        .status,
    ).toBe(403);
  });

  it.each(['cross-site', 'same-site'])(
    'refuses Sec-Fetch-Site %s without an Origin (403)',
    async (site) => {
      expect(
        (await post('/api/v1/users/logout', { 'Sec-Fetch-Site': site })).status,
      ).toBe(403);
    },
  );

  it('lets an allowed Origin through', async () => {
    expect(
      (await post('/api/v1/users/logout', { Origin: 'http://localhost:3000' }))
        .status,
    ).toBe(200);
  });

  it('lets a same-origin fetch without Origin through', async () => {
    expect(
      (await post('/api/v1/users/logout', { 'Sec-Fetch-Site': 'same-origin' }))
        .status,
    ).toBe(200);
  });
});

describe('checkout session route', () => {
  it('is POST only (GET no longer creates a Stripe session)', async () => {
    const res = await fetch(`${base}/api/v1/bookings/checkout-session/abc`, {
      redirect: 'manual',
    });
    expect(res.status).toBe(404);
  });

  it('refuses a foreign Origin (403)', async () => {
    expect(
      (
        await post('/api/v1/bookings/checkout-session/abc', {
          Origin: 'https://evil.example',
        })
      ).status,
    ).toBe(403);
  });
});

describe('pages that need a login', () => {
  it.each(['/me', '/my-tours', '/my-reviews', '/billing'])(
    '%s redirects an anonymous visitor to /login',
    async (path) => {
      const res = await fetch(`${base}${path}`, { redirect: 'manual' });
      expect(res.status).toBe(302);
      expect(res.headers.get('location')).toBe('/login');
    },
  );

  it('an invalid token also redirects', async () => {
    const res = await fetch(`${base}/me`, {
      redirect: 'manual',
      headers: { Cookie: 'jwt=garbage' },
    });
    expect(res.status).toBe(302);
  });
});

const send = (
  method: string,
  path: string,
  headers: Record<string, string>,
  body: unknown = {},
) =>
  fetch(`${base}${path}`, {
    method,
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: method === 'DELETE' ? undefined : JSON.stringify(body),
  });

describe('deleteMe', () => {
  it('refuses an administrator (409), so the last admin cannot lock out the panel', async () => {
    const res = await send(
      'DELETE',
      '/api/v1/users/deleteMe',
      signedIn('admin'),
    );
    expect(res.status).toBe(409);
  });
});

describe('updateMe: e-mail change', () => {
  it('needs the current password (401)', async () => {
    vi.mocked(User.findPasswordHash).mockResolvedValue('$2b$12$notarealhash');
    const res = await send(
      'PATCH',
      '/api/v1/users/updateMe',
      signedIn('user'),
      {
        email: 'new@example.com',
      },
    );
    expect(res.status).toBe(401);
  });

  it('refuses a wrong current password (401)', async () => {
    vi.mocked(User.findPasswordHash).mockResolvedValue(null);
    const res = await send(
      'PATCH',
      '/api/v1/users/updateMe',
      signedIn('user'),
      {
        email: 'new@example.com',
        passwordCurrent: 'whatever123',
      },
    );
    expect(res.status).toBe(401);
  });
});

describe('request body errors', () => {
  it('invalid JSON is a 400, not a 500', async () => {
    const res = await fetch(`${base}/api/v1/users/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not json',
    });
    expect(res.status).toBe(400);
  });

  it('a body over 10 kb is a 413, not a 500', async () => {
    const res = await fetch(`${base}/api/v1/users/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a'.repeat(11 * 1024) }),
    });
    expect(res.status).toBe(413);
  });
});

describe('error handler (production mode)', () => {
  const savedEnv = process.env.NODE_ENV;
  afterAll(() => {
    if (savedEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedEnv;
  });
  const run = (err: unknown, url = '/api/v1/x') => {
    const res = {
      statusCode: 0,
      body: undefined as unknown,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(b: unknown) {
        this.body = b;
        return this;
      },
    };
    process.env.NODE_ENV = 'production';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    errorHandler(
      err,
      { originalUrl: url } as Request,
      res as unknown as Response,
      vi.fn(),
    );
    log.mockRestore();
    return res;
  };
  const coded = (code: string, meta?: unknown) =>
    Object.assign(new Error('db'), { code, meta });

  it('P2002 names the field, never the value (400)', () => {
    const res = run(coded('P2002', { target: ['email'] }));
    expect(res.statusCode).toBe(400);
    expect(JSON.stringify(res.body)).toContain('This email is already in use');
  });
  it('P2025 → 404', () => expect(run(coded('P2025')).statusCode).toBe(404));
  it('P2003 → 400', () => expect(run(coded('P2003')).statusCode).toBe(400));
  it('JWT errors → 401', () => {
    const e = Object.assign(new Error('x'), { name: 'JsonWebTokenError' });
    expect(run(e).statusCode).toBe(401);
    const t = Object.assign(new Error('x'), { name: 'TokenExpiredError' });
    expect(run(t).statusCode).toBe(401);
  });
  it('MulterError → 400', () => {
    const e = Object.assign(new Error('File too large'), {
      name: 'MulterError',
    });
    expect(run(e).statusCode).toBe(400);
  });
  it('keeps the message of an operational AppError', () => {
    const res = run(new AppError('Nope', 409));
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ message: 'Nope' });
  });
  it('hides the details of an unknown error (500)', () => {
    const res = run(new Error('secret detail'));
    expect(res.statusCode).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain('secret detail');
  });
});
