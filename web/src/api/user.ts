import request from './request';

export interface LoginParams {
  username: string;
  password: string;
}

export interface LoginResult {
  token: string;
  userId: number;
  username: string;
}

export function login(data: LoginParams) {
  return request.post<{ code: number; message: string; data: LoginResult }>('/api/user/login', data);
}

export function register(data: LoginParams) {
  return request.post<{ code: number; message: string; data: LoginResult }>('/api/user/register', data);
}
