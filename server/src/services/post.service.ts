import { prisma } from '../lib/prisma';
import { PostCreateRequest } from '../types';

export async function createPost(userId: number, data: PostCreateRequest) {
  return prisma.post.create({
    data: {
      userId,
      title: data.title,
      content: data.content || '',
      contentType: data.contentType || 'text',
      mediaUrls: data.mediaUrls || '[]',
      coverUrl: data.coverUrl || null,
      status: 0,
    },
  });
}

export async function updatePost(id: number, userId: number, data: Partial<PostCreateRequest>) {
  const post = await prisma.post.findUnique({ where: { id } });
  if (!post) throw new Error('草稿不存在');
  if (post.userId !== userId) throw new Error('无权操作此草稿');

  return prisma.post.update({
    where: { id },
    data: {
      ...(data.title !== undefined && { title: data.title }),
      ...(data.content !== undefined && { content: data.content }),
      ...(data.contentType !== undefined && { contentType: data.contentType }),
      ...(data.mediaUrls !== undefined && { mediaUrls: data.mediaUrls }),
      ...(data.coverUrl !== undefined && { coverUrl: data.coverUrl }),
    },
  });
}

export async function getPostById(id: number) {
  const post = await prisma.post.findUnique({
    where: { id },
    include: { publishLogs: { orderBy: { createdAt: 'desc' } } },
  });
  if (!post) throw new Error('草稿不存在');
  return post;
}

export async function getPostPage(userId: number, status?: number, page = 1, size = 10) {
  const where: Record<string, unknown> = { userId };
  if (status !== undefined && status !== null) {
    where.status = status;
  }

  const [records, total] = await Promise.all([
    prisma.post.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * size,
      take: size,
    }),
    prisma.post.count({ where }),
  ]);

  return {
    records,
    total,
    size,
    current: page,
    pages: Math.ceil(total / size),
  };
}

export async function deletePost(id: number, userId: number) {
  const post = await prisma.post.findUnique({ where: { id } });
  if (!post) throw new Error('草稿不存在');
  if (post.userId !== userId) throw new Error('无权操作此草稿');

  await prisma.post.delete({ where: { id } });
}

export async function publishPost(id: number, userId: number) {
  const post = await prisma.post.findUnique({ where: { id } });
  if (!post) throw new Error('草稿不存在');
  if (post.userId !== userId) throw new Error('无权操作此草稿');

  const updated = await prisma.post.update({
    where: { id },
    data: { status: 1 },
  });

  await prisma.publishLog.create({
    data: {
      postId: id,
      action: 'publish',
      status: 'success',
    },
  });

  return updated;
}

export async function getDashboardStats(userId: number) {
  const [total, draft, published, failed] = await Promise.all([
    prisma.post.count({ where: { userId } }),
    prisma.post.count({ where: { userId, status: 0 } }),
    prisma.post.count({ where: { userId, status: 1 } }),
    prisma.post.count({ where: { userId, status: 2 } }),
  ]);

  return { total, draft, published, failed };
}
