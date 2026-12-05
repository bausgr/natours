// Image storage: Blob when configured, local files otherwise; the /img
// redirect only for known folders and safe names. No network, no database.
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkEnv } from '../config/env.js';
import { assertImage } from '../utils/upload.js';

const put = vi.fn();
const mkdir = vi.fn();
const writeFile = vi.fn();
vi.mock('@vercel/blob', () => ({
  put: (...args: unknown[]): unknown => put(...args),
}));
// Nothing is written to the real public/img folder
vi.mock('node:fs/promises', () => ({
  mkdir: (...args: unknown[]): unknown => mkdir(...args),
  writeFile: (...args: unknown[]): unknown => writeFile(...args),
}));

const { blobImageUrl, saveImage } = await import('../utils/imageStorage.js');

beforeEach(() => {
  put.mockReset();
  mkdir.mockReset();
  writeFile.mockReset();
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_STORE_ID;
  delete process.env.BLOB_PUBLIC_URL;
});
afterEach(() => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_PUBLIC_URL;
});

describe('saveImage', () => {
  it('uploads to Blob under img/<folder>/<name> when the token is set', async () => {
    process.env.BLOB_READ_WRITE_TOKEN = 'test-token';
    await saveImage('users', 'user-1-2.jpeg', Buffer.from('x'));
    expect(put).toHaveBeenCalledTimes(1);
    const [pathname, , options] = put.mock.calls[0] as [
      string,
      Buffer,
      Record<string, unknown>,
    ];
    expect(pathname).toBe('img/users/user-1-2.jpeg');
    expect(options).toMatchObject({
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
    });
  });

  it('also uploads to Blob when only BLOB_STORE_ID is set (OIDC)', async () => {
    process.env.BLOB_STORE_ID = 'store_abc';
    await saveImage('tours', 'tour-1-1700000000000-1.jpeg', Buffer.from('x'));
    expect(put).toHaveBeenCalledTimes(1);
    expect(mkdir).not.toHaveBeenCalled();
  });

  it('refuses unsafe file names', async () => {
    process.env.BLOB_READ_WRITE_TOKEN = 'test-token';
    for (const bad of ['../x.jpeg', 'a/b.jpeg', '.hidden', '']) {
      await expect(saveImage('tours', bad, Buffer.from('x'))).rejects.toThrow(
        'Unsafe image file name',
      );
    }
    expect(put).not.toHaveBeenCalled();
  });

  it('writes a local file without the token', async () => {
    await saveImage('users', 'user-1-1700000000000.jpeg', Buffer.from('local'));
    expect(put).not.toHaveBeenCalled();
    expect(mkdir).toHaveBeenCalledWith(expect.stringContaining('public'), {
      recursive: true,
    });
    const [file, data] = writeFile.mock.calls[0] as [string, Buffer];
    expect(path.normalize(file)).toContain(
      path.join('public', 'img', 'users', 'user-1-1700000000000.jpeg'),
    );
    expect(data.toString()).toBe('local');
  });
});

describe('blobImageUrl', () => {
  it('is undefined without BLOB_PUBLIC_URL', () => {
    expect(blobImageUrl('users', 'a.jpeg')).toBeUndefined();
  });

  it('builds the Blob URL for the names the controllers generate', () => {
    process.env.BLOB_PUBLIC_URL = 'https://abc.public.blob.vercel-storage.com';
    const base = 'https://abc.public.blob.vercel-storage.com/img';
    expect(blobImageUrl('tours', 'tour-5c8a-1700000000000-cover.jpeg')).toBe(
      `${base}/tours/tour-5c8a-1700000000000-cover.jpeg`,
    );
    expect(blobImageUrl('tours', 'tour-5c8a-1700000000000-2.jpeg')).toBe(
      `${base}/tours/tour-5c8a-1700000000000-2.jpeg`,
    );
    expect(blobImageUrl('users', 'user-ab-12-1700000000000.jpeg')).toBe(
      `${base}/users/user-ab-12-1700000000000.jpeg`,
    );
  });

  it('leaves the course seed images (.jpg) to a plain 404', () => {
    process.env.BLOB_PUBLIC_URL = 'https://abc.public.blob.vercel-storage.com';
    expect(blobImageUrl('tours', 'tour-1-cover.jpg')).toBeUndefined();
    expect(blobImageUrl('users', 'user-3.jpg')).toBeUndefined();
    expect(blobImageUrl('users', 'default.jpg')).toBeUndefined();
  });

  it('refuses other folders and unsafe names', () => {
    process.env.BLOB_PUBLIC_URL = 'https://abc.public.blob.vercel-storage.com';
    expect(blobImageUrl('other', 'user-1-1700000000000.jpeg')).toBeUndefined();
    expect(blobImageUrl('users', '..')).toBeUndefined();
    expect(blobImageUrl('users', '.env')).toBeUndefined();
    expect(blobImageUrl('users', 'a b.jpeg')).toBeUndefined();
  });
});

describe('checkEnv: Blob', () => {
  const base = {
    NODE_ENV: 'development',
    BASE_URL: 'http://localhost:3000',
    DATABASE_URL: 'postgresql://u:p@localhost:5432/natours',
    JWT_SECRET: 'x'.repeat(32),
    JWT_EXPIRES_IN: '90d',
    JWT_COOKIE_EXPIRES_IN: '90',
    STRIPE_SECRET_KEY: 'sk_test_x',
    STRIPE_WEBHOOK_SECRET: 'whsec_x',
  };

  it('needs BLOB_PUBLIC_URL when the token is set', () => {
    const problems = checkEnv({ ...base, BLOB_READ_WRITE_TOKEN: 't' });
    expect(problems.join()).toContain('BLOB_PUBLIC_URL is missing');
  });

  it('needs BLOB_PUBLIC_URL when only BLOB_STORE_ID is set', () => {
    const problems = checkEnv({ ...base, BLOB_STORE_ID: 'store_abc' });
    expect(problems.join()).toContain('BLOB_PUBLIC_URL is missing');
  });

  it('rejects an http or trailing-slash BLOB_PUBLIC_URL', () => {
    expect(
      checkEnv({ ...base, BLOB_PUBLIC_URL: 'http://x.example.com' }).join(),
    ).toContain('BLOB_PUBLIC_URL must start with https://');
    expect(
      checkEnv({ ...base, BLOB_PUBLIC_URL: 'https://x.example.com/' }).join(),
    ).toContain('BLOB_PUBLIC_URL must start with https://');
  });

  it('accepts a valid pair', () => {
    expect(
      checkEnv({
        ...base,
        BLOB_READ_WRITE_TOKEN: 't',
        BLOB_PUBLIC_URL: 'https://x.public.blob.vercel-storage.com',
      }),
    ).toEqual([]);
  });
});

describe('assertImage: pixel limit', () => {
  // A flat colour compresses to a few KB but decodes to many megapixels
  const flat = (width: number, height: number) =>
    sharp({
      create: { width, height, channels: 3, background: '#336699' },
    })
      .png()
      .toBuffer();

  it('accepts a normal photo size', async () => {
    await expect(assertImage(await flat(4000, 3000))).resolves.toBeUndefined();
  });

  it('refuses an image of more than 25 megapixels', async () => {
    await expect(assertImage(await flat(6000, 5000))).rejects.toThrow(
      'too large',
    );
  });

  it('refuses a file that is not an image', async () => {
    await expect(assertImage(Buffer.from('not an image'))).rejects.toThrow(
      'Not a valid image',
    );
  });
});
