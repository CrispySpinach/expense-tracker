import { callProcedure } from '../config/database.js';
import type { Category } from '../types/models.js';

interface ProcedureResult<T> {
  success: true;
  data: T;
}

export const categoryRepository = {
  createCategory(userId: string, name: string, type: string) {
    return callProcedure<ProcedureResult<Category>>('sp_create_category', [userId, name, type]);
  },

  getCategories(userId: string) {
    return callProcedure<ProcedureResult<Category[]>>('sp_get_categories', [userId]);
  },

  getCategoryById(userId: string, categoryId: string) {
    return callProcedure<ProcedureResult<Category>>('sp_get_category_by_id', [userId, categoryId]);
  },

  updateCategory(userId: string, categoryId: string, name: string, type: string) {
    return callProcedure<ProcedureResult<Category>>('sp_update_category', [userId, categoryId, name, type]);
  },

  deleteCategory(userId: string, categoryId: string) {
    return callProcedure<ProcedureResult<{ id: string; deletedAt: string }>>('sp_delete_category', [
      userId,
      categoryId,
    ]);
  },
};
