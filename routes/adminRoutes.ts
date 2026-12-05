import express from 'express';
import * as adminController from '../controllers/adminController.js';
import * as authController from '../controllers/authController.js';
import { uploadUserPhoto } from '../controllers/userController.js';
import {
  resizeTourImages,
  uploadTourImages,
} from '../controllers/tourController.js';

const router = express.Router();

// Everything below needs a signed-in administrator, checked on the server for
// every route (the pages only hide things; this protects the data).
router.use(authController.protect, authController.restrictTo('admin'));

router.get('/stats', adminController.getStats);

router
  .route('/users')
  .get(adminController.listUsers)
  .post(adminController.createUser);
router
  .route('/users/:id')
  .get(adminController.getUser)
  // multer parses the body, the guard checks the user and the change, and only
  // then is the photo written to disk
  .patch(
    uploadUserPhoto,
    adminController.guardUserUpdate,
    adminController.resizeUserPhoto,
    adminController.updateUser,
  )
  .delete(adminController.guardUserDelete, adminController.deleteUser);

router
  .route('/tours')
  .get(adminController.listTours)
  .post(adminController.createTour);
router
  .route('/tours/:id')
  .get(adminController.getTour)
  .patch(uploadTourImages, resizeTourImages, adminController.updateTour)
  .delete(adminController.deleteTour);

router
  .route('/reviews')
  .get(adminController.listReviews)
  .post(adminController.createReview);
router
  .route('/reviews/:id')
  .get(adminController.getReview)
  .patch(adminController.updateReview)
  .delete(adminController.deleteReview);

router
  .route('/bookings')
  .get(adminController.listBookings)
  .post(adminController.createBooking);
router
  .route('/bookings/:id')
  .get(adminController.getBooking)
  .patch(adminController.updateBooking)
  .delete(adminController.deleteBooking);

export default router;
