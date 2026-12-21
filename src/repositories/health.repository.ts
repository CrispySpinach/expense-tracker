import { callProcedure } from '../config/database.js';

export const healthRepository = {
  check() {
    return callProcedure<{ success: true; data: { status: string; database: string } }>('sp_health_check', []);
  },
};
