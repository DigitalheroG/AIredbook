import jwt from 'jsonwebtoken';

export interface DesktopJwtPayload {
  user_id: number;
  user_name: string;
  user_email?: string | null;
  tier: 'free' | 'trial' | 'vip' | 'svip';
  expires_at: string; // ISO 8601 订阅到期时间
  machine_id: string;
  iat?: number;
  exp?: number;
}

const SECRET = (process.env.DESKTOP_JWT_SECRET || 'dev-only-change-me').trim();
const TOKEN_TTL_SEC = 60 * 60 * 24 * 7; // 7 天

if (process.env.NODE_ENV === 'production' && SECRET.length < 16) {
  console.warn('[jwt] DESKTOP_JWT_SECRET is too short or unset, please configure!');
}

export function signDesktopToken(p: Omit<DesktopJwtPayload, 'iat' | 'exp'>): string {
  return jwt.sign(p, SECRET, { algorithm: 'HS256', expiresIn: TOKEN_TTL_SEC });
}

export function verifyDesktopToken(token: string): DesktopJwtPayload {
  return jwt.verify(token, SECRET, { algorithms: ['HS256'] }) as DesktopJwtPayload;
}
