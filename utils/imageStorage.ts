// Where resized images are kept. On Vercel the filesystem is read-only, so
// with Blob configured (BLOB_STORE_ID from the OIDC integration, or a
// BLOB_READ_WRITE_TOKEN) they go to Vercel Blob (path img/<folder>/<name>);
// without it (local development) they are written to public/img/<folder>.
// Pages keep using /img/<folder>/<name>: app.ts redirects those URLs to Blob
// when no static file exists (seed images stay static files).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { put } from '@vercel/blob';

const FOLDERS = ['users', 'tours'] as const;
export type ImageFolder = (typeof FOLDERS)[number];

// Letters, digits, dot, hyphen, underscore; no leading dot (no path tricks)
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

const isFolder = (folder: string): folder is ImageFolder =>
  (FOLDERS as readonly string[]).includes(folder);

export const blobEnabled = (): boolean =>
  Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);

export const saveImage = async (
  folder: ImageFolder,
  name: string,
  buffer: Buffer,
): Promise<void> => {
  if (!SAFE_NAME.test(name)) throw new Error('Unsafe image file name');

  if (blobEnabled()) {
    await put(`img/${folder}/${name}`, buffer, {
      access: 'public',
      contentType: 'image/jpeg',
      addRandomSuffix: false, // the name already has a timestamp
      allowOverwrite: true,
      cacheControlMaxAge: 365 * 24 * 60 * 60,
    });
    return;
  }

  const dir = path.join(import.meta.dirname, '..', 'public', 'img', folder);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, name), buffer);
};

// The names the upload controllers generate (user-<id>-<ts>.jpeg,
// tour-<id>-<ts>-cover.jpeg, tour-<id>-<ts>-<n>.jpeg). The course's seed images
// end in .jpg, so a missing seed image is a plain 404, not a Blob redirect.
const UPLOADED_NAME =
  /^(?:user|tour)-[A-Za-z0-9-]+-\d{10,}(?:-cover|-\d)?\.jpeg$/;

// The Blob URL of an image, or undefined when Blob is not configured or the
// folder/name is not one we write (the route then answers 404).
export const blobImageUrl = (
  folder: string,
  name: string,
): string | undefined => {
  const base = process.env.BLOB_PUBLIC_URL;
  if (
    !base ||
    !isFolder(folder) ||
    !SAFE_NAME.test(name) ||
    !UPLOADED_NAME.test(name)
  ) {
    return undefined;
  }
  return `${base}/img/${folder}/${name}`;
};
