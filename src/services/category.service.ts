import { categoryRepository } from '../repositories/category.repository.js';
import type { CreateCategoryInput, UpdateCategoryInput } from '../validators/category.schema.js';
import type { Category } from '../types/models.js';

export const categoryService = {
  create(userId: string, input: CreateCategoryInput): Promise<Category> {
    return categoryRepository.createCategory(userId, input.name, input.type).then((r) => r.data);
  },

  list(userId: string): Promise<Category[]> {
    return categoryRepository.getCategories(userId).then((r) => r.data);
  },

  get(userId: string, categoryId: string): Promise<Category> {
    return categoryRepository.getCategoryById(userId, categoryId).then((r) => r.data);
  },

  async update(userId: string, categoryId: string, input: UpdateCategoryInput): Promise<Category> {
    const current = (await categoryRepository.getCategoryById(userId, categoryId)).data;
    return categoryRepository.updateCategory(
      userId,
      categoryId,
      input.name ?? current.name,
      input.type ?? current.type,
    ).then((r) => r.data);
  },

  remove(userId: string, categoryId: string): Promise<{ id: string; deletedAt: string }> {
    return categoryRepository.deleteCategory(userId, categoryId).then((r) => r.data);
  },
};
