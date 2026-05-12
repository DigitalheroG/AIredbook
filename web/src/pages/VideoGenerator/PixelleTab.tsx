import { useEffect, useRef, useState } from 'react';
import {
  Card,
  Form,
  Input,
  InputNumber,
  Select,
  Button,
  Space,
  Progress,
  Alert,
  message,
  Tag,
  Typography,
  Tooltip,
} from 'antd';
import {
  ThunderboltOutlined,
  StopOutlined,
  PlayCircleOutlined,
  DownloadOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import request from '../../api/request';

const { Text, Paragraph } = Typography;
const { TextArea } = Input;

const BASE_URL_KEY = 'pixelle:baseUrl';

interface TaskInfo {
  task_id?: string;
  status?: string;
  progress?: number;
  message?: string;
  video_url?: string;
  duration?: number;
  file_size?: number;
  error?: string;
}

const STATUS_COLOR: Record<string, string> = {
  pending: 'default',
  queued: 'blue',
  running: 'processing',
  processing: 'processing',
  success: 'success',
  done: 'success',
  completed: 'success',
  failed: 'error',
  error: 'error',
  cancelled: 'warning',
};

export default function PixelleTab() {
  const [form] = Form.useForm();
  const [submitting, setSubmitting] = useState(false);
  const [task, setTask] = useState<TaskInfo | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [baseUrl, setBaseUrl] = useState<string>(() => localStorage.getItem(BASE_URL_KEY) || '');
  const pollTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pollTimer.current) window.clearInterval(pollTimer.current);
    };
  }, []);

  const params = baseUrl ? { base_url: baseUrl } : undefined;

  const handleGenerate = async () => {
    const v = await form.validateFields();
    setSubmitting(true);
    setTask({ status: 'queued', message: '已提交，等待 Pixelle 处理...' });
    try {
      const r = await request.post(
        '/api/pixelle/generate/async',
        {
          text: v.text,
          title: v.title || undefined,
          mode: v.mode || 'normal',
          n_scenes: v.n_scenes || 5,
        },
        { params, timeout: 30000 },
      );
      const tid = (r.data as any)?.task_id || (r.data as any)?.data?.task_id;
      if (!tid) {
        message.error('未收到 task_id，检查 Pixelle 服务是否正常');
        setTask({ status: 'failed', message: JSON.stringify(r.data).slice(0, 300) });
        return;
      }
      setTask({ task_id: tid, status: 'queued', message: `已提交，task_id=${tid}` });
      startPolling(tid);
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      message.error(err.response?.data?.message || '提交失败');
      setTask({ status: 'failed', message: err.response?.data?.message });
    } finally {
      setSubmitting(false);
    }
  };

  const startPolling = (taskId: string) => {
    if (pollTimer.current) window.clearInterval(pollTimer.current);
    pollTimer.current = window.setInterval(async () => {
      try {
        const r = await request.get(`/api/pixelle/tasks/${encodeURIComponent(taskId)}`, { params });
        const data = (r.data as any)?.data || r.data;
        const status = (data?.status || '').toLowerCase();
        setTask({
          task_id: taskId,
          status,
          progress: data?.progress,
          message: data?.message,
          video_url: data?.video_url,
          duration: data?.duration,
          file_size: data?.file_size,
          error: data?.error,
        });
        if (['success', 'done', 'completed', 'failed', 'error', 'cancelled'].includes(status)) {
          if (pollTimer.current) window.clearInterval(pollTimer.current);
          if (status === 'success' || status === 'done' || status === 'completed') {
            message.success('视频已生成');
          } else if (status === 'failed' || status === 'error') {
            message.error('生成失败：' + (data?.error || data?.message || '未知'));
          }
        }
      } catch (e) {
        // 轮询请求失败不停掉 timer，下一轮再试；只有 ECONNREFUSED 累计多次才停
      }
    }, 3000);
  };

  const handleCancel = async () => {
    if (!task?.task_id) return;
    try {
      await request.delete(`/api/pixelle/tasks/${encodeURIComponent(task.task_id)}`, { params });
      if (pollTimer.current) window.clearInterval(pollTimer.current);
      setTask({ ...task, status: 'cancelled' });
      message.info('已取消');
    } catch {
      message.error('取消失败');
    }
  };

  const saveBaseUrl = (v: string) => {
    setBaseUrl(v);
    if (v) localStorage.setItem(BASE_URL_KEY, v);
    else localStorage.removeItem(BASE_URL_KEY);
    setShowSettings(false);
    message.success('已保存');
  };

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', padding: '16px 0' }}>
      <Card
        title="⚡ 一句话生视频 (Pixelle-Video)"
        extra={
          <Space>
            <Tooltip title="配置 Pixelle 服务地址">
              <Button icon={<SettingOutlined />} onClick={() => setShowSettings(!showSettings)}>
                {baseUrl || '默认（localhost:8000）'}
              </Button>
            </Tooltip>
          </Space>
        }
      >
        {showSettings && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="Pixelle 服务地址"
            description={
              <div>
                <Input
                  placeholder="http://your-pixelle-host:8000"
                  defaultValue={baseUrl}
                  onPressEnter={(e) => saveBaseUrl((e.target as HTMLInputElement).value.trim())}
                  style={{ marginTop: 4 }}
                  suffix={
                    <Button
                      size="small"
                      type="link"
                      onClick={(e) => {
                        const inp = (e.currentTarget.parentElement?.parentElement?.firstChild as HTMLInputElement);
                        saveBaseUrl((inp?.value || '').trim());
                      }}
                    >
                      保存
                    </Button>
                  }
                />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  留空 = 用后端默认 <code>http://localhost:8000</code>。Pixelle 是开源编排服务，需要你自部署，
                  <a href="https://aidc-ai.github.io/Pixelle-Video/zh" target="_blank" rel="noreferrer">
                    文档
                  </a>
                  。
                </Text>
              </div>
            }
          />
        )}

        <Form
          form={form}
          layout="vertical"
          initialValues={{ mode: 'normal', n_scenes: 5 }}
          disabled={submitting || (task && task.status && ['queued', 'running', 'processing'].includes(task.status)) || false}
        >
          <Form.Item
            label="一句话描述（视频内容）"
            name="text"
            rules={[{ required: true, message: '请填一句话视频脚本' }]}
          >
            <TextArea
              rows={3}
              placeholder="例：一个旅行博主在京都岚山竹林漫步，秋天枫叶落下，介绍当地三家小众咖啡馆"
              maxLength={500}
              showCount
            />
          </Form.Item>

          <Space.Compact block>
            <Form.Item label="标题（可选）" name="title" style={{ flex: 2, marginRight: 12 }}>
              <Input placeholder="为视频起个标题" />
            </Form.Item>
            <Form.Item label="分镜数" name="n_scenes" style={{ flex: 1, marginRight: 12 }}>
              <InputNumber min={1} max={20} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item label="模式" name="mode" style={{ flex: 1 }}>
              <Select
                options={[
                  { label: '常规 normal', value: 'normal' },
                  { label: '快速 fast', value: 'fast' },
                  { label: '高质 quality', value: 'quality' },
                ]}
              />
            </Form.Item>
          </Space.Compact>

          <Form.Item>
            <Space>
              <Button
                type="primary"
                size="large"
                icon={<ThunderboltOutlined />}
                onClick={handleGenerate}
                loading={submitting}
              >
                生成视频
              </Button>
              {task?.task_id && (task.status === 'queued' || task.status === 'running' || task.status === 'processing') && (
                <Button danger icon={<StopOutlined />} onClick={handleCancel}>
                  取消
                </Button>
              )}
            </Space>
          </Form.Item>
        </Form>

        {task && (
          <Card size="small" style={{ marginTop: 16, background: '#fafafa' }}>
            <Space direction="vertical" style={{ width: '100%' }}>
              <Space>
                <Text strong>任务状态:</Text>
                <Tag color={STATUS_COLOR[task.status || ''] || 'default'}>{task.status || '—'}</Tag>
                {task.task_id && <Text code style={{ fontSize: 11 }}>{task.task_id}</Text>}
              </Space>

              {typeof task.progress === 'number' && (
                <Progress percent={Math.round(task.progress)} status={task.status === 'failed' ? 'exception' : 'active'} />
              )}

              {task.message && (
                <Paragraph type="secondary" style={{ marginBottom: 0, fontSize: 12 }}>
                  {task.message}
                </Paragraph>
              )}

              {task.error && (
                <Alert type="error" showIcon message={task.error} />
              )}

              {task.video_url && (
                <div style={{ marginTop: 12 }}>
                  <video
                    src={task.video_url}
                    controls
                    style={{ width: '100%', maxHeight: 480, background: '#000', borderRadius: 6 }}
                  />
                  <div style={{ marginTop: 8 }}>
                    <Space>
                      <Tag color="blue">
                        <PlayCircleOutlined /> {task.duration?.toFixed?.(1) || '?'}s
                      </Tag>
                      {task.file_size && (
                        <Tag>{(task.file_size / 1024 / 1024).toFixed(1)} MB</Tag>
                      )}
                      <Button
                        size="small"
                        icon={<DownloadOutlined />}
                        onClick={() => window.open(task.video_url!, '_blank')}
                      >
                        下载
                      </Button>
                      <Text copyable={{ text: task.video_url }} style={{ fontSize: 12 }}>
                        复制链接
                      </Text>
                    </Space>
                  </div>
                </div>
              )}
            </Space>
          </Card>
        )}

        <Alert
          type="info"
          style={{ marginTop: 16 }}
          message="使用提示"
          description={
            <ul style={{ marginBottom: 0, paddingLeft: 20 }}>
              <li>该功能需要部署 Pixelle-Video 服务（FastAPI on :8000），无需 GPU 也能跑（用云 LLM + RunningHub 云配图）</li>
              <li>生成耗时通常 1-5 分钟，分镜越多越慢；可以切到别的页面，回来还能看到任务状态</li>
              <li>右上角 设置 配置 Pixelle 服务地址（默认 <code>http://localhost:8000</code>）</li>
            </ul>
          }
        />
      </Card>
    </div>
  );
}
