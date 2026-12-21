import type { Request, Response } from 'express';
import { authService } from '../services/auth.service.js';

export const authController = {
  async register(req: Request, res: Response) {
    const result = await authService.register(req.validated.body);
    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: { user: result.user, token: result.token },
    });
  },

  async login(req: Request, res: Response) {
    const result = await authService.login(req.validated.body);
    res.json({
      success: true,
      message: 'Login successful',
      data: { user: result.user, token: result.token },
    });
  },

  async me(req: Request, res: Response) {
    const user = await authService.me(req.user!.id);
    res.json({ success: true, message: 'Operation successful', data: user });
  },

  async updateMe(req: Request, res: Response) {
    const user = await authService.updateMe(req.user!.id, req.validated.body);
    res.json({ success: true, message: 'Profile updated successfully', data: user });
  },
};
