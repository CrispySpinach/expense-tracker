import { callProcedure } from '../config/database.js';
import type { UserProfile } from '../types/models.js';

export interface UserWithPassword extends UserProfile {
  passwordHash: string;
}

interface ProcedureResult<T> {
  success: true;
  data: T;
}

export const userRepository = {
  createUser(name: string, email: string, passwordHash: string) {
    return callProcedure<ProcedureResult<UserProfile>>('sp_create_user', [name, email, passwordHash]);
  },

  loginUser(email: string) {
    return callProcedure<ProcedureResult<UserWithPassword>>('sp_login_user', [email]);
  },

  getUserById(userId: string) {
    return callProcedure<ProcedureResult<UserProfile>>('sp_get_user_by_id', [userId]);
  },

  updateUser(userId: string, name: string, email: string) {
    return callProcedure<ProcedureResult<UserProfile>>('sp_update_user', [userId, name, email]);
  },
};
