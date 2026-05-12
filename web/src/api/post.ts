import request from './request';

export interface Post {
  id: number;
  userId: number;
  title: string;
  content: string;
  contentType: string;
  mediaUrls: string;
  coverUrl: string | null;
  status: number;
  createdAt: string;
  updatedAt: string;
}

export interface PostPageResult {
  records: Post[];
  total: number;
  size: number;
  current: number;
  pages: number;
}

export interface PostCreateParams {
  title: string;
  content?: string;
  contentType?: string;
  mediaUrls?: string;
  coverUrl?: string;
}

export function getPostPage(params: { status?: number; page?: number; size?: number }) {
  return request.get<{ code: number; message: string; data: PostPageResult }>('/api/post/page', { params });
}

export function getPostById(id: number) {
  return request.get<{ code: number; message: string; data: { post: Post; publishLogs: unknown[] } }>(`/api/post/${id}`);
}

export function createPost(data: PostCreateParams) {
  return request.post<{ code: number; message: string; data: Post }>('/api/post', data);
}

export function updatePost(id: number, data: PostCreateParams) {
  return request.put<{ code: number; message: string; data: Post }>(`/api/post/${id}`, data);
}

export function deletePost(id: number) {
  return request.delete<{ code: number; message: string; data: null }>(`/api/post/${id}`);
}

export function publishPost(id: number) {
  return request.post<{ code: number; message: string; data: Post }>(`/api/post/${id}/publish`);
}
