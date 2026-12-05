// Admin panel: access rules and pure helpers. No database: the user lookup that
// `protect` / `isLoggedIn` do is mocked, everything else is the real app.
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as User from '../models/userModel.js';
import { adminChangeProblem } from '../controllers/adminController.js';
import { adminUserSchema, adminUserUpdateSchema } from '../schemas/user.js';
import { bookingSchema } from '../schemas/booking.js';
import { allowedOrigins } from '../config/env.js';
import { serialize as serializeTour } from '../models/tourModel.js';

vi.mock('../models/userModel.js', async (importOriginal) => {
  const actual = await importOriginal<typeof User>();
  return { ...actual, findForAuth: vi.fn() };
});

const SECRET = 'x'.repeat(40);
let server: Server;
let base = '';

beforeAll(async () => {
  process.env.JWT_SECRET = SECRET;
  const { default: app } = await import('../app.js');
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const signedIn = (role: 'user' | 'guide' | 'lead-guide' | 'admin') => {
  vi.mocked(User.findForAuth).mockResolvedValue({
    user: { id: 'u1', name: 'N', email: 'n@example.com', photo: 'p', role },
    passwordChangedAt: null,
  });
  const token = jwt.sign({ id: 'u1' }, SECRET, { algorithm: 'HS256' });
  return { Cookie: `jwt=${token}` };
};

const send = (
  method: string,
  path: string,
  headers: Record<string, string> = {},
) =>
  fetch(`${base}${path}`, {
    method,
    redirect: 'manual',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: method === 'GET' || method === 'DELETE' ? undefined : '{}',
  });

const entities = ['users', 'tours', 'reviews', 'bookings'];
const apiRoutes: [string, string][] = [
  ['GET', '/api/v1/admin/stats'],
  ...entities.flatMap((e): [string, string][] => [
    ['GET', `/api/v1/admin/${e}`],
    ['POST', `/api/v1/admin/${e}`],
    ['GET', `/api/v1/admin/${e}/abc`],
    ['PATCH', `/api/v1/admin/${e}/abc`],
    ['DELETE', `/api/v1/admin/${e}/abc`],
  ]),
];

describe('admin API access', () => {
  it.each(apiRoutes)('%s %s refuses anonymous visitors (401)', async (m, p) => {
    expect((await send(m, p)).status).toBe(401);
  });

  it.each(apiRoutes)(
    '%s %s refuses signed-in non-admins (403)',
    async (m, p) => {
      for (const role of ['user', 'guide', 'lead-guide'] as const) {
        expect((await send(m, p, signedIn(role))).status).toBe(403);
      }
    },
  );
});

describe('admin pages', () => {
  const pages = [
    '/admin',
    '/admin/users',
    '/admin/tours',
    '/admin/tours/new',
    '/admin/tours/abc/edit',
    '/admin/reviews',
    '/admin/bookings',
  ];

  it.each(pages)('%s sends anonymous visitors to the login page', async (p) => {
    const res = await send('GET', p);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/login');
  });

  it.each(pages)('%s is forbidden for non-admins', async (p) => {
    expect((await send('GET', p, signedIn('lead-guide'))).status).toBe(403);
  });

  it('renders the dashboard shell for an admin, uncached', async () => {
    const res = await send('GET', '/admin', signedIn('admin'));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const html = await res.text();
    expect(html).toContain('Natours');
    expect(html).toContain('/admin/js/dashboard.js');
  });

  it('refuses a malformed tour id on the edit page', async () => {
    const res = await send('GET', '/admin/tours/a%20b/edit', signedIn('admin'));
    expect(res.status).toBe(404);
  });
});

describe('adminChangeProblem', () => {
  const change = {
    actorId: 'a1',
    targetId: 'u2',
    targetRole: 'user',
    targetActive: true,
    deleting: false,
    activeAdminCount: 2,
  };

  it('allows an ordinary change', () => {
    expect(adminChangeProblem({ ...change, nextRole: 'guide' })).toBeNull();
  });

  it('allows a delete of another user', () => {
    expect(adminChangeProblem({ ...change, deleting: true })).toBeNull();
  });

  it('refuses deleting, demoting or deactivating yourself', () => {
    const self = { ...change, targetId: 'a1', targetRole: 'admin' };
    expect(adminChangeProblem({ ...self, deleting: true })).toMatch(
      /own account/,
    );
    expect(adminChangeProblem({ ...self, nextRole: 'user' })).toMatch(
      /own account/,
    );
    expect(adminChangeProblem({ ...self, nextActive: false })).toMatch(
      /own account/,
    );
  });

  it('lets you keep your own role and stay active', () => {
    const self = { ...change, targetId: 'a1', targetRole: 'admin' };
    expect(
      adminChangeProblem({ ...self, nextRole: 'admin', nextActive: true }),
    ).toBeNull();
  });

  it('refuses removing the last active admin', () => {
    const last = { ...change, targetRole: 'admin', activeAdminCount: 1 };
    expect(adminChangeProblem({ ...last, deleting: true })).toMatch(
      /last active/,
    );
    expect(adminChangeProblem({ ...last, nextRole: 'user' })).toMatch(
      /last active/,
    );
    expect(adminChangeProblem({ ...last, nextActive: false })).toMatch(
      /last active/,
    );
  });

  it('allows removing an admin when another remains', () => {
    const two = { ...change, targetRole: 'admin', activeAdminCount: 2 };
    expect(adminChangeProblem({ ...two, deleting: true })).toBeNull();
  });
});

describe('admin user schemas', () => {
  it('converts the role and the active flag, drops unknown fields', () => {
    const out = adminUserSchema.parse({
      name: 'Ann',
      email: ' ANN@Example.com ',
      role: 'lead-guide',
      active: 'false',
      passwordResetToken: 'x',
    });
    expect(out).toEqual({
      name: 'Ann',
      email: 'ann@example.com',
      role: 'lead_guide',
      active: false,
    });
  });

  it('refuses an unknown role', () => {
    expect(
      adminUserSchema.safeParse({ name: 'A', email: 'a@b.co', role: 'root' })
        .success,
    ).toBe(false);
  });

  it('accepts a partial update, and none at all', () => {
    expect(adminUserUpdateSchema.parse({})).toEqual({});
    expect(adminUserUpdateSchema.parse({ active: true })).toEqual({
      active: true,
    });
  });
});

describe('fixes after the first review', () => {
  it('guards the older admin user routes too (401/403 before any lookup)', async () => {
    expect((await send('DELETE', '/api/v1/users/abc')).status).toBe(401);
    expect(
      (await send('PATCH', '/api/v1/users/abc', signedIn('lead-guide'))).status,
    ).toBe(403);
  });

  it('trusts localhost:8000 outside production only', () => {
    const before = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      process.env.BASE_URL = 'https://natours.example.com';
      expect(allowedOrigins()).toEqual(['https://natours.example.com']);
      process.env.NODE_ENV = 'development';
      expect(allowedOrigins()).toContain('http://localhost:8000');
    } finally {
      if (before === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = before;
    }
  });

  it('refuses a negative booking price', () => {
    const result = bookingSchema.safeParse({ tour: 't', user: 'u', price: -1 });
    expect(result.success).toBe(false);
    expect(
      bookingSchema.safeParse({ tour: 't', user: 'u', price: 0 }).success,
    ).toBe(true);
  });

  it('leaves deactivated guides out of public tours, keeps them for the admin', () => {
    const guide = (id: string, active: boolean) => ({
      user: { id, name: id, photo: 'p', role: 'guide' as const, active },
    });
    const tour = { id: 't', guides: [guide('on', true), guide('off', false)] };
    expect(serializeTour(tour).guides?.map((g) => g.id)).toEqual(['on']);
    expect(
      serializeTour(tour, { keepInactiveGuides: true }).guides?.map(
        (g) => g.id,
      ),
    ).toEqual(['on', 'off']);
  });
});
