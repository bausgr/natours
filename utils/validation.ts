// Input validation with Zod. Every invalid field adds a message;
// ValidationError joins them like the old Mongoose handler did:
// "Invalid input data: <msg>. <msg>" with status 400.
import type { z } from 'zod';
import AppError from './appError.js';

export class ValidationError extends AppError {
  messages: string[];

  constructor(messages: string[]) {
    super(`Invalid input data: ${messages.join('. ')}`, 400);
    this.name = 'ValidationError';
    this.messages = messages;
  }
}

export const isBlank = (v: unknown): boolean =>
  v === undefined || v === null || v === '';

// The messages of a failed parse, each once, in field order
export const issueMessages = (error: z.ZodError): string[] => [
  ...new Set(error.issues.map((issue) => issue.message)),
];

// Parses input with schema; throws a ValidationError (400) listing every problem.
export const parseOrThrow = <T extends z.ZodType>(
  schema: T,
  input: unknown,
): z.output<T> => {
  const result = schema.safeParse(input);
  if (!result.success) throw new ValidationError(issueMessages(result.error));
  return result.data;
};
