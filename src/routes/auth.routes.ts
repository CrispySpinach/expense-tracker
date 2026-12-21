import { Router } from 'express';
import { authController } from '../controllers/auth.controller.js';
import { authMiddleware } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validation.middleware.js';
import { loginSchema, registerSchema, updateMeSchema } from '../validators/auth.schema.js';

export const authRouter = Router();

authRouter.post('/register', validate({ body: registerSchema }), authController.register);
authRouter.post('/login', validate({ body: loginSchema }), authController.login);
authRouter.get('/me', authMiddleware, authController.me);
authRouter.patch('/me', authMiddleware, validate({ body: updateMeSchema }), authController.updateMe);
