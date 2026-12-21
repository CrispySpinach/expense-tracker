import type { Request, Response } from 'express';
import { summaryService } from '../services/summary.service.js';

export const summaryController = {
  async current(req: Request, res: Response) {
    const summary = await summaryService.current(req.user!.id);
    res.json({ success: true, message: 'Operation successful', data: summary });
  },

  async monthly(req: Request, res: Response) {
    const { year, month } = req.validated.query;
    const summary = await summaryService.monthly(req.user!.id, year, month);
    res.json({ success: true, message: 'Operation successful', data: summary });
  },
};
