import { transactionRepository } from '../repositories/transaction.repository.js';
import type { FinancialSummary } from '../types/models.js';

export const summaryService = {
  current(userId: string): Promise<FinancialSummary> {
    return transactionRepository.getCurrentSummary(userId).then((r) => r.data);
  },

  monthly(userId: string, year: number, month: number): Promise<FinancialSummary> {
    return transactionRepository.getMonthlySummary(userId, year, month).then((r) => r.data);
  },
};
