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
export const assertImage = async (buffer: Buffer) => {
  let format: string | undefined;
  try {
    ({ format } = await sharp(buffer).metadata());
  } catch {
    format = undefined;
  }
  if (!format || !ALLOWED_FORMATS.includes(format)) {
    throw new AppError(
      'Not a valid image! Please upload a JPEG, PNG, WebP or GIF.',
      400,
    );
  }
};
