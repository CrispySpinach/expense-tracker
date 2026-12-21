import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../middlewares/error.middleware.js';
import { userRepository } from '../repositories/user.repository.js';
import type { RegisterInput, LoginInput, UpdateMeInput } from '../validators/auth.schema.js';
import type { UserProfile } from '../types/models.js';

export interface AuthResponse {
  user: UserProfile;
  token: string;
}

function signToken(userId: string): string {
  return jwt.sign({}, env.jwtSecret, {
    subject: userId,
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'],
  });
}

export const authService = {
  async register(input: RegisterInput): Promise<AuthResponse> {
    const passwordHash = await bcrypt.hash(input.password, env.bcryptSaltRounds);
    const result = await userRepository.createUser(input.name, input.email, passwordHash);
    return { user: result.data, token: signToken(result.data.id) };
  },

  async login(input: LoginInput): Promise<AuthResponse> {
    const result = await userRepository.loginUser(input.email);
    const { passwordHash, ...user } = result.data;
    const matches = await bcrypt.compare(input.password, passwordHash);
    if (!matches) throw new AppError(401, 'Invalid email or password');
    return { user, token: signToken(user.id) };
  },

  async me(userId: string): Promise<UserProfile> {
    return (await userRepository.getUserById(userId)).data;
  },

  async updateMe(userId: string, input: UpdateMeInput): Promise<UserProfile> {
    // PATCH merges partial input into the current profile before calling the full-value procedure.
    const current = (await userRepository.getUserById(userId)).data;
    const result = await userRepository.updateUser(userId, input.name ?? current.name, input.email ?? current.email);
    return result.data;
  },
};
