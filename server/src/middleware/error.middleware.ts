import { Request, Response, NextFunction } from 'express';

export function errorMiddleware(err: Error, _req: Request, res: Response, _next: NextFunction): void {
  console.error('Server error:', err.message);
  res.status(500).json({
    code: 5000,
    message: '服务器内部错误',
    data: null,
  });
}
