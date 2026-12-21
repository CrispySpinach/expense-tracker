import { z } from 'zod';
import { categoryTypeSchema } from './category.schema.js';

const amountSchema = z
  .union([z.number(), z.string()])
  .transform((value) => String(value))
  .pipe(z.string().regex(/^-?\d+(\.\d{1,2})?$/, 'Amount must be a number with at most 2 decimal places'));

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be formatted as YYYY-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Invalid calendar date');

const transactionFields = {
  categoryId: z.string().uuid('Invalid category id'),
  type: categoryTypeSchema,
  amount: amountSchema,
  description: z.string().max(1000, 'Description must be at most 1000 characters').nullable().optional(),
  transactionDate: dateSchema,
};

export const createTransactionSchema = z.object({
  ...transactionFields,
  transactionDate: transactionFields.transactionDate.optional(),
});

export const updateTransactionSchema = z
  .object({
    categoryId: transactionFields.categoryId.optional(),
    type: transactionFields.type.optional(),
    amount: transactionFields.amount.optional(),
    description: transactionFields.description,
    transactionDate: dateSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });

export const transactionIdParamsSchema = z.object({
  id: z.string().uuid('Invalid transaction id'),
});

export const listTransactionsQuerySchema = z.object({
  type: categoryTypeSchema.optional(),
  categoryId: z.string().uuid('Invalid category id').optional(),
  startDate: dateSchema.optional(),
  endDate: dateSchema.optional(),
  page: z.coerce.number().int().min(1, 'Page must be at least 1').default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be between 1 and 100')
    .max(100, 'Limit must be between 1 and 100')
    .default(10),
  sort: z.enum(['date_desc', 'date_asc', 'amount_desc', 'amount_asc']).default('date_desc'),
});

export const monthlySummaryQuerySchema = z.object({
  year: z.coerce.number().int().min(1900, 'Year must be between 1900 and 2100').max(2100, 'Year must be between 1900 and 2100'),
  month: z.coerce.number().int().min(1, 'Month must be between 1 and 12').max(12, 'Month must be between 1 and 12'),
});

export type CreateTransactionInput = z.infer<typeof createTransactionSchema>;
export type UpdateTransactionInput = z.infer<typeof updateTransactionSchema>;
export type ListTransactionsQuery = z.infer<typeof listTransactionsQuerySchema>;
export type MonthlySummaryQuery = z.infer<typeof monthlySummaryQuerySchema>;
