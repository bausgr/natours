import { describe, it, expect } from 'vitest';
import type { Request, Response } from 'express';
import * as reviewController from '../controllers/reviewController.js';

describe('setTourUserIds', () => {
  it('takes the tour from the URL over the body, the user from the login', () => {
    const req = {
      params: { tourId: 'url-tour' },
      body: { tour: 'body-tour', user: 'someone-else' },
      user: { id: 'me' },
    };
    reviewController.setTourUserIds(
      req as unknown as Request,
      {} as Response,
      () => {},
    );
    expect(req.body).toEqual({ tour: 'url-tour', user: 'me' });
  });

  it('uses the body tour on the plain /reviews route', () => {
    const req = { params: {}, body: { tour: 'body-tour' }, user: { id: 'me' } };
    reviewController.setTourUserIds(
      req as unknown as Request,
      {} as Response,
      () => {},
    );
    expect(req.body.tour).toBe('body-tour');
  });
});
