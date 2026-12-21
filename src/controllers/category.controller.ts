import type { Request, Response } from 'express';
import { categoryService } from '../services/category.service.js';

export const categoryController = {
  async create(req: Request, res: Response) {
    const category = await categoryService.create(req.user!.id, req.validated.body);
    res.status(201).json({ success: true, message: 'Category created successfully', data: category });
  },

  async list(req: Request, res: Response) {
    const categories = await categoryService.list(req.user!.id);
    res.json({ success: true, message: 'Operation successful', data: categories });
  },

  async get(req: Request, res: Response) {
    const category = await categoryService.get(req.user!.id, req.validated.params.id);
    res.json({ success: true, message: 'Operation successful', data: category });
  },

  async update(req: Request, res: Response) {
    const category = await categoryService.update(req.user!.id, req.validated.params.id, req.validated.body);
    res.json({ success: true, message: 'Category updated successfully', data: category });
  },

  async remove(req: Request, res: Response) {
    const result = await categoryService.remove(req.user!.id, req.validated.params.id);
    res.json({ success: true, message: 'Category deleted successfully', data: result });
  },
};
