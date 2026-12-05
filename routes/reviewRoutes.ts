import express from 'express';
import * as reviewController from '../controllers/reviewController.js';
import * as authController from '../controllers/authController.js';

//👇THIS IS CRITICAL so that we can have access to: 'tourId' parameter (@tourRoutes.ts->'/:tourId/reviews' route)
const router = express.Router({ mergeParams: true });

// Middlewre for all routes below this.
router.use(authController.protect);

router
  .route('/')
  .get(reviewController.setTourIdFilter, reviewController.getAllReviews)
  .post(
    authController.restrictTo('user', 'admin'),
    reviewController.setTourUserIds,
    reviewController.checkTourBooked,
    reviewController.createReview,
  );

router
  .route('/:id')
  .get(reviewController.getReview)
  .patch(
    authController.restrictTo('user', 'admin'),
    reviewController.checkReviewOwner,
    reviewController.updateReview,
  )
  .delete(
    authController.restrictTo('user', 'admin'),
    reviewController.checkReviewOwner,
    reviewController.deleteReview,
  );

export default router;
