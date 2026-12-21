import type { NextFunction, Request, Response } from 'express';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly errors: unknown[] = [],
  ) {
    super(message);
    this.name = 'AppError';
  }
}

const SQLSTATE_MAP: Record<string, { status: number; message: string }> = {
  TX001: { status: 409, message: 'Email is already registered' },
  TX002: { status: 401, message: 'Invalid email or password' },
  TX003: { status: 404, message: 'Resource not found' },
  TX004: { status: 400, message: 'Validation failed' },
  TX005: { status: 409, message: 'Conflict' },
  '23505': { status: 409, message: 'Conflict' },
  '23514': { status: 400, message: 'Validation failed' },
  '23503': { status: 400, message: 'Validation failed' },
  '22023': { status: 400, message: 'Validation failed' },
  '22P02': { status: 400, message: 'Validation failed' },
  '22007': { status: 400, message: 'Validation failed' },
  '22008': { status: 400, message: 'Validation failed' },
  '22003': { status: 400, message: 'Validation failed' },
};

function parseDetail(detail: unknown): unknown[] {
  if (typeof detail !== 'string' || detail.length === 0) return [];
  try {
    const parsed = JSON.parse(detail);
    return [{ field: parsed.field, message: parsed.message ?? detail }];
  } catch {
    return [{ message: detail }];
  }
}

export function errorMiddleware(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ success: false, message: err.message, errors: err.errors });
    return;
  }

  const pgErr = err as { code?: string; detail?: unknown; type?: string };
  if (pgErr?.type === 'entity.parse.failed') {
    res.status(400).json({ success: false, message: 'Invalid JSON body', errors: [] });
    return;
  }

  if (pgErr?.code && SQLSTATE_MAP[pgErr.code]) {
    const mapped = SQLSTATE_MAP[pgErr.code];
    res.status(mapped.status).json({
      success: false,
      message: mapped.message,
      errors: parseDetail(pgErr.detail),
    });
    return;
  }

  console.error(err);
  res.status(500).json({ success: false, message: 'Internal server error', errors: [] });
}
