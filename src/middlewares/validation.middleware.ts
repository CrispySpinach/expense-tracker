import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';
import { AppError } from './error.middleware.js';

type Source = 'body' | 'query' | 'params';

export function validate(schemas: Partial<Record<Source, ZodType>>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const validated: Record<string, unknown> = {};
    const errors: { field: string; message: string }[] = [];

    for (const source of ['params', 'query', 'body'] as const) {
      const schema = schemas[source];
      if (!schema) continue;
      const result = schema.safeParse(req[source]);
      if (result.success) {
        validated[source] = result.data;
      } else {
        for (const issue of result.error.issues) {
          errors.push({ field: issue.path.join('.') || source, message: issue.message });
        }
      }
    }

    if (errors.length > 0) {
      next(new AppError(400, 'Validation failed', errors));
      return;
    }
    req.validated = validated;
    next();
  };
}
