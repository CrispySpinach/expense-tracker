import type { Request, Response } from 'express';
import { healthRepository } from '../repositories/health.repository.js';

export const healthController = {
  liveness(_req: Request, res: Response) {
    res.json({ success: true, message: 'Service is healthy', data: { status: 'ok' } });
  },

  async readiness(_req: Request, res: Response) {
    try {
      const result = await healthRepository.check();
      res.json({ success: true, message: 'Service is ready', data: result.data });
    } catch {
      res.status(503).json({ success: false, message: 'Service unavailable', errors: [] });
    }
  },
};
