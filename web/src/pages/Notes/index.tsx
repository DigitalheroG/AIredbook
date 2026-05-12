import { useEffect, useState, useCallback } from 'react';
import {
  Table, Card, Button, Input, Modal, Form, Tag, Space,
  Typography, Image, Popconfirm, Radio, Avatar, message,
  Tooltip, Empty, Spin,
} from 'antd';
import type { TableColumnsType } from 'antd';
import {
  EditOutlined, SendOutlined, PlusOutlined, DeleteOutlined,
  UserOutlined, SearchOutlined, ReloadOutlined,
  ThunderboltOutlined, BgColorsOutlined, VideoCameraOutlined,
} from '@ant-design/icons';
import request from '../../api/request';

const { Text, Link } = Typography;
const { Search } = Input;

interface GImageItem {
  prompt: string;       // 图片提示词
  url: string;          // 图片地址
  videoPrompt?: string; // 视频提示词
  videoUrl?: string;    // 视频地址
  audioText?: string;   // 语音文本
  audioUrl?: string;    // 音频地址
}

interface RedBookNote {
  id: number;
  noteUrl: string;
  title: string;
  nickname: string;
  imageUrl: string;
  desc: string;
  likedCount: number;
  collectedCount: number;
  commentCount: number;
  shareCount: number;
  gImage: string;
  gxWenan: string;
  fxWenan: string;
  prompt: string;
  createTime: string;
  createdAt: string;
}

interface SocialAccount {
  id: number;
  name: string;
  platform: string;
  avatar: string;
  status: string;
}

/** 解析 gImage 字段，兼容旧版 string[] 和新版 {prompt,url}[] */
function parseGImages(raw: string): GImageItem[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.map((item) => {
      if (typeof item === 'string') return { prompt: '', url: item };
      if (item && typeof item === 'object') return { prompt: item.prompt || '', url: item.url || '' };
      return { prompt: '', url: '' };
    });
  } catch {
    // fallback: comma-separated URLs
    return raw.split(',').map(s => ({ prompt: '', url: s.trim() })).filter(i => i.url);
  }
}

function stringifyGImages(items: GImageItem[]): string {
  return JSON.stringify(items);
}

/** 从 GImageItem[] 提取 URL 列表供表格预览（兼容单 URL 字符串、JSON 数组） */
function extractUrls(raw: string): string[] {
  return parseGImages(raw).map(i => i.url).filter(Boolean);
}

/** 解析 imageUrl 字段，兼容旧版单 URL 字符串和新版 JSON 字符串数组 */
function parseImageUrls(raw: string): string[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return arr.map(String).filter(Boolean);
  } catch { /* not json */ }
  return [raw];
}

