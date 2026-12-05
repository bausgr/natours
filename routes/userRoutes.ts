import express from 'express';

import * as userController from '../controllers/userController.js';
import * as authController from '../controllers/authController.js';
import * as adminController from '../controllers/adminController.js';

const router = express.Router();

router.post('/signup', authController.signup);
router.post('/login', authController.login);
router.post('/logout', authController.logout);

router.post('/forgotPassword', authController.forgotPassword);
router.patch('/resetPassword/:token', authController.resetPassword);

// Middlewre for all routes below this.
router.use(authController.protect);

router.patch('/updateMyPassword', authController.updatePassword);
router.get('/me', userController.getMe, userController.getUser);
router.patch(
  '/updateMe',
  userController.uploadUserPhoto,
  userController.resizeUserPhoto,
  userController.updateMe,
);
router.delete('/deleteMe', userController.deleteMe);

router.use(authController.restrictTo('admin'));

router
  .route('/')
  .get(userController.getAllUsers)
  .post(userController.createUser);

// The same account rules as the admin panel (no deleting, demoting or
// deactivating yourself, never the last active admin)
router
  .route('/:id')
  .get(userController.getUser)
  .patch(adminController.guardUserUpdate, userController.updateUser)
  .delete(adminController.guardUserDelete, userController.deleteUser);

export default router;
