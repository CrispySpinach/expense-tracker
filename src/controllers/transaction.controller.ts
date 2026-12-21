import type { Request, Response } from 'express';
import { transactionService } from '../services/transaction.service.js';

export const transactionController = {
  async create(req: Request, res: Response) {
    const transaction = await transactionService.create(req.user!.id, req.validated.body);
    res.status(201).json({ success: true, message: 'Transaction created successfully', data: transaction });
  },

  async list(req: Request, res: Response) {
    const result = await transactionService.list(req.user!.id, req.validated.query);
    res.json({
      success: true,
      message: 'Operation successful',
      data: result.data,
      pagination: result.pagination,
    });
  },

  async get(req: Request, res: Response) {
    const transaction = await transactionService.get(req.user!.id, req.validated.params.id);
    res.json({ success: true, message: 'Operation successful', data: transaction });
  },

  async update(req: Request, res: Response) {
    const transaction = await transactionService.update(req.user!.id, req.validated.params.id, req.validated.body);
    res.json({ success: true, message: 'Transaction updated successfully', data: transaction });
  },

  async remove(req: Request, res: Response) {
    const result = await transactionService.remove(req.user!.id, req.validated.params.id);
    res.json({ success: true, message: 'Transaction deleted successfully', data: result });
  },
};