export default function NotesPage() {
  const [notes, setNotes]               = useState<RedBookNote[]>([]);
  const [total, setTotal]               = useState(0);
  const [loading, setLoading]           = useState(false);
  const [page, setPage]                 = useState(1);
  const [pageSize]                      = useState(20);
  const [keyword, setKeyword]           = useState('');

  // 编辑
  const [editOpen, setEditOpen]         = useState(false);
  const [editNote, setEditNote]         = useState<RedBookNote | null>(null);
  const [editForm]                      = Form.useForm();
  const [gImages, setGImages]           = useState<GImageItem[]>([]);
  const [editSaving, setEditSaving]     = useState(false);

  // AI 功能
  const [rewriting, setRewriting]       = useState(false);
  const [generatingIdx, setGeneratingIdx] = useState<number | null>(null);
  const [reversingIdx, setReversingIdx] = useState<number | null>(null);
  const [videoIdx, setVideoIdx] = useState<number | null>(null);
  const [audioIdx, setAudioIdx] = useState<number | null>(null);
  const [composing, setComposing] = useState(false);
  const [composedMp4, setComposedMp4] = useState<string>('');

  // 发送
  const [sendOpen, setSendOpen]         = useState(false);
  const [sendNote, setSendNote]         = useState<RedBookNote | null>(null);
  const [accounts, setAccounts]         = useState<SocialAccount[]>([]);
  const [selectedAccount, setSelectedAccount] = useState<number | null>(null);
  const [sending, setSending]           = useState(false);

  const fetchNotes = useCallback(async (p = page, kw = keyword) => {
    setLoading(true);
    try {
      const res = await request.get('/api/notes', { params: { page: p, size: pageSize, keyword: kw || undefined } });
      if (res.data.code === 200) {
        setNotes(res.data.data.records);
        setTotal(res.data.data.total);
      }
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, keyword]);

  const fetchAccounts = async () => {
    const res = await request.get('/api/accounts');
    if (res.data.code === 200) setAccounts(res.data.data);
  };

  useEffect(() => { fetchNotes(); }, [fetchNotes]);

  // ── 编辑 ──
  const openEdit = (note: RedBookNote) => {
    setEditNote(note);
    editForm.setFieldsValue({ title: note.title, gxWenan: note.gxWenan, prompt: note.prompt });
    setGImages(parseGImages(note.gImage));
    setEditOpen(true);
  };

  // ── 新建 ──
  const openCreate = () => {
    setEditNote(null);
    editForm.resetFields();
    editForm.setFieldsValue({ title: '', gxWenan: '', prompt: '' });
    setGImages([]);
    setEditOpen(true);
  };

  const updateItem = (idx: number, field: keyof GImageItem, value: string) => {
    setGImages(prev => {
      const next = [...prev];
      next[idx] = { ...next[idx], [field]: value };
      return next;
    });
  };

  const removeItem = (idx: number) => {
    setGImages(prev => prev.filter((_, i) => i !== idx));
  };

  const addItem = () => {
    setGImages(prev => [...prev, { prompt: editNote?.prompt?.trim() || '', url: '' }]);
  };

  const handleEditSave = async () => {
    const values = await editForm.validateFields();
    setEditSaving(true);
    try {
      const payload = {
        title:   values.title,
        gxWenan: values.gxWenan,
        gImage:  stringifyGImages(gImages),
        prompt:  values.prompt,
      };
      const res = editNote
        ? await request.put(`/api/notes/${editNote.id}`, payload)
        : await request.post('/api/notes', payload);
      if (res.data.code === 200) {
        message.success(editNote ? '保存成功' : '创建成功');
        setEditOpen(false);
        fetchNotes();
      } else {
        message.error(res.data.message);
      }
    } finally {
      setEditSaving(false);
    }
  };

  // ── 智能改写 ──
  const handleRewrite = async () => {
    if (!editNote) return;
    setRewriting(true);
    try {
      const res = await request.post(`/api/notes/${editNote.id}/rewrite`, {}, { timeout: 60000 });
      if (res.data.code === 200) {
        editForm.setFieldValue('gxWenan', res.data.data.gxWenan);
        message.success('改写完成');
      } else {
        message.error(res.data.message);
      }
    } finally {
      setRewriting(false);
    }
  };

  // ── 图片反推提示词（写到第一张图的提示词框）──
  const handleReverse = async (idx: number) => {
    const item = gImages[idx];
    if (!item.url.trim()) {
      message.warning('请先填写图片地址');
      return;
    }
    setReversingIdx(idx);
    try {
      const res = await request.post(
        '/api/ai-model/image-to-prompt',
        { imageUrl: item.url },
        { timeout: 90000 },
      );
      if (res.data.code === 200) {
        const prompt = res.data.data?.prompt || '';
        const used = res.data.data?.usedModel;
        // 写回到「图片 1」的提示词
        setGImages((prev) => {
          if (!prev.length) return prev;
          const next = [...prev];
          next[0] = { ...next[0], prompt };
          return next;
        });
        message.success(`已反推（${used?.name || ''}）`);
      } else {
        message.error(res.data.message || '反推失败');
      }
    } finally {
      setReversingIdx(null);
    }
  };

  // ── 生成语音（TTS 文字 → 音频，音色在 模型管理 → 语音 里设置）──
  const handleGenerateAudio = async (idx: number) => {
    const item = gImages[idx];
    if (!editNote) return;
    const text = (item.audioText || '').trim();
    if (!text) {
      message.warning('请先填写语音文本');
      return;
    }
    setAudioIdx(idx);
    try {
      const res = await request.post(
        `/api/notes/${editNote.id}/generate-audio`,
        { text },
        { timeout: 90000 },
      );
      if (res.data.code === 200) {
        const url = res.data.data?.audioUrl;
        setGImages((prev) => {
          const next = [...prev];
          next[idx] = { ...next[idx], audioUrl: url };
          return next;
        });
        const used = res.data.data?.usedModel;
        message.success(`语音生成成功${used ? `（${used.modelId}）` : ''}`);
      } else {
        message.error(res.data.message || '生成失败');
      }
    } finally {
      setAudioIdx(null);
    }
  };

  // ── 合成 MP4（用 ffmpeg 把所有项目的 图/视频 + 音频 拼成一个 MP4）──
  const handleCompose = async () => {
    if (!editNote) return;
    if (gImages.length === 0) {
      message.warning('没有可合成的素材');
      return;
    }
    setComposing(true);
    setComposedMp4('');
    try {
      const res = await request.post(
        `/api/notes/${editNote.id}/compose`,
        { items: gImages },
        { timeout: 10 * 60 * 1000 },
      );
      if (res.data.code === 200) {
        setComposedMp4(res.data.data?.mp4Url || '');
        message.success('合成完成');
      } else {
        message.error(res.data.message || '合成失败');
      }
    } finally {
      setComposing(false);
    }
  };

  // ── 生成视频（根据该 item 的 videoPrompt + 起始图 url）──
  const handleGenerateVideo = async (idx: number) => {
    const item = gImages[idx];
    if (!editNote) return;
    const vp = (item.videoPrompt || item.prompt || '').trim();
    if (!vp) {
      message.warning('请先填写视频提示词或图片提示词');
      return;
    }
    setVideoIdx(idx);
    try {
      const res = await request.post(
        `/api/notes/${editNote.id}/generate-video`,
        { prompt: vp, imageUrl: item.url || undefined },
        { timeout: 5 * 60 * 1000 },
      );
      if (res.data.code === 200) {
        const url = res.data.data?.videoUrl;
        setGImages((prev) => {
          const next = [...prev];
          next[idx] = { ...next[idx], videoUrl: url };
          return next;
        });
        const used = res.data.data?.usedModel;
        message.success(`视频生成成功${used ? `（${used.modelId}）` : ''}`);
      } else {
        message.error(res.data.message || '生成失败');
      }
    } finally {
      setVideoIdx(null);
    }
  };

  // ── 智能画图（直接用该 item 的 prompt）──
  const handleGenerate = async (idx: number) => {
    const item = gImages[idx];
    if (!item.prompt.trim()) { message.warning('请先填写提示词'); return; }
    if (!editNote) return;
    setGeneratingIdx(idx);
    try {
      const res = await request.post(`/api/notes/${editNote.id}/generate-image`, { prompt: item.prompt }, { timeout: 90000 });
      if (res.data.code === 200) {
        setGImages(prev => {
          const next = [...prev];
          next[idx] = { ...next[idx], url: res.data.data.imageUrl };
          return next;
        });
        message.success('图片生成成功');
      } else {
        message.error(res.data.message);
      }
    } finally {
      setGeneratingIdx(null);
    }
  };

  // ── 发送 ──
  const openSend = async (note: RedBookNote) => {
    setSendNote(note);
    setSelectedAccount(null);
    setSendOpen(true);
    await fetchAccounts();
  };

  const handleSend = async () => {
    if (!selectedAccount) { message.warning('请先选择账号'); return; }
    if (!sendNote) return;
    setSending(true);
    try {
      const res = await request.post(`/api/notes/${sendNote.id}/publish`, { accountId: selectedAccount });
      if (res.data.code === 200) {
        message.success(res.data.message);
        setSendOpen(false);
      } else {
        message.error(res.data.message);
      }
    } finally {
      setSending(false);
    }
  };

  const columns: TableColumnsType<RedBookNote> = [
    {
      title: '封面',
      dataIndex: 'imageUrl',
      width: 130,
      fixed: 'left',
      render: (raw: string) => {
        const urls = parseImageUrls(raw);
        if (!urls.length) return '—';
        return (
          <Image.PreviewGroup>
            <Space size={4} wrap>
              {urls.map((url, i) => (
                <Image key={i} src={url} width={56} height={56} style={{ objectFit: 'cover', borderRadius: 4 }} />
              ))}
            </Space>
          </Image.PreviewGroup>
        );
      },
    },
    {
      title: '博主',
      dataIndex: 'nickname',
      width: 100,
      render: (v: string) => <Text strong>{v || '—'}</Text>,
    },
    {
      title: '标题',
      dataIndex: 'title',
      width: 160,
      ellipsis: true,
      render: (v: string, row) => (
        <Link href={row.noteUrl} target="_blank" ellipsis style={{ maxWidth: 150 }}>
          {v || '—'}
        </Link>
      ),
    },
    {
      title: '原文案',
      dataIndex: 'desc',
      width: 180,
      ellipsis: true,
      render: (v: string) => (
        <Tooltip title={v} placement="topLeft">
          <Text type="secondary" style={{ fontSize: 12 }}>{v || '—'}</Text>
        </Tooltip>
      ),
    },
    {
      title: '互动',
      width: 130,
      render: (_: unknown, row: RedBookNote) => (
        <Space size={4} wrap>
          <Tag color="red">赞 {row.likedCount}</Tag>
          <Tag color="gold">藏 {row.collectedCount}</Tag>
          <Tag color="blue">评 {row.commentCount}</Tag>
          <Tag color="green">转 {row.shareCount}</Tag>
        </Space>
      ),
    },
    {
      title: '二创图片',
      dataIndex: 'gImage',
      width: 150,
      render: (v: string) => {
        const urls = extractUrls(v);
        if (!urls.length) return <Text type="secondary">—</Text>;
        return (
          <Image.PreviewGroup>
            <Space size={4} wrap>
              {urls.map((url, i) => (
                <Image key={i} src={url} width={36} height={36} style={{ objectFit: 'cover', borderRadius: 4 }} />
              ))}
            </Space>
          </Image.PreviewGroup>
        );
      },
    },
    {
      title: '改写文案',
      dataIndex: 'gxWenan',
      width: 180,
      ellipsis: true,
      render: (v: string) => (
        <Tooltip title={v} placement="topLeft">
          <Text style={{ fontSize: 12 }}>{v || '—'}</Text>
        </Tooltip>
      ),
    },
    {
      title: '文案分析',
      dataIndex: 'fxWenan',
      width: 180,
      ellipsis: true,
      render: (v: string) => (
        <Tooltip title={v} placement="topLeft">
          <Text type="secondary" style={{ fontSize: 12 }}>{v || '—'}</Text>
        </Tooltip>
      ),
    },
    {
      title: '创建时间',
      dataIndex: 'createTime',
      width: 110,
      render: (v: string) => <Text type="secondary" style={{ fontSize: 12 }}>{v || '—'}</Text>,
    },
    {
      title: '操作',
      width: 120,
      fixed: 'right',
      render: (_: unknown, row: RedBookNote) => (
        <Space>
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(row)}>编辑</Button>
          <Button size="small" type="primary" icon={<SendOutlined />} onClick={() => openSend(row)}>发送</Button>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>笔记数据</h2>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
          新建笔记
        </Button>
      </div>
      <Card>
        <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
          <Search
            placeholder="搜索标题 / 博主 / 文案"
            allowClear
            style={{ width: 280 }}
            prefix={<SearchOutlined />}
            onSearch={(v) => { setKeyword(v); setPage(1); fetchNotes(1, v); }}
          />
          <Button icon={<ReloadOutlined />} onClick={() => fetchNotes()}>刷新</Button>
          <Text type="secondary" style={{ lineHeight: '32px' }}>共 {total} 条</Text>
        </div>

        <Table
          rowKey="id"
          columns={columns}
          dataSource={notes}
          loading={loading}
          scroll={{ x: 1400 }}
          locale={{ emptyText: <Empty description="暂无数据，请先触发工作流采集" /> }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: false,
            showTotal: (t) => `共 ${t} 条`,
            onChange: (p) => { setPage(p); fetchNotes(p); },
          }}
        />
      </Card>

      {/* ── 编辑弹窗 ── */}
      <Modal
        title={`编辑笔记 — ${editNote?.title || ''}`}
        open={editOpen}
        onOk={handleEditSave}
        onCancel={() => setEditOpen(false)}
        okText="保存"
        cancelText="取消"
        confirmLoading={editSaving}
        width={960}
        destroyOnHidden
      >
        <Form form={editForm} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item label="标题" name="title" rules={[{ required: true, message: '标题不能为空' }]}>
            <Input />
          </Form.Item>

          <Form.Item label="改写文案" name="gxWenan">
            <Input.TextArea rows={4} placeholder="改写后的文案内容" />
          </Form.Item>
          <Button
            icon={<ThunderboltOutlined />}
            loading={rewriting}
            onClick={handleRewrite}
            style={{ marginTop: -8, marginBottom: 16, width: '100%' }}
          >
            智能改写
          </Button>

          <Form.Item
            label="默认画图 Prompt"
            name="prompt"
            tooltip="Coze 工作流推送的全局画图提示词，添加新图片时会自动填入"
          >
            <Input.TextArea rows={2} placeholder="由 Coze 工作流生成的画图提示词，也可手动编辑" />
          </Form.Item>

          <Form.Item label="二创图片">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {gImages.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    border: '1px solid #e8e8e8',
                    borderRadius: 8,
                    padding: 12,
                    background: '#fafafa',
                  }}
                >
                  {/* 序号 */}
                  <div style={{ fontSize: 12, color: '#aaa', marginBottom: 8 }}>图片 {idx + 1}</div>

                  <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                    {/* 左侧：上=图片提示词 / 下=视频提示词 */}
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div>
                        <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>图片提示词</div>
                        <Input.TextArea
                          value={item.prompt}
                          rows={3}
                          placeholder="生成图片用，可被「图片反推文字」自动填回"
                          onChange={e => updateItem(idx, 'prompt', e.target.value)}
                        />
                      </div>
                      <div>
                        <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>视频提示词</div>
                        <Input.TextArea
                          value={item.videoPrompt || ''}
                          rows={3}
                          placeholder="图生视频/文生视频的动作描述，例如：镜头慢慢拉近 / 人物转头微笑"
                          onChange={e => updateItem(idx, 'videoPrompt', e.target.value)}
                        />
                      </div>
                    </div>

                    {/* 中间：图片 */}
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ fontSize: 12, color: '#666' }}>图片地址</div>
                      <Input
                        value={item.url}
                        placeholder="图片 URL"
                        onChange={e => updateItem(idx, 'url', e.target.value)}
                      />
                      {item.url ? (
                        <div style={{ border: '1px solid #e8e8e8', borderRadius: 4, overflow: 'hidden', background: '#fff', textAlign: 'center', padding: 4 }}>
                          <Image
                            src={item.url}
                            style={{ maxHeight: 120, objectFit: 'contain' }}
                            fallback="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
                          />
                        </div>
                      ) : (
                        <div style={{
                          height: 80, border: '1px dashed #d9d9d9', borderRadius: 4,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          color: '#bbb', fontSize: 12,
                        }}>
                          暂无图片
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        {reversingIdx === idx ? (
                          <Button size="small" disabled icon={<Spin size="small" />}>反推中...</Button>
                        ) : (
                          <Tooltip title="用多模态 LLM 反推这张图的提示词，写到「图片 1」的提示词">
                            <Button
                              size="small"
                              icon={<SearchOutlined />}
                              onClick={() => handleReverse(idx)}
                              disabled={!item.url.trim()}
                            >
                              反推文字
                            </Button>
                          </Tooltip>
                        )}
                        {generatingIdx === idx ? (
                          <Button size="small" disabled icon={<Spin size="small" />}>生成中...</Button>
                        ) : (
                          <Button
                            size="small"
                            type="primary"
                            ghost
                            icon={<BgColorsOutlined />}
                            onClick={() => handleGenerate(idx)}
                            disabled={!item.prompt.trim()}
                          >
                            生成图片
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* 右侧：视频 */}
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ fontSize: 12, color: '#666' }}>视频地址</div>
                      <Input
                        value={item.videoUrl || ''}
                        placeholder="视频 URL（自动生成或手动填写）"
                        onChange={e => updateItem(idx, 'videoUrl', e.target.value)}
                      />
                      {item.videoUrl ? (
                        <div style={{ border: '1px solid #e8e8e8', borderRadius: 4, overflow: 'hidden', background: '#000', textAlign: 'center' }}>
                          <video
                            src={item.videoUrl}
                            controls
                            style={{ width: '100%', maxHeight: 130, display: 'block' }}
                          />
                        </div>
                      ) : (
                        <div style={{
                          height: 80, border: '1px dashed #d9d9d9', borderRadius: 4,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          color: '#bbb', fontSize: 12,
                        }}>
                          暂无视频
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        {videoIdx === idx ? (
                          <Button size="small" disabled icon={<Spin size="small" />}>生成中...</Button>
                        ) : (
                          <Tooltip title="用默认视频模型（如豆包 Seedance / 百炼 wan）生成视频。如填了图片地址则做图生视频，否则文生视频。">
                            <Button
                              size="small"
                              type="primary"
                              ghost
                              icon={<VideoCameraOutlined />}
                              onClick={() => handleGenerateVideo(idx)}
                              disabled={!(item.videoPrompt?.trim() || item.prompt?.trim())}
                            >
                              生成视频
                            </Button>
                          </Tooltip>
                        )}
                        <Popconfirm title="确认删除此图片？" onConfirm={() => removeItem(idx)}>
                          <Button danger size="small" icon={<DeleteOutlined />} />
                        </Popconfirm>
                      </div>
                    </div>
                  </div>

                  {/* 底部：语音转换 行 */}
                  <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px dashed #e8e8e8' }}>
                    <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>
                      🔊 语音文本（音色在「模型管理 → 语音」里统一设置）
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                      <Input.TextArea
                        value={item.audioText || ''}
                        rows={2}
                        placeholder="例：今天给大家推荐一家京都的小众咖啡馆..."
                        onChange={(e) => updateItem(idx, 'audioText', e.target.value)}
                        style={{ flex: 1 }}
                      />
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 240, flex: 1 }}>
                        <Input
                          value={item.audioUrl || ''}
                          placeholder="音频 URL"
                          size="small"
                          onChange={(e) => updateItem(idx, 'audioUrl', e.target.value)}
                        />
                        {item.audioUrl ? (
                          <audio src={item.audioUrl} controls style={{ width: '100%', height: 32 }} />
                        ) : (
                          <div style={{
                            height: 32, border: '1px dashed #d9d9d9', borderRadius: 4,
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            color: '#bbb', fontSize: 11,
                          }}>
                            暂无音频
                          </div>
                        )}
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          {audioIdx === idx ? (
                            <Button size="small" disabled icon={<Spin size="small" />}>合成中...</Button>
                          ) : (
                            <Button
                              size="small"
                              type="primary"
                              ghost
                              onClick={() => handleGenerateAudio(idx)}
                              disabled={!(item.audioText || '').trim()}
                            >
                              生成语音
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}

              <Button
                type="dashed"
                icon={<PlusOutlined />}
                onClick={addItem}
                style={{ width: '100%' }}
              >
                添加图片
              </Button>
            </div>
          </Form.Item>

          {/* ── 合成 MP4 ── */}
          <div style={{
            marginTop: 12,
            padding: 12,
            background: '#f0f7ff',
            border: '1px solid #d6e8ff',
            borderRadius: 8,
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>🎬 合成单条笔记成片</div>
                <div style={{ fontSize: 11, color: '#666', marginTop: 4 }}>
                  按顺序把每个分镜的 视频/图片 + 音频 拼成一条 MP4。视频段会与音频同步对齐。
                </div>
              </div>
              <Button
                type="primary"
                icon={<VideoCameraOutlined />}
                loading={composing}
                onClick={handleCompose}
                disabled={gImages.length === 0}
              >
                {composing ? '合成中...（最多 5 分钟）' : '合成 MP4'}
              </Button>
            </div>
            {composedMp4 && (
              <div style={{ marginTop: 12 }}>
                <video
                  src={composedMp4}
                  controls
                  style={{ width: '100%', maxHeight: 360, background: '#000', borderRadius: 4 }}
                />
                <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Button size="small" icon={<SendOutlined />} onClick={() => window.open(composedMp4, '_blank')}>
                    下载 MP4
                  </Button>
                  <Text copyable={{ text: composedMp4 }} style={{ fontSize: 11 }}>复制链接</Text>
                </div>
              </div>
            )}
          </div>
        </Form>
      </Modal>

      {/* ── 发送弹窗 ── */}
      <Modal
        title="选择发送账号"
        open={sendOpen}
        onOk={handleSend}
        onCancel={() => setSendOpen(false)}
        okText="确认发送"
        cancelText="取消"
        confirmLoading={sending}
        okButtonProps={{ disabled: !selectedAccount }}
        destroyOnHidden
      >
        {sendNote && (
          <div style={{ marginBottom: 16, padding: '8px 12px', background: '#f5f5f5', borderRadius: 6 }}>
            <Text strong>{sendNote.title || '（无标题）'}</Text>
            <br />
            <Text type="secondary" style={{ fontSize: 12 }}>博主：{sendNote.nickname}</Text>
          </div>
        )}

        {accounts.length === 0 ? (
          <Empty description="暂无账号，请先在「账号管理」中添加账号" />
        ) : (
          <Radio.Group
            value={selectedAccount}
            onChange={(e) => setSelectedAccount(e.target.value)}
            style={{ width: '100%' }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {accounts.map(acc => (
                <Radio
                  key={acc.id}
                  value={acc.id}
                  disabled={acc.status !== 'active'}
                  style={{
                    padding: '10px 12px',
                    border: '1px solid #e8e8e8',
                    borderRadius: 8,
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <Space>
                    <Avatar
                      src={acc.avatar || undefined}
                      icon={!acc.avatar ? <UserOutlined /> : undefined}
                      size="small"
                    />
                    <Text strong>{acc.name}</Text>
                    <Tag color="blue">{acc.platform}</Tag>
                    {acc.status !== 'active' && <Tag color="default">未激活</Tag>}
                  </Space>
                </Radio>
              ))}
            </div>
          </Radio.Group>
        )}
      </Modal>
    </div>
  );
}
