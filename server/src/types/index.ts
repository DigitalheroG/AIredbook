export interface ApiResponse<T = unknown> {
  code: number;
  message: string;
  data: T | null;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  userId: number;
  username: string;
}

export interface PostCreateRequest {
  title: string;
  content?: string;
  contentType?: string;
  mediaUrls?: string;
  coverUrl?: string;
}

export interface PostPageQuery {
  status?: string;
  page?: string;
  size?: string;
}

export interface JwtPayload {
  id: number;
  username: string;
  role: string;
}
