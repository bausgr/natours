// Loads the course's dev data (tours, users, reviews) into PostgreSQL, or
// empties those tables.
//   node --env-file=.env --import tsx dev-data/data/import-dev-data.ts --import
//   node --env-file=.env --import tsx dev-data/data/import-dev-data.ts --delete
// The Mongo _id values are kept as the row ids, so every link between tours,
// guides and reviews stays as in the JSON files. users.json already holds
// bcrypt hashes: they are stored as they are (never hashed a second time).
import fs from 'node:fs';
import path from 'node:path';
import { toSlug } from '../../utils/slug.js';
import { getPrisma } from '../../config/db.js';
import { calcAvgRatings } from '../../models/reviewModel.js';
import { toDbRole, type ApiRole } from '../../schemas/user.js';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';

// The shapes of the course's JSON files (trusted dev data)
interface GeoJson {
  _id?: string;
  coordinates: [number, number];
  address?: string;
  description?: string;
  day?: number;
}
interface JsonUser {
  _id: string;
  name: string;
  email: string;
  photo?: string;
  password: string;
  role?: ApiRole;
  active?: boolean;
}
interface JsonTour {
  _id: string;
  name: string;
  duration: number;
  maxGroupSize: number;
  difficulty: 'easy' | 'medium' | 'difficult';
  price: number;
  priceDiscount?: number;
  summary: string;
  description?: string;
  imageCover: string;
  images?: string[];
  startDates?: string[];
  secretTour?: boolean;
  startLocation?: GeoJson;
  locations?: GeoJson[];
  guides?: string[];
}
interface JsonReview {
  _id: string;
  review: string;
  rating: number;
  tour: string;
  user: string;
}

const readJson = <T>(name: string): T =>
  JSON.parse(
    fs.readFileSync(path.join(import.meta.dirname, name), 'utf-8'),
  ) as T;

// [lng, lat] (GeoJSON) → { lat, lng }
const latLng = (point: GeoJson) => ({
  lat: point.coordinates[1],
  lng: point.coordinates[0],
});

const refuseInProduction = () => {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to change data with NODE_ENV=production.');
    process.exit(1);
  }
};

// One after the other (a transaction runs on one connection)
const deleteAll = async (tx: Prisma.TransactionClient) => {
  await tx.review.deleteMany();
  await tx.booking.deleteMany();
  await tx.tourGuide.deleteMany();
  await tx.tourLocation.deleteMany();
  await tx.tour.deleteMany();
  await tx.user.deleteMany();
};

/* Import Data into DB */
const importData = async (prisma: PrismaClient) => {
  const tours = readJson<JsonTour[]>('tours.json');
  const users = readJson<JsonUser[]>('users.json');
  const reviews = readJson<JsonReview[]>('reviews.json');

  await prisma.$transaction(
    async (tx) => {
      await tx.user.createMany({
        data: users.map((u) => ({
          id: u._id,
          name: u.name,
          email: u.email.toLowerCase(),
          photo: u.photo || 'default.jpg',
          password: u.password,
          role: toDbRole(u.role ?? 'user'),
          active: u.active !== false,
        })),
      });

      for (const t of tours) {
        const start = t.startLocation ? latLng(t.startLocation) : undefined;
        await tx.tour.create({
          data: {
            id: t._id,
            name: t.name,
            slug: toSlug(t.name),
            duration: t.duration,
            maxGroupSize: t.maxGroupSize,
            difficulty: t.difficulty,
            price: t.price,
            priceDiscount: t.priceDiscount,
            summary: t.summary.trim(),
            description: t.description?.trim(),
            imageCover: t.imageCover,
            images: t.images ?? [],
            startDates: (t.startDates ?? []).map((d) => new Date(d)),
            secretTour: Boolean(t.secretTour),
            startLat: start?.lat,
            startLng: start?.lng,
            startAddress: t.startLocation?.address,
            startDescription: t.startLocation?.description,
            locations: {
              create: (t.locations ?? []).map((loc, i) => ({
                id: loc._id,
                ...latLng(loc),
                address: loc.address,
                description: loc.description,
                day: loc.day,
                sortOrder: i,
              })),
            },
            guides: {
              create: (t.guides ?? []).map((userId, i) => ({
                userId,
                sortOrder: i,
              })),
            },
          },
        });
      }

      await tx.review.createMany({
        data: reviews.map((r) => ({
          id: r._id,
          review: r.review,
          rating: r.rating,
          tourId: r.tour,
          userId: r.user,
        })),
      });
    },
    { timeout: 30000 },
  );

  // Reviews last: recalculate each tour's ratings from them
  for (const t of tours) {
    await calcAvgRatings(t._id);
  }
  console.log(
    `Data successfully loaded! ${users.length} users, ${tours.length} tours, ${reviews.length} reviews.`,
  );
};

const run = async () => {
  const action = process.argv[2];
  if (action !== '--import' && action !== '--delete') {
    console.error('Usage: import-dev-data.ts --import | --delete');
    process.exit(1);
  }
  refuseInProduction();
  const prisma = getPrisma();
  try {
    if (action === '--import') await importData(prisma);
    else {
      await prisma.$transaction((tx) => deleteAll(tx));
      console.log('Data successfully deleted!');
    }
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
};

await run();
