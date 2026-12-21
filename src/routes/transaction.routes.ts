import { Router } from 'express';
import { transactionController } from '../controllers/transaction.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validation.middleware.js';
import {
  createTransactionSchema,
  listTransactionsQuerySchema,
  transactionIdParamsSchema,
  updateTransactionSchema,
} from '../validators/transaction.schema.js';

export const transactionRouter = Router();

transactionRouter.use(authMiddleware);

transactionRouter.get('/', validate({ query: listTransactionsQuerySchema }), transactionController.list);
transactionRouter.post('/', validate({ body: createTransactionSchema }), transactionController.create);
transactionRouter.get('/:id', validate({ params: transactionIdParamsSchema }), transactionController.get);
transactionRouter.patch(
  '/:id',
  validate({ params: transactionIdParamsSchema, body: updateTransactionSchema }),
  transactionController.update,
);
transactionRouter.delete('/:id', validate({ params: transactionIdParamsSchema }), transactionController.remove);
