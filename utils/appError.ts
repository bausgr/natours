// Operational errors: expected problems (bad input, not found, no access)
// whose message is safe to send to the client.
export default class AppError extends Error {
  statusCode: number;
  status: 'fail' | 'error';
  isOperational = true;

  constructor(message: string, statusCode: number) {
    super(message);

    this.statusCode = statusCode;
    this.status = `${this.statusCode}`.startsWith('4') ? 'fail' : 'error';

    Error.captureStackTrace(this, this.constructor);
  }
}
