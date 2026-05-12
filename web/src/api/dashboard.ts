import request from './request';

export interface DashboardStats {
  total: number;
  draft: number;
  published: number;
  failed: number;
}

export function getDashboardStats() {
  return request.get<{ code: number; message: string; data: DashboardStats }>('/api/dashboard/stats');
}
