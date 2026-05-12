import { create } from 'zustand';
import { login as loginApi, register as registerApi } from '../api/user';
import type { LoginParams } from '../api/user';
import { getToken, setToken, removeToken, setUserInfo, getUserInfo } from '../utils/token';

interface AuthState {
  token: string | null;
  username: string | null;
  userId: number | null;
  isLoggedIn: boolean;
  login: (params: LoginParams) => Promise<void>;
  register: (params: LoginParams) => Promise<void>;
  logout: () => void;
  init: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  username: null,
  userId: null,
  isLoggedIn: false,

  login: async (params: LoginParams) => {
    const res = await loginApi(params);
    const { code, message, data } = res.data;
    if (code !== 200) {
      throw new Error(message || '登录失败');
    }
    setToken(data.token);
    setUserInfo({ userId: data.userId, username: data.username });
    set({
      token: data.token,
      username: data.username,
      userId: data.userId,
      isLoggedIn: true,
    });
  },

  register: async (params: LoginParams) => {
    const res = await registerApi(params);
    const { code, message, data } = res.data;
    if (code !== 200) {
      throw new Error(message || '注册失败');
    }
    setToken(data.token);
    setUserInfo({ userId: data.userId, username: data.username });
    set({
      token: data.token,
      username: data.username,
      userId: data.userId,
      isLoggedIn: true,
    });
  },

  logout: () => {
    removeToken();
    set({ token: null, username: null, userId: null, isLoggedIn: false });
  },

  init: () => {
    const token = getToken();
    const userInfo = getUserInfo();
    if (token && userInfo) {
      set({
        token,
        username: userInfo.username,
        userId: userInfo.userId,
        isLoggedIn: true,
      });
    }
  },
}));
