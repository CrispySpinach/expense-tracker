import { callProcedure } from '../config/database.js';
import type { FinancialSummary, Transaction, TransactionListResult } from '../types/models.js';

export interface TransactionFilters {
  type?: string;
  categoryId?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
  sort: string;
}

export interface TransactionValues {
  categoryId: string;
  type: string;
  amount: string;
  description: string | null;
  transactionDate: string | null;
}

export const transactionRepository = {
  createTransaction(userId: string, values: TransactionValues) {
    return callProcedure<{ success: true; data: Transaction }>('sp_create_transaction', [
      userId,
      values.categoryId,
      values.type,
      values.amount,
      values.description,
      values.transactionDate,
    ]);
  },

  getTransactions(userId: string, filters: TransactionFilters) {
    return callProcedure<TransactionListResult>('sp_get_transactions', [
      userId,
      filters.type ?? null,
      filters.categoryId ?? null,
      filters.startDate ?? null,
      filters.endDate ?? null,
      filters.page,
      filters.limit,
      filters.sort,
    ]);
  },

  getTransactionById(userId: string, transactionId: string) {
    return callProcedure<{ success: true; data: Transaction }>('sp_get_transaction_by_id', [
      userId,
      transactionId,
    ]);
  },

  updateTransaction(userId: string, transactionId: string, values: TransactionValues) {
    return callProcedure<{ success: true; data: Transaction }>('sp_update_transaction', [
      userId,
      transactionId,
      values.categoryId,
      values.type,
      values.amount,
      values.description,
      values.transactionDate,
    ]);
  },

  deleteTransaction(userId: string, transactionId: string) {
    return callProcedure<{ success: true; data: { id: string; deletedAt: string } }>('sp_delete_transaction', [
      userId,
      transactionId,
    ]);
  },

  getCurrentSummary(userId: string) {
    return callProcedure<{ success: true; data: FinancialSummary }>('sp_get_financial_summary', [userId]);
  },

  getMonthlySummary(userId: string, year: number, month: number) {
    return callProcedure<{ success: true; data: FinancialSummary }>('sp_get_monthly_summary', [
      userId,
      year,
      month,
    ]);
  },
};
