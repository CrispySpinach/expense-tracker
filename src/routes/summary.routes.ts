import { Router } from 'express';
import { summaryController } from '../controllers/summary.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validation.middleware.js';
import { monthlySummaryQuerySchema } from '../validators/transaction.schema.js';

export const summaryRouter = Router();

summaryRouter.use(authMiddleware);

summaryRouter.get('/', summaryController.current);
summaryRouter.get('/monthly', validate({ query: monthlySummaryQuerySchema }), summaryController.monthly);
