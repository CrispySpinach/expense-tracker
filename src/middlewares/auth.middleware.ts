import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from './error.middleware.js';

export function authMiddleware(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(new AppError(401, 'Authentication required'));
    return;
  }

  try {
    const payload = jwt.verify(header.slice(7), env.jwtSecret);
    if (typeof payload === 'string' || typeof payload.sub !== 'string') throw new Error('bad subject');
    req.user = { id: payload.sub };
    next();
  } catch {
    next(new AppError(401, 'Invalid or expired token'));
  }
}
