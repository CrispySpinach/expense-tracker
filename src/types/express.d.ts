// Request fields populated by the auth and validation middlewares.
export {};

declare global {
  namespace Express {
    interface Request {
      user?: { id: string };
      validated: { body?: any; query?: any; params?: any };
    }
  }
}
