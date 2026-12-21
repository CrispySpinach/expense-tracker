import { Router } from 'express';
import { categoryController } from '../controllers/category.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validation.middleware.js';
import {
  categoryIdParamsSchema,
  createCategorySchema,
  updateCategorySchema,
} from '../validators/category.schema.js';

export const categoryRouter = Router();

categoryRouter.use(authMiddleware);

categoryRouter.get('/', categoryController.list);
categoryRouter.post('/', validate({ body: createCategorySchema }), categoryController.create);
categoryRouter.get('/:id', validate({ params: categoryIdParamsSchema }), categoryController.get);
categoryRouter.patch(
  '/:id',
  validate({ params: categoryIdParamsSchema, body: updateCategorySchema }),
  categoryController.update,
);
categoryRouter.delete('/:id', validate({ params: categoryIdParamsSchema }), categoryController.remove);
