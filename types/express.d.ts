import type { PublicUser } from '../models/userModel.js';

// Set by our middleware (authController.protect, reviewController.setTourIdFilter, app.ts)
declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
      idFilter?: Record<string, unknown>;
      requestTime?: string;
    }
  }
}

export {};
