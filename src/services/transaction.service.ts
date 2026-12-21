import { transactionRepository, type TransactionValues } from '../repositories/transaction.repository.js';
import type {
  CreateTransactionInput,
  ListTransactionsQuery,
  UpdateTransactionInput,
} from '../validators/transaction.schema.js';
import type { Transaction, TransactionListResult } from '../types/models.js';

export const transactionService = {
  create(userId: string, input: CreateTransactionInput): Promise<Transaction> {
    return transactionRepository
      .createTransaction(userId, {
        categoryId: input.categoryId,
        type: input.type,
        amount: String(input.amount),
        description: input.description ?? null,
        // Let the procedure default the date with CURRENT_DATE so the database timezone is authoritative.
        transactionDate: input.transactionDate ?? null,
      })
      .then((r) => r.data);
  },

  list(userId: string, query: ListTransactionsQuery): Promise<TransactionListResult> {
    return transactionRepository.getTransactions(userId, query);
  },

  get(userId: string, transactionId: string): Promise<Transaction> {
    return transactionRepository.getTransactionById(userId, transactionId).then((r) => r.data);
  },

  async update(userId: string, transactionId: string, input: UpdateTransactionInput): Promise<Transaction> {
    // PATCH merges partial input into the existing transaction, then calls the full-value procedure.
    const current = (await transactionRepository.getTransactionById(userId, transactionId)).data;
    const values: TransactionValues = {
      categoryId: input.categoryId ?? current.categoryId,
      type: input.type ?? current.type,
      amount: input.amount !== undefined ? String(input.amount) : current.amount,
      description: input.description !== undefined ? input.description : current.description,
      transactionDate: input.transactionDate ?? current.transactionDate,
    };
    return transactionRepository.updateTransaction(userId, transactionId, values).then((r) => r.data);
  },

  remove(userId: string, transactionId: string): Promise<{ id: string; deletedAt: string }> {
    return transactionRepository.deleteTransaction(userId, transactionId).then((r) => r.data);
  },
};
