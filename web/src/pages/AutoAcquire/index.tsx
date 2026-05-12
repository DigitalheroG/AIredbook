import { useEffect, useRef, useState } from 'react';
import {
  Card, Button, Select, Input, InputNumber, Form,
  Space, message, Alert, Spin, Progress, Typography, Tag, List,
} from 'antd';
import { PlayCircleOutlined, StopOutlined, LinkOutlined } from '@ant-design/icons';
import request from '../../api/request';

const { TextArea } = Input;
const { Text } = Typography;

interface Account { id: number; name: string; platform: string; cookies: string; }
interface TaskLog { time: string; text: string; level: 'info' | 'success' | 'error' | 'warn'; }
interface CommentedNote { url: string; title: string; time: string; }

const LOG_COLOR: Record<string, string> = {
  error: '#ff4d4f', warn: '#fa8c16', success: '#52c41a', info: '#d4d4d4',
};

const STORAGE_KEY = 'auto_acquire_taskId';

export default function AutoAcquirePage() {
  const [form] = Form.useForm();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [taskId, setTaskId] = useState('');
  const [taskStatus, setTaskStatus] = useState<'idle' | 'running' | 'stopped' | 'done' | 'error'>('idle');
  const [logs, setLogs] = useState<TaskLog[]>([]);
  const [commentedNotes, setCommentedNotes] = useState<CommentedNote[]>([]);
  const [processed, setProcessed] = useState(0);
  const [total, setTotal] = useState(0);
  const [starting, setStarting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const logBoxRef = useRef<HTMLDivElement>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    request.get('/api/accounts').then(r => {
      if (r.data.code === 200) setAccounts(r.data.data);
    }).catch(() => {});

    // 恢复上次任务
    const savedId = localStorage.getItem(STORAGE_KEY);
    if (savedId) {
      setTaskId(savedId);
      startPoll(savedId);
    }

    return () => stopPoll();
  }, []);

  const stopPoll = () => {
    if (pollTimer.current) { clearInterval(pollTimer.current); pollTimer.current = null; }
  };

  const startPoll = (id: string) => {
    stopPoll();
    pollTimer.current = setInterval(async () => {
      try {
        const r = await request.get(`/api/auto-acquire/status/${id}`);
        if (r.data.code !== 200) return;
        const d = r.data.data;
        setLogs(d.logs || []);
        setProcessed(d.processed || 0);
        setTotal(d.total || 0);
        setTaskStatus(d.status || 'idle');
        if (d.commentedNotes?.length > 0) setCommentedNotes(d.commentedNotes);
        // 自动滚动
        if (logBoxRef.current) logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
        // 结束时停止轮询并清除存储
        if (['done', 'stopped', 'error', 'expired'].includes(d.status)) {
          stopPoll();
          if (d.status === 'expired') localStorage.removeItem(STORAGE_KEY);
        }
      } catch { /* ignore */ }
    }, 2000);
  };

  const handleStart = async () => {
    const values = await form.validateFields();
    setStarting(true);
    setLogs([]);
    setCommentedNotes([]);
    setProcessed(0);
    try {
      const r = await request.post('/api/auto-acquire/start', {
        accountId: values.accountId,
        keywords: values.keywords,
        replyText: values.replyText,
        maxPosts: values.maxPosts,
        intervalSec: values.intervalSec,
      });
      if (r.data.code === 200) {
        const id = r.data.data.taskId;
        setTaskId(id);
        localStorage.setItem(STORAGE_KEY, id);
        setTaskStatus('running');
        setTotal(values.maxPosts);
        message.success('自动获客任务已启动');
        startPoll(id);
      } else {
        message.error(r.data.message);
      }
    } catch {
      message.error('启动失败，请重试');
    } finally {
      setStarting(false);
    }
  };

  const handleStop = async () => {
    if (!taskId) return;
    setStopping(true);
    try {
      await request.post(`/api/auto-acquire/stop/${taskId}`);
      message.info('已发送停止指令');
      stopPoll();
      setTaskStatus('stopped');
      localStorage.removeItem(STORAGE_KEY);
    } finally {
      setStopping(false);
    }
  };

  const isRunning = taskStatus === 'running';

  return (
    <div>
      <h2 style={{ marginBottom: 16 }}>自动获客</h2>

      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="自动评论获客"
        description="选择已登录的账号，输入关键词，系统将自动搜索对应笔记并发表评论，实现精准获客。请合理设置间隔时间，避免触发平台风控。"
      />

      <Card title="任务配置" style={{ marginBottom: 16 }}>
        <Form
          form={form}
          layout="vertical"
          initialValues={{ maxPosts: 10, intervalSec: 20 }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 24px' }}>
            <Form.Item label="选择账号" name="accountId" rules={[{ required: true, message: '请选择账号' }]}>
              <Select
                placeholder="选择已登录的小红书账号"
                disabled={isRunning}
                options={accounts
                  .filter(a => a.cookies)
                  .map(a => ({ label: `${a.name}（${a.platform}）`, value: a.id }))}
              />
            </Form.Item>
            <Form.Item label="搜索关键词（多个用逗号分隔）" name="keywords" rules={[{ required: true, message: '请输入关键词' }]}>
              <Input placeholder="例如：编程副业,Python教程" disabled={isRunning} />
            </Form.Item>
          </div>

          <Form.Item label="评论内容" name="replyText" rules={[{ required: true, message: '请输入评论内容' }]}>
            <TextArea
              rows={3}
              placeholder="输入要发布的评论内容，建议自然、有价值，避免广告感过强"
              disabled={isRunning}
            />
          </Form.Item>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 24px' }}>
            <Form.Item label="最多评论篇数" name="maxPosts">
              <InputNumber min={1} max={50} style={{ width: '100%' }} disabled={isRunning} />
            </Form.Item>
            <Form.Item label="每次间隔（秒）" name="intervalSec">
              <InputNumber min={10} max={120} style={{ width: '100%' }} disabled={isRunning} />
            </Form.Item>
          </div>

          <Space>
            <Button
              type="primary"
              icon={<PlayCircleOutlined />}
              loading={starting}
              disabled={isRunning}
              onClick={handleStart}
            >
              开始获客
            </Button>
            <Button
              danger
              icon={<StopOutlined />}
              loading={stopping}
              disabled={!isRunning}
              onClick={handleStop}
            >
              停止
            </Button>
            {taskStatus !== 'idle' && (
              <Tag color={
                taskStatus === 'running' ? 'processing' :
                taskStatus === 'done' ? 'success' :
                taskStatus === 'error' ? 'error' : 'default'
              }>
                {taskStatus === 'running' ? '运行中' :
                 taskStatus === 'done' ? '已完成' :
                 taskStatus === 'error' ? '出错' : '已停止'}
              </Tag>
            )}
          </Space>
        </Form>
      </Card>

      {/* 进度 */}
      {(isRunning || taskStatus === 'done') && total > 0 && (
        <Card style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Text>评论进度：</Text>
            <Progress
              percent={Math.round((processed / total) * 100)}
              format={() => `${processed} / ${total}`}
              style={{ flex: 1 }}
              status={isRunning ? 'active' : taskStatus === 'done' ? 'success' : 'exception'}
            />
          </div>
        </Card>
      )}

      {/* 已评论笔记列表 */}
      {commentedNotes.length > 0 && (
        <Card
          title={<Space><LinkOutlined /><span>已评论笔记记录</span><Tag color="green">{commentedNotes.length} 篇</Tag></Space>}
          style={{ marginBottom: 16 }}
        >
          <List
            size="small"
            dataSource={commentedNotes}
            renderItem={note => (
              <List.Item>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                  <Text type="secondary" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{note.time}</Text>
                  <a href={note.url} target="_blank" rel="noreferrer" style={{ flex: 1, fontSize: 13 }}>
                    {note.title || note.url}
                  </a>
                </div>
              </List.Item>
            )}
            style={{ maxHeight: 260, overflowY: 'auto' }}
          />
        </Card>
      )}

      {/* 实时日志 */}
      {(isRunning || logs.length > 0) && (
        <Card title="运行日志">
          <div
            ref={logBoxRef}
            style={{
              height: 300,
              overflowY: 'auto',
              background: '#1e1e1e',
              borderRadius: 6,
              padding: '10px 14px',
              fontFamily: 'monospace',
              fontSize: 12,
            }}
          >
            {logs.length === 0 && isRunning && (
              <div style={{ color: '#888', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Spin size="small" /><span>等待日志...</span>
              </div>
            )}
            {logs.map((log, i) => (
              <div key={i} style={{ marginBottom: 2, lineHeight: '20px' }}>
                <span style={{ color: '#555', marginRight: 8 }}>{log.time}</span>
                <span style={{ color: LOG_COLOR[log.level] || '#d4d4d4' }}>{log.text}</span>
              </div>
            ))}
            {isRunning && logs.length > 0 && (
              <div style={{ color: '#555', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Spin size="small" /><span>运行中...</span>
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
