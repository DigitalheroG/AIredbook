import { useEffect, useRef, useState } from 'react';
import {
  Card, Button, Select, Input, Form, Space,
  message, Alert, Spin, Typography, Tag, Checkbox, Avatar,
  List, Divider, Progress,
} from 'antd';
import { InboxOutlined, SendOutlined, StopOutlined, UserOutlined } from '@ant-design/icons';
import request from '../../api/request';

const { TextArea } = Input;
const { Text } = Typography;

interface Account { id: number; name: string; platform: string; cookies: string; }
interface TaskLog { time: string; text: string; level: 'info' | 'success' | 'error' | 'warn'; }
interface ConversationItem { id: string; name: string; avatar: string; lastMessage: string; userId: string; }

type Phase = 'idle' | 'fetching' | 'ready' | 'sending' | 'done' | 'stopped' | 'error' | 'expired';

const LOG_COLOR: Record<string, string> = {
  error: '#ff4d4f', warn: '#fa8c16', success: '#52c41a', info: '#d4d4d4',
};

export default function ReplyCommentsPage() {
  const [form] = Form.useForm();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [taskId, setTaskId] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [logs, setLogs] = useState<TaskLog[]>([]);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [processed, setProcessed] = useState(0);
  const [total, setTotal] = useState(0);
  const [fetching, setFetching] = useState(false);
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const logBoxRef = useRef<HTMLDivElement>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    request.get('/api/accounts').then(r => {
      if (r.data.code === 200) setAccounts(r.data.data);
    }).catch(() => {});
    return () => stopPoll();
  }, []);

  const stopPoll = () => {
    if (pollTimer.current) { clearInterval(pollTimer.current); pollTimer.current = null; }
  };

  const startPoll = (id: string) => {
    stopPoll();
    pollTimer.current = setInterval(async () => {
      try {
        const r = await request.get(`/api/reply-comments/status/${id}`);
        if (r.data.code !== 200) return;
        const d = r.data.data;
        setLogs(d.logs || []);
        setPhase(d.phase || 'idle');
        if (d.conversations?.length > 0) {
          setConversations(d.conversations);
          setSelectedIds(d.conversations.map((c: ConversationItem) => c.id));
        }
        setProcessed(d.processed || 0);
        setTotal(d.total || 0);
        if (logBoxRef.current) logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
        if (['ready', 'done', 'stopped', 'error', 'expired'].includes(d.phase)) stopPoll();
      } catch { /* ignore */ }
    }, 2000);
  };

  const handleFetchInbox = async () => {
    const accountId = form.getFieldValue('accountId');
    if (!accountId) { message.warning('请先选择账号'); return; }
    setFetching(true);
    setLogs([]);
    setConversations([]);
    setSelectedIds([]);
    setPhase('fetching');
    try {
      const r = await request.post('/api/reply-comments/fetch', { accountId });
      if (r.data.code === 200) {
        const id = r.data.data.taskId;
        setTaskId(id);
        message.info('开始获取私信列表...');
        startPoll(id);
      } else {
        message.error(r.data.message);
        setPhase('idle');
      }
    } catch {
      message.error('请求失败，请重试');
      setPhase('idle');
    } finally {
      setFetching(false);
    }
  };

  const handleSend = async () => {
    const msgText = form.getFieldValue('message');
    if (!msgText?.trim()) { message.warning('请输入要发送的消息内容'); return; }
    if (selectedIds.length === 0) { message.warning('请至少选择一个会话'); return; }
    setSending(true);
    try {
      const r = await request.post('/api/reply-comments/send', {
        taskId,
        message: msgText,
        selectedIds,
      });
      if (r.data.code === 200) {
        message.success('开始发送私信...');
        setPhase('sending');
        setTotal(selectedIds.length);
        setProcessed(0);
        startPoll(taskId);
      } else {
        message.error(r.data.message);
      }
    } catch {
      message.error('发送请求失败，请重试');
    } finally {
      setSending(false);
    }
  };

  const handleStop = async () => {
    if (!taskId) return;
    setStopping(true);
    try {
      await request.post(`/api/reply-comments/stop/${taskId}`);
      message.info('已发送停止指令');
      stopPoll();
      setPhase('stopped');
    } finally {
      setStopping(false);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const isFetching = phase === 'fetching';
  const isSending = phase === 'sending';
  const isActive = isFetching || isSending;

  return (
    <div>
      <h2 style={{ marginBottom: 16 }}>回复评论（私信发送）</h2>

      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="私信批量发送"
        description="选择已登录账号，获取当前客户的私信会话列表，然后批量向选中客户发送消息。请遵守平台使用规则，合理控制发送频率。"
      />

      <Card title="账号配置" style={{ marginBottom: 16 }}>
        <Form form={form} layout="vertical">
          <Form.Item label="选择账号" name="accountId" rules={[{ required: true, message: '请选择账号' }]}>
            <Select
              placeholder="选择已登录的小红书账号"
              disabled={isActive}
              style={{ maxWidth: 400 }}
              options={accounts
                .filter(a => a.cookies)
                .map(a => ({ label: `${a.name}（${a.platform}）`, value: a.id }))}
            />
          </Form.Item>
          <Button
            type="default"
            icon={<InboxOutlined />}
            loading={fetching}
            disabled={isActive}
            onClick={handleFetchInbox}
          >
            获取私信列表
          </Button>
        </Form>
      </Card>

      {/* 会话列表 */}
      {(phase === 'ready' || phase === 'sending' || phase === 'done' || phase === 'stopped') && (
        <Card
          title={
            <Space>
              <span>私信会话列表</span>
              <Tag color="blue">{conversations.length} 个会话</Tag>
              <Tag color="green">已选 {selectedIds.length} 个</Tag>
            </Space>
          }
          style={{ marginBottom: 16 }}
          extra={
            <Space>
              <Button
                size="small"
                onClick={() => setSelectedIds(conversations.map(c => c.id))}
              >全选</Button>
              <Button size="small" onClick={() => setSelectedIds([])}>取消全选</Button>
            </Space>
          }
        >
          {conversations.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '24px 0', color: '#999' }}>
              <Text type="secondary">未找到私信会话（可能暂无私信或页面结构发生变化）</Text>
            </div>
          ) : (
            <List
              dataSource={conversations}
              renderItem={conv => (
                <List.Item
                  style={{
                    cursor: 'pointer',
                    padding: '8px 12px',
                    borderRadius: 6,
                    background: selectedIds.includes(conv.id) ? '#e6f4ff' : 'transparent',
                    marginBottom: 4,
                  }}
                  onClick={() => toggleSelect(conv.id)}
                >
                  <Space>
                    <Checkbox
                      checked={selectedIds.includes(conv.id)}
                      onChange={() => toggleSelect(conv.id)}
                      onClick={e => e.stopPropagation()}
                    />
                    <Avatar src={conv.avatar} icon={<UserOutlined />} size="small" />
                    <div>
                      <Text strong style={{ fontSize: 13 }}>{conv.name}</Text>
                      {conv.lastMessage && (
                        <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
                          {conv.lastMessage.slice(0, 30)}{conv.lastMessage.length > 30 ? '...' : ''}
                        </Text>
                      )}
                    </div>
                  </Space>
                </List.Item>
              )}
              style={{ maxHeight: 280, overflowY: 'auto' }}
            />
          )}

          <Divider style={{ margin: '12px 0' }} />

          {/* 消息内容 + 发送 */}
          <Form form={form} layout="vertical">
            <Form.Item
              label="发送内容"
              name="message"
              rules={[{ required: true, message: '请输入消息内容' }]}
            >
              <TextArea
                rows={3}
                placeholder="输入要发送给客户的消息内容"
                disabled={isSending}
              />
            </Form.Item>
            <Space>
              <Button
                type="primary"
                icon={<SendOutlined />}
                loading={sending}
                disabled={isSending || selectedIds.length === 0 || phase === 'done'}
                onClick={handleSend}
              >
                批量发送（{selectedIds.length} 个）
              </Button>
              <Button
                danger
                icon={<StopOutlined />}
                loading={stopping}
                disabled={!isSending}
                onClick={handleStop}
              >
                停止
              </Button>
              <Tag color={
                  phase === 'sending' ? 'processing' :
                  phase === 'done' ? 'success' :
                  phase === 'stopped' ? 'default' : 'blue'
                }>
                  {phase === 'sending' ? '发送中' :
                   phase === 'done' ? '发送完成' :
                   phase === 'stopped' ? '已停止' : '就绪'}
                </Tag>
            </Space>
          </Form>
        </Card>
      )}

      {/* 发送进度 */}
      {(isSending || phase === 'done') && total > 0 && (
        <Card style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Text>发送进度：</Text>
            <Progress
              percent={Math.round((processed / total) * 100)}
              format={() => `${processed} / ${total}`}
              style={{ flex: 1 }}
              status={isSending ? 'active' : phase === 'done' ? 'success' : 'exception'}
            />
          </div>
        </Card>
      )}

      {/* 运行日志 */}
      {(isActive || logs.length > 0) && (
        <Card title="运行日志">
          <div
            ref={logBoxRef}
            style={{
              height: 280,
              overflowY: 'auto',
              background: '#1e1e1e',
              borderRadius: 6,
              padding: '10px 14px',
              fontFamily: 'monospace',
              fontSize: 12,
            }}
          >
            {logs.length === 0 && isActive && (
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
            {isActive && logs.length > 0 && (
              <div style={{ color: '#555', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Spin size="small" /><span>{isFetching ? '获取中...' : '发送中...'}</span>
              </div>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
