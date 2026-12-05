import type { NextFunction, Request } from 'express';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../utils/appError.js';
import ApiFilters, {
  type FindManyOptions,
  type QueryModel,
} from '../utils/apiFilters.js';
import { idSchema } from '../schemas/fields.js';

// A Model is one of the data modules in models/ (findMany, findById, create,
// update, remove, queryFields). They replace the Mongoose models. Each model
// checks its input with its Zod schema (schemas/), which also drops every
// field that may not be set.
export interface DataModel extends QueryModel {
  findMany(options: FindManyOptions): Promise<unknown[]>;
  findById(id: string, options?: { withReviews?: boolean }): Promise<unknown>;
  create(input: unknown): Promise<unknown>;
  update(id: string, input: unknown): Promise<unknown>;
  remove(id: string): Promise<boolean>;
}

export const isValidId = (id: unknown): id is string =>
  idSchema.safeParse(id).success;

const checkId = (req: Request, next: NextFunction) => {
  if (isValidId(req.params.id)) return req.params.id;
  next(new AppError('Invalid id', 400));
  return null;
};

export const deleteOne = (Model: Pick<DataModel, 'remove'>) =>
  catchAsync(async (req, res, next) => {
    const id = checkId(req, next);
    if (!id) return;
    const deleted = await Model.remove(id);
    if (!deleted) {
      return next(new AppError('No document found', 404));
    }
    res.status(204).json({
      status: 'success',
      data: null,
    });
  });

export const updateOne = (Model: Pick<DataModel, 'update'>) =>
  catchAsync(async (req, res, next) => {
    const id = checkId(req, next);
    if (!id) return;
    const doc = await Model.update(id, req.body);
    if (!doc) {
      return next(new AppError('No document found', 404));
    }
    res.status(200).json({
      status: 'success',
      data: { data: doc },
    });
  });

export const createOne = (Model: Pick<DataModel, 'create'>) =>
  catchAsync(async (req, res) => {
    const newDoc = await Model.create(req.body);
    res.status(201).json({
      status: 'success',
      data: { data: newDoc },
    });
  });

// options are passed to Model.findById, e.g. { withReviews: true }
export const getOne = (
  Model: Pick<DataModel, 'findById'>,
  options?: { withReviews?: boolean },
) =>
  catchAsync(async (req, res, next) => {
    const id = checkId(req, next);
    if (!id) return;
    const doc = await Model.findById(id, options);
    if (!doc) {
      return next(new AppError('No document found with that ID', 404));
    }
    res.status(200).json({
      status: 'success',
      data: { data: doc },
    });
  });

export const getAll = (Model: Pick<DataModel, 'findMany' | keyof QueryModel>) =>
  catchAsync(async (req, res) => {
    const options = new ApiFilters(Model, req.query)
      .filter()
      .sort()
      .limitFields()
      .paginate()
      .options();
    // req.idFilter: set by nested routes (e.g. { tourId } for a tour's reviews)
    if (req.idFilter) options.where = { AND: [options.where, req.idFilter] };
    const docs = await Model.findMany(options);

    // Send response
    res.status(200).json({
      status: 'success',
      results: docs.length,
      data: {
        data: docs,
      },
    });
  });
