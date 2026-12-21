export interface UserProfile {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  name: string;
  type: 'income' | 'expense';
  createdAt: string;
}

export interface Transaction {
  id: string;
  categoryId: string;
  categoryName: string;
  type: 'income' | 'expense';
  amount: string;
  description: string | null;
  transactionDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface Pagination {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface TransactionListResult {
  success: true;
  data: Transaction[];
  pagination: Pagination;
}

export interface FinancialSummary {
  year: number;
  month: number;
  totalIncome: string;
  totalExpense: string;
  balance: string;
}
