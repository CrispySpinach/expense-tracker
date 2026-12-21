import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { app } from './helpers.js';
import { healthRepository } from '../src/repositories/health.repository.js';

describe('Health endpoints', () => {
  it('GET /health is a liveness probe and does not touch the database', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, message: 'Service is healthy', data: { status: 'ok' } });
  });

  it('GET /health/ready returns 200 and database up when PostgreSQL is reachable', async () => {
    const res = await request(app).get('/health/ready');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, data: { status: 'ok', database: 'up' } });
  });

  it('GET /health/ready returns 503 when the database check fails', async () => {
    const spy = vi.spyOn(healthRepository, 'check').mockRejectedValueOnce(new Error('connection refused'));
    try {
      const res = await request(app).get('/health/ready');
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ success: false, message: 'Service unavailable' });
      // Liveness must still be up.
      const live = await request(app).get('/health');
      expect(live.status).toBe(200);
    } finally {
      spy.mockRestore();
    }
  });

  it('readiness is documented in OpenAPI', async () => {
    const res = await request(app).get('/api/v1/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.paths['/health/ready']?.get).toBeDefined();
  });
});
