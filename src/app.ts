import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import yaml from 'js-yaml';
import fs from 'node:fs';
import { authRouter } from './routes/auth.routes.js';
import { categoryRouter } from './routes/category.routes.js';
import { transactionRouter } from './routes/transaction.routes.js';
import { summaryRouter } from './routes/summary.routes.js';
import { healthController } from './controllers/health.controller.js';
import { errorMiddleware } from './middlewares/error.middleware.js';

export function createApp() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  // Liveness: process is up. Readiness: process can reach PostgreSQL via a stored procedure.
  app.get('/health', healthController.liveness);
  app.get('/health/ready', healthController.readiness);

  const openapiPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/openapi.yaml');
  if (fs.existsSync(openapiPath)) {
    const spec = yaml.load(fs.readFileSync(openapiPath, 'utf8')) as Record<string, unknown>;
    app.use('/api/v1/docs', swaggerUi.serve, swaggerUi.setup(spec));
    app.get('/api/v1/openapi.json', (_req, res) => res.json(spec));
  }

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/categories', categoryRouter);
  app.use('/api/v1/transactions', transactionRouter);
  app.use('/api/v1/summary', summaryRouter);

  app.use((_req, res) => {
    res.status(404).json({ success: false, message: 'Route not found', errors: [] });
  });

  app.use(errorMiddleware);
  return app;
}
