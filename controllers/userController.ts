import type { RequestHandler } from 'express';
import sharp from 'sharp'; // Resizing images
import * as User from '../models/userModel.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/appError.js';
import * as factory from './handlerFactory.js';
import { createSendToken, currentUser } from './authController.js';
import { assertImage, imageUpload, sharpInput } from '../utils/upload.js';
import { saveImage } from '../utils/imageStorage.js';

//******** Upload Files using multer package (one photo, max 4 MB)
export const uploadUserPhoto = imageUpload(1).single('photo');

export const resizeUserPhoto = catchAsync(async (req, res, next) => {
  if (!req.file) return next();
  await assertImage(req.file.buffer);
  req.file.filename = `user-${currentUser(req).id}-${Date.now()}.jpeg`;
  const jpeg = await sharp(req.file.buffer, sharpInput) // image from memory
    .resize(500, 500)
    .toFormat('jpeg')
    .jpeg({ quality: 90 })
    .toBuffer();
  await saveImage('users', req.file.filename, jpeg);

  next();
});
//********** End Upload Files using multer package

export const getMe: RequestHandler = (req, res, next) => {
  req.params.id = currentUser(req).id;
  next();
};

export const updateMe = catchAsync(async (req, res, next) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  // 1) Create error if user tries to update password
  if (body.password || body.passwordConfirm) {
    return next(new AppError('This route is not for password updates!', 400));
  }
  // 2) A new e-mail address needs the current password: with a stolen session
  //    it would otherwise be a way to take the account over (password reset).
  const me = currentUser(req);
  const emailChanging =
    typeof body.email === 'string' &&
    body.email.trim().toLowerCase() !== me.email.toLowerCase();
  if (emailChanging) {
    const stored = await User.findPasswordHash(me.id);
    if (
      !stored ||
      typeof body.passwordCurrent !== 'string' ||
      !(await User.verifyPassword(body.passwordCurrent, stored))
    ) {
      return next(
        new AppError(
          'Please enter your current password to change your e-mail address',
          401,
        ),
      );
    }
  }

  // 3) Only name and email from the body (selfUpdateSchema drops the rest,
  //    e.g. role), plus the uploaded photo
  const input = {
    name: body.name,
    email: body.email,
    ...(req.file && { photo: req.file.filename }),
  };

  // 4) Update User row (validated @userModel.ts)
  const updatedUser = await User.update(me.id, input, { self: true });
  if (!updatedUser) return next(new AppError('No user found', 404));

  // 5) New e-mail: older tokens stop working, this session gets a fresh one
  if (emailChanging) {
    await User.invalidateSessions(me.id);
    return createSendToken(updatedUser, 200, req, res);
  }

  res.status(200).json({
    status: 'success',
    data: { user: updatedUser },
  });
});

export const deleteMe = catchAsync(async (req, res, next) => {
  // An administrator is not deactivated this way: the last active admin
  // would lock everyone out of the panel (admins are managed in /admin).
  if (currentUser(req).role === 'admin') {
    return next(
      new AppError(
        'An administrator cannot deactivate their own account here.',
        409,
      ),
    );
  }
  await User.deactivate(currentUser(req).id);
  res.status(204).json({
    status: 'success',
    data: null,
  });
});

export const createUser: RequestHandler = (req, res) => {
  res.status(500).json({
    status: 'error',
    message: 'This route is not defined! Please use /signup instead!',
  });
};

export const getAllUsers = factory.getAll(User);
export const getUser = factory.getOne(User);

// Admin update: name, email, role and photo only (userUpdateSchema).
// Passwords are never changed here; users change their own via /updateMyPassword.
export const updateUser = factory.updateOne(User);
export const deleteUser = factory.deleteOne(User);
