// Review input. tour and user are set on create only (from the URL and the
// logged-in user, see reviewController.setTourUserIds); an update can change
// only the text and the rating.
import { z } from 'zod';
import { numberField, required, text } from './fields.js';

const EMPTY = 'Review can not be empty!';
const reviewText = required(EMPTY, z.string({ error: EMPTY }));

// null = no rating
const rating = z.preprocess(
  (v) => (v === null ? undefined : v),
  numberField('rating', {
    min: 1,
    max: 5,
    minMessage: 'Rating must be at least 1',
    maxMessage: 'Rating must be at most 5',
  }).optional(),
);

export const reviewCreateSchema = z
  .object({
    review: reviewText,
    rating,
    tour: required('Review must belong to a tour', text('tour')),
    user: required('Review must belong to a user', text('user')),
  })
  .transform(({ tour, user, ...rest }) => ({
    ...rest,
    tourId: tour,
    userId: user,
  }));

export const reviewUpdateSchema = z.object({
  review: reviewText.optional(),
  rating,
});
