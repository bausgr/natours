// Image uploads: multer keeps files in memory, sharp checks the real format
// and resizes before anything is written.
import multer from 'multer';
import sharp from 'sharp';
import AppError from './appError.js';

// Only files the browser calls images (checked again with assertImage)
const imageFilter: multer.Options['fileFilter'] = (_req, file, cb) => {
  if (file.mimetype.startsWith('image')) {
    cb(null, true);
  } else {
    cb(new AppError('Not an image! Please upload only images!', 400));
  }
};

// files: how many files one request may carry (max 4 MB each)
export const imageUpload = (files: number) =>
  multer({
    storage: multer.memoryStorage(),
    fileFilter: imageFilter,
    limits: { fileSize: 4 * 1024 * 1024, files },
  });

// The browser's mimetype can be faked: check the real image format with sharp
const ALLOWED_FORMATS = ['jpeg', 'png', 'webp', 'gif'];

// A small, highly compressible file can decode to hundreds of megapixels and
// exhaust the function's memory: 25 MP covers any phone photo (sharp's own
// default is about 268 MP). Pass this to every sharp() that decodes an upload.
export const MAX_INPUT_PIXELS = 25_000_000;
export const sharpInput = { limitInputPixels: MAX_INPUT_PIXELS };
export const assertImage = async (buffer: Buffer) => {
  let format: string | undefined;
  let pixels = 0;
  try {
    const meta = await sharp(buffer, sharpInput).metadata();
    format = meta.format;
    pixels = (meta.width ?? 0) * (meta.height ?? 0);
  } catch (err) {
    format = undefined;
    // sharp itself refuses an image above limitInputPixels
    if (err instanceof Error && /pixel limit/i.test(err.message))
      pixels = Infinity;
  }
  if (pixels > MAX_INPUT_PIXELS) {
    throw new AppError(
      `The image is too large (more than ${MAX_INPUT_PIXELS / 1_000_000} megapixels).`,
      400,
    );
  }
  if (!format || !ALLOWED_FORMATS.includes(format)) {
    throw new AppError(
      'Not a valid image! Please upload a JPEG, PNG, WebP or GIF.',
      400,
    );
  }
};
