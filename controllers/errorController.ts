import type { ErrorRequestHandler, Request, Response } from 'express';
import AppError from '../utils/appError.js';

// Any error that reaches the handler, with the fields we read
type HandledError = Error & {
  statusCode?: number;
  status?: string;
  isOperational?: boolean;
  code?: string;
  type?: string; // body-parser errors: 'entity.parse.failed', 'entity.too.large'
  meta?: {
    target?: unknown;
    driverAdapterError?: { cause?: { constraint?: { fields?: unknown } } };
  };
};

const sendErrorDev = (err: HandledError, req: Request, res: Response) => {
  const statusCode = err.statusCode ?? 500;
  // A) API
  if (req.originalUrl.startsWith('/api')) {
    return res.status(statusCode).json({
      status: err.status,
      error: err,
      message: err.message,
      stack: err.stack,
    });
  }
  // B) RENDERED WEBSITE
  console.error('ERROR', err);
  return res.status(statusCode).render('error', {
    title: 'Something went wrong!',
    msg: err.message,
  });
};

const sendErrorProd = (err: HandledError, req: Request, res: Response) => {
  const statusCode = err.statusCode ?? 500;
  // A) API
  if (req.originalUrl.startsWith('/api')) {
    // a) Operational, trusted error: send a message to the client
    if (err.isOperational) {
      return res.status(statusCode).json({
        status: err.status,
        message: err.message,
      });
    }
    // b) Programming or other unknown error, don't leak error details
    console.error('ERROR', err);
    return res.status(500).json({
      status: 'error',
      message: 'Something went wrong!',
    });
  }

  // B) RENDERED WEBSITE
  // a) Operational, trusted error: send a message to the client
  if (err.isOperational) {
    return res.status(statusCode).render('error', {
      title: 'Something went wrong!',
      msg: err.message,
    });
  }
  // b) Programming or other unknown error, don't leak error details
  console.error('ERROR', err);
  return res.status(statusCode).render('error', {
    title: 'Something went wrong!',
    msg: 'Please try again later!',
  });
};

// Prisma errors (PrismaClientKnownRequestError, matched by code)
const handleDuplicateFieldsDB = (err: HandledError) => {
  // Name the field, never the value. Prisma 7 with the pg adapter puts the
  // fields in meta.target or in the driver adapter error.
  const meta = err.meta ?? {};
  const fromCause = meta.driverAdapterError?.cause?.constraint?.fields;
  const fields: unknown[] =
    (Array.isArray(meta.target) && meta.target) ||
    (Array.isArray(fromCause) && fromCause) ||
    [];
  const first = fields[0];
  const field = (typeof first === 'string' ? first : 'field').replace(/"/g, '');
  const message = `This ${field} is already in use. Please use another value!`;
  return new AppError(message, 400);
};

const handleNotFoundDB = () => new AppError('No document found', 404);

const handleForeignKeyDB = () =>
  new AppError('Invalid reference: a related record does not exist', 400);

const handleJWTError = () =>
  new AppError('Invalid token. Please login again!', 401);

const handleJWTExpiredError = () =>
  new AppError('Your token has expired! Please login again!', 401);

const globalErrorHandler: ErrorRequestHandler = (thrown, req, res, _next) => {
  let err: HandledError =
    thrown instanceof Error ? thrown : new Error(String(thrown));
  // Upload problems (file too large, too many files, unexpected field) are the
  // client's fault: 400 in every environment.
  if (err.name === 'MulterError') {
    err = new AppError(`Upload refused: ${err.message}`, 400);
  }
  // Bad request bodies (invalid JSON, over the size limit) are the client's fault too
  if (err.type === 'entity.parse.failed') {
    err = new AppError('Invalid JSON in the request body', 400);
  } else if (err.type === 'entity.too.large') {
    err = new AppError('The request body is too large', 413);
  }
  err.statusCode = err.statusCode ?? 500;
  err.status = err.status ?? 'error';
  if (process.env.NODE_ENV === 'development') {
    sendErrorDev(err, req, res);
  } else {
    // Any other NODE_ENV (production, unset, typo) is treated as production,
    // so an error always gets a response.
    let error: HandledError = err;
    // (Our own validation errors are already AppErrors with status 400.)
    if (err.code === 'P2002') {
      // Unique constraint (duplicate email, tour name, ...)
      error = handleDuplicateFieldsDB(err);
    } else if (err.code === 'P2025') {
      // Record to update/delete not found
      error = handleNotFoundDB();
    } else if (err.code === 'P2003') {
      // Foreign key: e.g. a guide id that is not a user
      error = handleForeignKeyDB();
    } else if (err.name === 'JsonWebTokenError') {
      error = handleJWTError();
    } else if (err.name === 'TokenExpiredError') {
      error = handleJWTExpiredError();
    }
    sendErrorProd(error, req, res);
  }
};

export default globalErrorHandler;
