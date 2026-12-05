import type { RequestHandler } from 'express';
import sharp from 'sharp'; // Resizing images
import { z } from 'zod';
import * as Tour from '../models/tourModel.js';
import catchAsync from '../utils/catchAsync.js';
import * as factory from './handlerFactory.js';
import AppError from '../utils/appError.js';
import { assertImage, imageUpload, sharpInput } from '../utils/upload.js';
import { saveImage } from '../utils/imageStorage.js';

/*
- UPLOAD ONE IMAGE: upload.single('photo')
- UPLOAD MULTIPLE IMAGES WITH THE SAME NAME: upload.array('photos')
- UPLOAD MULTIPLE IMAGES IN MORE THAN ONE FIELDS:
*/
export const uploadTourImages = imageUpload(4).fields([
  { name: 'imageCover', maxCount: 1 },
  { name: 'images', maxCount: 3 },
]);

const resizeTo = async (buffer: Buffer, fileName: string) => {
  const jpeg = await sharp(buffer, sharpInput)
    .resize(2000, 1333)
    .toFormat('jpeg')
    .jpeg({ quality: 90 })
    .toBuffer();
  await saveImage('tours', fileName, jpeg);
};

export const resizeTourImages = catchAsync(async (req, res, next) => {
  // No multipart upload (e.g. a JSON update): multer leaves req.files unset
  const files = req.files as
    | { imageCover?: Express.Multer.File[]; images?: Express.Multer.File[] }
    | undefined;
  if (!files) return next();

  // The id goes into the file names: letters, digits and hyphens only (no path tricks)
  const { id } = req.params;
  if (!factory.isValidId(id)) {
    return next(new AppError('Invalid tour id', 400));
  }
  const cover = files.imageCover ?? [];
  const images = files.images ?? [];
  // Check every file before writing any
  await Promise.all([...cover, ...images].map((f) => assertImage(f.buffer)));

  const body = req.body as Record<string, unknown>;
  const writes: Promise<unknown>[] = [];
  if (cover[0]) {
    const name = `tour-${id}-${Date.now()}-cover.jpeg`;
    body.imageCover = name;
    writes.push(resizeTo(cover[0].buffer, name));
  }
  if (images.length) {
    const names = images.map(
      (_f, idx) => `tour-${id}-${Date.now()}-${idx + 1}.jpeg`,
    );
    body.images = names;
    images.forEach((f, idx) => writes.push(resizeTo(f.buffer, names[idx])));
  }
  // Await only here: all images are written in parallel
  await Promise.all(writes);

  next();
});

// Middleware function, so we need next() to be declared at the end of function.
export const aliasTopTours: RequestHandler = (req, _res, next) => {
  req.query.limit = '5';
  req.query.sort = '-ratingsAverage,price';
  req.query.fields = 'name,price,ratingsAverage,summary,difficulty';
  next();
};

export const getAllTours = factory.getAll(Tour);
// With the tour's reviews (was the virtual populate of 'reviews')
export const getTour = factory.getOne(Tour, { withReviews: true });
// The body is checked by schemas/tour.ts (only its fields reach the database)
export const createTour = factory.createOne(Tour);
export const updateTour = factory.updateOne(Tour);
export const deleteTour = factory.deleteOne(Tour);

// Statistics (were Mongo aggregation pipelines, now in models/tourModel.ts)
export const getTourStats = catchAsync(async (req, res) => {
  const stats = await Tour.stats();
  res.status(200).json({
    status: 'success',
    data: { stats },
  });
});

const yearSchema = z.coerce.number().int().min(1970).max(9999);

export const getMonthlyPlan = catchAsync(async (req, res, next) => {
  const year = yearSchema.safeParse(req.params.year);
  if (!year.success) {
    return next(new AppError('Please provide a valid year!', 400));
  }
  // Start dates per month (UTC) of that year, busiest month first, max 12
  const plan = await Tour.monthlyPlan(year.data);
  res.status(200).json({
    status: 'success',
    data: { plan },
  });
});

// Earth radius in each unit (same values as the old Mongo code)
const EARTH_RADIUS = { mi: 3963.2, km: 6378.1 };
const unitSchema = z.enum(['mi', 'km']);
// "lat,lng" → [lat, lng] within range
const latLngSchema = z
  .string()
  .transform((s) => s.split(',').map(Number))
  .pipe(z.tuple([z.number().min(-90).max(90), z.number().min(-180).max(180)]));
const distanceSchema = z.coerce.number().positive();

export const getToursWithin = catchAsync(async (req, res, next) => {
  const latLng = latLngSchema.safeParse(req.params.latlng);
  if (!latLng.success) {
    return next(new AppError('Please provide lat and lng!', 400));
  }
  const distance = distanceSchema.safeParse(req.params.distance);
  if (!distance.success) {
    return next(new AppError('Please provide a positive distance!', 400));
  }
  const unit = unitSchema.safeParse(req.params.unit);
  if (!unit.success) {
    return next(new AppError('Unit must be mi or km!', 400));
  }
  // Find tours within specified distance from specified starting point.
  // The radius is an angle in radians: distance / earth radius.
  const [lat, lng] = latLng.data;
  const radius = distance.data / EARTH_RADIUS[unit.data];

  const tours = await Tour.findWithin(lat, lng, radius);

  res.status(200).json({
    status: 'success',
    results: tours.length,
    data: { data: tours },
  });
});

export const getDistances = catchAsync(async (req, res, next) => {
  const latLng = latLngSchema.safeParse(req.params.latlng);
  if (!latLng.success) {
    return next(new AppError('Please provide lat and lng!', 400));
  }
  const unit = unitSchema.safeParse(req.params.unit);
  if (!unit.success) {
    return next(new AppError('Unit must be mi or km!', 400));
  }

  // [{ id, name, distance }], nearest first
  const [lat, lng] = latLng.data;
  const distances = await Tour.distances(lat, lng, EARTH_RADIUS[unit.data]);

  res.status(200).json({
    status: 'success',
    results: distances.length,
    data: { data: distances },
  });
});
