import { z } from 'zod';

const categoryNameSchema = z
  .string()
  .trim()
  .min(1, 'Category name is required')
  .max(100, 'Category name must be at most 100 characters');

export const categoryTypeSchema = z.enum(['income', 'expense'], {
  message: 'Type must be income or expense',
});

export const createCategorySchema = z.object({
  name: categoryNameSchema,
  type: categoryTypeSchema,
});

export const updateCategorySchema = z
  .object({
    name: categoryNameSchema.optional(),
    type: categoryTypeSchema.optional(),
  })
  .refine((data) => data.name !== undefined || data.type !== undefined, {
    message: 'At least one of name or type must be provided',
  });

export const categoryIdParamsSchema = z.object({
  id: z.string().uuid('Invalid category id'),
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
