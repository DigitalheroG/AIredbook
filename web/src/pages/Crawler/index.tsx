import { useEffect, useRef, useState } from 'react';
import {
  Card, Button, Select, Input, InputNumber, Form, Tag, Space,
  Table, Checkbox, Image, message, Alert, Badge, Divider, Spin, Typography, Modal, Switch,
} from 'antd';
import type { TableColumnsType } from 'antd';
import {
  PlayCircleOutlined, StopOutlined, ReloadOutlined,
  SaveOutlined, ClearOutlined, GlobalOutlined,
} from '@ant-design/icons';
import request from '../../api/request';

const { Text, Paragraph } = Typography;
const { TextArea } = Input;

// ── 类型定义 ─────────────────────────────────────────────

interface CrawlerStatus {
  status: 'idle' | 'running' | 'stopping' | 'error';
  platform?: string;
  crawler_type?: string;
  started_at?: string;
  error_message?: string;
}

interface LogEntry {
  id: number;
  timestamp: string;
  level: 'info' | 'warning' | 'error' | 'success' | 'debug';
  message: string;
}

interface DataFile {
  name: string;
  path: string;
  type: string;
  size: number;
  record_count: number;
  created_at: string;
}

// ── 常量 ─────────────────────────────────────────────────

const PLATFORMS = [
  { label: '小红书 (xhs)',  value: 'xhs'    },
  { label: '抖音 (dy)',     value: 'dy'     },
  { label: '快手 (ks)',     value: 'ks'     },
  { label: 'B站 (bili)',    value: 'bili'   },
  { label: '微博 (wb)',     value: 'wb'     },
  { label: '贴吧 (tieba)', value: 'tieba'  },
  { label: '知乎 (zhihu)', value: 'zhihu'  },
];

const CRAWLER_TYPES = [
  { label: '搜索模式（按关键词）', value: 'search'  },
  { label: '详情模式（指定 ID）',  value: 'detail'  },
  { label: '创作者模式',           value: 'creator' },
];

const LOGIN_TYPES = [
  { label: '🍪 Cookie 登录',   value: 'cookie'  },
  { label: '📱 扫码登录 (QR)', value: 'qrcode'  },
];

const LOG_COLORS: Record<string, string> = {
  error:   '#ff4d4f',
  warning: '#fa8c16',
  warn:    '#fa8c16',
  success: '#52c41a',
  ok:      '#52c41a',
  debug:   '#888',
  dbg:     '#888',
  info:    '#d4d4d4',
  data:    '#61dafb',
};

// ── 主组件 ───────────────────────────────────────────────

export default function CrawlerPage() {
  const [form] = Form.useForm();

  // 状态
  const [status, setStatus]           = useState<CrawlerStatus>({ status: 'idle' });
  const [logs, setLogs]               = useState<LogEntry[]>([]);
  const [starting, setStarting]       = useState(false);
  const [stopping, setStopping]       = useState(false);
  const [mcOnline, setMcOnline]       = useState<boolean | null>(null); // null=未检测
  const [accounts, setAccounts]       = useState<{ id: number; name: string; cookies: string; platform: string }[]>([]);

  // 数据文件
  const [files, setFiles]             = useState<DataFile[]>([]);
  const [selectedFile, setSelectedFile] = useState('');
  const [fileData, setFileData]       = useState<Record<string, unknown>[]>([]);
  const [fileLoading, setFileLoading] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<number[]>([]);
  const [saving, setSaving]           = useState(false);

  const logBoxRef    = useRef<HTMLDivElement>(null);
  const pollTimer    = useRef<ReturnType<typeof setInterval> | null>(null);
  const idleCountRef = useRef(0); // 连续 idle 次数，防止翻页间隙误判
  const crawlerType = Form.useWatch('crawler_type', form) || 'search';
  const loginType   = Form.useWatch('login_type',   form) || 'cookie';

  // QR 登录弹框状态
  const [qrVisible,    setQrVisible]    = useState(false);
  const [qrSessionId,  setQrSessionId]  = useState('');
  const [qrImage,      setQrImage]      = useState('');
  const [qrLoading,    setQrLoading]    = useState(false);
  const [qrStatus,     setQrStatus]     = useState<'pending' | 'success' | 'expired' | 'need_verify'>('pending');
  const qrPollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const verifyEnteredRef = useRef(false); // 避免轮询重复重置 verifyStep

  // 验证码状态（两步流程）
  const [verifyStep,    setVerifyStep]    = useState<'phone' | 'code'>('phone');
  const [verifyCode,    setVerifyCode]    = useState('');
  const [verifyPhone,   setVerifyPhone]   = useState('');
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyHint,    setVerifyHint]    = useState('');

  // 代理设置
  const [proxyEnabled,  setProxyEnabled]  = useState(false);
  const [proxyServer,   setProxyServer]   = useState('');
  const [proxyUsername, setProxyUsername] = useState('');
  const [proxyPassword, setProxyPassword] = useState('');
  const [proxySaving,   setProxySaving]   = useState(false);
  const [proxyExpanded, setProxyExpanded] = useState(false);

  // ── 状态轮询 ───────────────────────────────────────────

  const fetchStatus = async () => {
    try {
      const res = await request.get('/api/crawler/status');
      if (res.data.code === 200) {
        setStatus(res.data.data);
        setMcOnline(true);
        return res.data.data as CrawlerStatus;
      }
    } catch {
      setMcOnline(false);
    }
    return null;
  };

  const fetchLogs = async () => {
    try {
      const res = await request.get('/api/crawler/logs', { params: { limit: 300 } });
      if (res.data.code === 200) setLogs(Array.isArray(res.data.data) ? res.data.data : []);
    } catch { /* ignore */ }
  };

  const startPoll = () => {
    stopPoll();
    idleCountRef.current = 0;
    pollTimer.current = setInterval(async () => {
      const s = await fetchStatus();
      await fetchLogs();
      // 自动滚动到底部
      if (logBoxRef.current) {
        logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
      }
      // 连续 3 次 idle 才认为真正结束，防止翻页间隙误判
      if (s && s.status === 'idle') {
        idleCountRef.current += 1;
        if (idleCountRef.current >= 3) {
          stopPoll();
          loadFiles();
        }
      } else {
        idleCountRef.current = 0; // 重新变为 running，重置计数
      }
    }, 1000);
  };

  const stopPoll = () => {
    if (pollTimer.current) { clearInterval(pollTimer.current); pollTimer.current = null; }
  };

  useEffect(() => {
    const init = async () => {
      const s = await fetchStatus();
      await fetchLogs();
      if (s && (s.status === 'running' || s.status === 'stopping')) {
        startPoll();
      }
      // 加载账号列表（用于自动填充 Cookie）
      try {
        const res = await request.get('/api/accounts');
        if (res.data.code === 200) setAccounts(res.data.data);
      } catch { /* ignore */ }
    };
    init();
    return () => { stopPoll(); stopQrPoll(); };
  }, []);

  // ── 开始/停止 ──────────────────────────────────────────

  const handleStart = async () => {
    const values = await form.validateFields();
    setStarting(true);
    setLogs([]);
    try {
      const res = await request.post('/api/crawler/start', {
        platform:      values.platform,
        login_type:    values.login_type,
        crawler_type:  values.crawler_type,
        keywords:      values.keywords,
        specified_ids: values.specified_ids,
        creator_ids:   values.creator_ids,
        start_page:    values.start_page,
        max_count:     values.max_count,
        cookies:       values.cookies,
        headless:      true,
      });
      if (res.data.code === 200) {
        message.success('爬虫已启动');
        await fetchStatus();
        startPoll();
      } else {
        message.error(res.data.message);
      }
    } finally {
      setStarting(false);
    }
  };

  const handleStop = async () => {
    setStopping(true);
    try {
      await request.post('/api/crawler/stop');
      message.info('已发送停止指令');
      await fetchStatus();
    } finally {
      setStopping(false);
    }
  };

  const handleCheckOnline = async () => {
    setMcOnline(null);
    await fetchStatus();
    await fetchLogs();
  };

  // ── 扫码登录（QR 弹框）─────────────────────────────────

  const stopQrPoll = () => {
    if (qrPollTimer.current) { clearInterval(qrPollTimer.current); qrPollTimer.current = null; }
  };

  const handleGetQr = async () => {
    setQrLoading(true);
    setQrImage('');
    setQrStatus('pending');
    verifyEnteredRef.current = false; // 重置验证步骤
    // 加载已保存的代理配置
    request.get('/api/playwright/proxy-config').then(r => {
      if (r.data.code === 200) {
        const cfg = r.data.data;
        setProxyEnabled(cfg.enabled ?? false);
        setProxyServer(cfg.server ?? '');
        setProxyUsername(cfg.username ?? '');
        setProxyPassword(cfg.password ?? '');
      }
    }).catch(() => {});
    try {
      const res = await request.post('/api/playwright/start-crawler-qr', {}, { timeout: 60000 });
      if (res.data.code === 200) {
        const { sessionId, qrcode } = res.data.data;
        setQrSessionId(sessionId);
        setQrImage(qrcode);
        setQrVisible(true);

        // 开始轮询登录状态
        stopQrPoll();
        qrPollTimer.current = setInterval(async () => {
          try {
            const statusRes = await request.get(`/api/playwright/status/${sessionId}`);
            const d = statusRes.data.data;
            if (!d) return;
            if (d.qrcode) setQrImage(d.qrcode); // 二维码刷新
            if (d.status === 'expired') {
              setQrStatus('expired');
              stopQrPoll();
              return;
            }
            if (d.status === 'need_verify') {
              setQrStatus('need_verify');
              if (d.hint) setVerifyHint(d.hint);
              // 只在第一次进入 need_verify 时重置步骤
              if (!verifyEnteredRef.current) {
                verifyEnteredRef.current = true;
                setVerifyStep('phone');
              }
              // 保持轮询继续，以便验证通过后自动切换 success
              return;
            }
            if (d.status === 'success') {
              setQrStatus('success');
              stopQrPoll();
              // 等待后端异步提取 cookie，轮询直到 ready
              for (let i = 0; i < 15; i++) {
                await new Promise(r => setTimeout(r, 2000));
                try {
                  const cr = await request.get(`/api/playwright/crawler-cookies/${sessionId}`);
                  if (cr.data.data?.ready) {
                    const cookies = cr.data.data.cookies as string;
                    form.setFieldValue('cookies', cookies);
                    form.setFieldValue('login_type', 'cookie');
                    message.success('扫码登录成功，Cookie 已自动填入！');
                    setQrVisible(false);
                    return;
                  }
                } catch {}
              }
              message.warning('登录成功，但 Cookie 提取超时，请手动填写 Cookie');
              setQrVisible(false);
            }
          } catch {}
        }, 3000);
      } else {
        message.error(res.data.message || '获取二维码失败');
      }
    } catch {
      message.error('请求失败，请检查网络');
    } finally {
      setQrLoading(false);
    }
  };

  const handleQrCancel = () => {
    stopQrPoll();
    setQrVisible(false);
    verifyEnteredRef.current = false; // 重置，下次打开时从第一步开始
    if (qrSessionId) {
      request.delete(`/api/playwright/session/${qrSessionId}`).catch(() => {});
    }
  };

  const handleSaveProxy = async () => {
    setProxySaving(true);
    try {
      const res = await request.post('/api/playwright/proxy-config', {
        enabled: proxyEnabled,
        server: proxyServer,
        username: proxyUsername,
        password: proxyPassword,
      });
      if (res.data.code === 200) {
        message.success('代理设置已保存');
      } else {
        message.error(res.data.message || '保存失败');
      }
    } catch {
      message.error('保存失败，请重试');
    } finally {
      setProxySaving(false);
    }
  };

  const handleRequestCode = async () => {
    if (!verifyPhone.trim()) return;
    setVerifyLoading(true);
    try {
      const res = await request.post(`/api/playwright/request-verify-code/${qrSessionId}`, {
        phone: verifyPhone,
      });
      if (res.data.code === 200) {
        message.success('验证码已发送，请查收短信');
        setVerifyStep('code');
      } else {
        message.error(res.data.message || '发送失败');
      }
    } catch {
      message.error('发送失败，请重试');
    } finally {
      setVerifyLoading(false);
    }
  };

  const handleSubmitVerify = async () => {
    if (!verifyCode.trim()) return;
    setVerifyLoading(true);
    try {
      const res = await request.post(`/api/playwright/submit-verify/${qrSessionId}`, {
        code: verifyCode,
      });
      if (res.data.code === 200) {
        message.success('验证码已提交，等待验证结果...');
        setVerifyCode('');
        setQrStatus('pending');
      } else {
        message.error(res.data.message || '提交失败');
      }
    } catch {
      message.error('提交失败，请重试');
    } finally {
      setVerifyLoading(false);
    }
  };

  // ── 数据文件 ───────────────────────────────────────────

  const loadFiles = async () => {
    try {
      const res = await request.get('/api/crawler/files');
      if (res.data.code === 200) {
        const allFiles: DataFile[] = res.data.data?.files || [];
        // 只显示 contents 类文件（笔记/视频内容）
        const contentFiles = allFiles.filter(f => f.name.includes('contents') || f.name.includes('note'));
        setFiles(contentFiles.length ? contentFiles : allFiles);
        // 自动选中最新文件
        if (contentFiles.length) {
          setSelectedFile(contentFiles[0].path);
          loadFileContent(contentFiles[0].path);
        } else if (allFiles.length) {
          setSelectedFile(allFiles[0].path);
          loadFileContent(allFiles[0].path);
        }
      } else if (res.data.code === 503) {
        setMcOnline(false);
      }
    } catch { /* ignore */ }
  };

  const loadFileContent = async (path: string) => {
    if (!path) return;
    setFileLoading(true);
    setSelectedKeys([]);
    try {
      const res = await request.get('/api/crawler/file', { params: { path } });
      if (res.data.code === 200) {
        const items = res.data.data?.data || res.data.data?.records || res.data.data || [];
        setFileData(Array.isArray(items) ? items : []);
      }
    } finally {
      setFileLoading(false);
    }
  };

  // ── 保存到笔记 ─────────────────────────────────────────

  const handleSave = async () => {
    if (!selectedKeys.length) { message.warning('请先勾选要保存的数据'); return; }
    const selected = fileData.filter((_, i) => selectedKeys.includes(i));
    setSaving(true);
    try {
      const res = await request.post('/api/crawler/save', { items: selected });
      if (res.data.code === 200) {
        message.success(res.data.message);
        setSelectedKeys([]);
      } else {
        message.error(res.data.message);
      }
    } finally {
      setSaving(false);
    }
  };

  // ── 辅助：封面图 ───────────────────────────────────────

  const getCover = (item: Record<string, unknown>) => {
    const raw = String(item.image_list || item.video_cover_url || item.pic || '');
    const first = raw.split(',')[0].trim();
    return first;
  };

  // ── 结果表列 ───────────────────────────────────────────

  const columns: TableColumnsType<Record<string, unknown>> = [
    {
      title: '',
      width: 40,
      render: (_, record) => {
        const idx = fileData.indexOf(record as Record<string, unknown>);
        return (
          <Checkbox
            checked={selectedKeys.includes(idx)}
            onChange={e => {
              setSelectedKeys(prev =>
                e.target.checked ? [...prev, idx] : prev.filter(k => k !== idx)
              );
            }}
          />
        );
      },
    },
    {
      title: '封面',
      width: 68,
      render: (_, row) => {
        const url = getCover(row);
        return url ? <Image src={url} width={52} height={52} style={{ objectFit: 'cover', borderRadius: 4 }} /> : '—';
      },
    },
    {
      title: '标题',
      width: 180,
      ellipsis: true,
      render: (_, row) => (
        <Text ellipsis style={{ maxWidth: 170 }}>
          {String(row.title || row.aweme_desc || '—')}
        </Text>
      ),
    },
    {
      title: '作者',
      width: 100,
      render: (_, row) => <Text strong>{String(row.nickname || row.author_name || row.uploader || '—')}</Text>,
    },
    {
      title: '互动',
      width: 150,
      render: (_, row) => (
        <Space size={4} wrap>
          <Tag color="red">赞 {String(row.liked_count || row.digg_count || 0)}</Tag>
          <Tag color="gold">藏 {String(row.collected_count || 0)}</Tag>
          <Tag color="blue">评 {String(row.comment_count || 0)}</Tag>
        </Space>
      ),
    },
    {
      title: '描述',
      ellipsis: true,
      render: (_, row) => (
        <Text type="secondary" style={{ fontSize: 12 }}>
          {String(row.desc || row.aweme_desc || row.abstract || '—').slice(0, 60)}
        </Text>
      ),
    },
  ];

  const isRunning = status.status === 'running' || status.status === 'stopping';

  // ── 渲染 ───────────────────────────────────────────────

  return (
    <div>
      <h2 style={{ marginBottom: 16 }}>爬虫直取数据</h2>

      {/* MediaCrawler 状态提示 */}
      {mcOnline === false && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="MediaCrawler 未连接"
          description={
            <div>
              请先在服务器上启动 MediaCrawler（确保 8080 端口可用）：
              <code style={{ marginLeft: 8, background: '#f5f5f5', padding: '2px 6px', borderRadius: 4 }}>
                cd /root/MediaCrawler &amp;&amp; uv run python -m api.main
              </code>
              <Button size="small" style={{ marginLeft: 12 }} onClick={handleCheckOnline}>重新检测</Button>
            </div>
          }
        />
      )}

      {/* ── 配置区 ── */}
      <Card
        title={
          <Space>
            爬虫配置
            {mcOnline === true && (
              <Badge
                status={isRunning ? 'processing' : 'success'}
                text={isRunning ? (status.status === 'stopping' ? '停止中...' : '运行中') : '空闲'}
              />
            )}
          </Space>
        }
        style={{ marginBottom: 16 }}
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ platform: 'xhs', login_type: 'cookie', crawler_type: 'search', start_page: 1, max_count: 15 }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0 24px' }}>
            <Form.Item label="平台" name="platform" rules={[{ required: true }]}>
              <Select options={PLATFORMS} disabled={isRunning} />
            </Form.Item>
            <Form.Item label="登录方式" name="login_type" rules={[{ required: true }]}>
              <Select options={LOGIN_TYPES} disabled={isRunning} />
            </Form.Item>
            <Form.Item label="爬虫类型" name="crawler_type" rules={[{ required: true }]}>
              <Select options={CRAWLER_TYPES} disabled={isRunning} />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 24px' }}>
            <Form.Item label="起始页" name="start_page">
              <InputNumber min={1} style={{ width: '100%' }} disabled={isRunning} />
            </Form.Item>
            <Form.Item label="最大采集数量" name="max_count">
              <InputNumber min={1} max={200} style={{ width: '100%' }} disabled={isRunning} />
            </Form.Item>
          </div>

          {crawlerType === 'search' && (
            <Form.Item label="搜索关键词（多个用逗号分隔）" name="keywords" rules={[{ required: true, message: '请输入关键词' }]}>
              <Input placeholder="例如：编程副业,编程兼职" disabled={isRunning} />
            </Form.Item>
          )}
          {crawlerType === 'detail' && (
            <Form.Item label="指定 ID 列表（多个用逗号分隔）" name="specified_ids" rules={[{ required: true }]}>
              <Input placeholder="帖子/视频 ID，多个用逗号分隔" disabled={isRunning} />
            </Form.Item>
          )}
          {crawlerType === 'creator' && (
            <Form.Item label="创作者 ID 列表（多个用逗号分隔）" name="creator_ids" rules={[{ required: true }]}>
              <Input placeholder="创作者主页 ID，多个用逗号分隔" disabled={isRunning} />
            </Form.Item>
          )}

          {/* 扫码登录 */}
          {loginType === 'qrcode' && (
            <div style={{ marginBottom: 16 }}>
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 12 }}
                message="远程服务器 QR 扫码登录"
                description="点击「获取登录二维码」，后台将自动启动浏览器并截取小红书登录二维码，用手机扫码后 Cookie 会自动填入。"
              />
              <Button
                type="primary"
                loading={qrLoading}
                disabled={isRunning}
                onClick={handleGetQr}
              >
                获取登录二维码
              </Button>

              {/* 代理设置 */}
              <Divider style={{ margin: '16px 0 10px' }} />
              <div style={{ textAlign: 'left' }}>
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginBottom: proxyExpanded ? 10 : 0 }}
                  onClick={() => setProxyExpanded(v => !v)}
                >
                  <GlobalOutlined style={{ color: proxyEnabled ? '#1677ff' : '#999' }} />
                  <Text style={{ fontSize: 13, color: '#555' }}>代理设置</Text>
                  <Tag color={proxyEnabled ? 'blue' : 'default'} style={{ marginLeft: 4 }}>
                    {proxyEnabled && proxyServer ? proxyServer : '未启用'}
                  </Tag>
                  <Text type="secondary" style={{ marginLeft: 'auto', fontSize: 12 }}>
                    {proxyExpanded ? '收起 ▲' : '展开 ▼'}
                  </Text>
                </div>
                {proxyExpanded && (
                  <div style={{ background: '#fafafa', borderRadius: 8, padding: 12, border: '1px solid #f0f0f0' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                      <Text style={{ fontSize: 13, width: 60 }}>启用代理</Text>
                      <Switch checked={proxyEnabled} onChange={setProxyEnabled} size="small" />
                    </div>
                    <Input
                      placeholder="代理地址，如 http://1.2.3.4:8080 或 socks5://1.2.3.4:1080"
                      value={proxyServer}
                      onChange={e => setProxyServer(e.target.value)}
                      disabled={!proxyEnabled}
                      style={{ marginBottom: 8 }}
                    />
                    <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                      <Input
                        placeholder="用户名（无需鉴权可留空）"
                        value={proxyUsername}
                        onChange={e => setProxyUsername(e.target.value)}
                        disabled={!proxyEnabled}
                      />
                      <Input.Password
                        placeholder="密码"
                        value={proxyPassword}
                        onChange={e => setProxyPassword(e.target.value)}
                        disabled={!proxyEnabled}
                      />
                    </div>
                    <Button size="small" type="primary" loading={proxySaving} onClick={handleSaveProxy}>
                      保存代理设置
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Cookie 输入（仅 Cookie 登录时显示） */}
          {loginType === 'cookie' && (
            <>
              <Form.Item label="使用已登录账号（自动填充 Cookie）">
                <Select
                  placeholder="选择账号自动填充 Cookie（也可手动粘贴）"
                  allowClear
                  disabled={isRunning}
                  options={accounts
                    .filter(a => a.cookies)
                    .map(a => ({ label: `${a.name}（${a.platform}）`, value: a.id }))}
                  onChange={(id) => {
                    const acc = accounts.find(a => a.id === id);
                    if (acc) form.setFieldValue('cookies', acc.cookies);
                  }}
                />
              </Form.Item>
              <Form.Item
                label="Cookie（从浏览器 F12 → Network 中复制对应平台的 Cookie 请求头）"
                name="cookies"
                rules={[{ required: true, message: '请填写 Cookie' }]}
              >
                <TextArea rows={3} placeholder="粘贴 Cookie 字符串" disabled={isRunning} />
              </Form.Item>
            </>
          )}

          <Space>
            <Button
              type="primary"
              icon={<PlayCircleOutlined />}
              loading={starting}
              disabled={isRunning}
              onClick={handleStart}
            >
              开始爬取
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
            <Button icon={<ReloadOutlined />} onClick={handleCheckOnline}>检测连接</Button>
          </Space>
        </Form>
      </Card>

      {/* ── 实时日志 ── */}
      {(isRunning || logs.length > 0) && (
        <Card
          title="实时日志"
          style={{ marginBottom: 16 }}
          extra={
            <Button size="small" icon={<ClearOutlined />} onClick={() => setLogs([])}>清空</Button>
          }
        >
          <div
            ref={logBoxRef}
            style={{
              height: 260,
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
                <Spin size="small" />
                <span>等待日志输出...</span>
              </div>
            )}
            {logs.map(log => (
              <div key={log.id} style={{ marginBottom: 2, lineHeight: '20px' }}>
                <span style={{ color: '#555', marginRight: 8 }}>{log.timestamp}</span>
                <span style={{ color: LOG_COLORS[log.level] || '#d4d4d4' }}>{log.message}</span>
              </div>
            ))}
            {isRunning && logs.length > 0 && (
              <div style={{ color: '#555', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Spin size="small" />
                <span>爬取中...</span>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* ── 数据文件 & 结果预览 ── */}
      <Card
        title="爬取结果"
        extra={
          <Button icon={<ReloadOutlined />} size="small" onClick={loadFiles}>刷新文件列表</Button>
        }
      >
        {files.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '32px 0', color: '#999' }}>
            <Paragraph type="secondary">
              爬取完成后点击"刷新文件列表"或等待自动加载
            </Paragraph>
            <Button onClick={loadFiles}>加载文件列表</Button>
          </div>
        ) : (
          <>
            {/* 文件选择 */}
            <div style={{ marginBottom: 12 }}>
              <Text type="secondary" style={{ marginRight: 8 }}>选择数据文件：</Text>
              <Select
                style={{ width: 420 }}
                value={selectedFile}
                onChange={path => { setSelectedFile(path); loadFileContent(path); }}
                options={files.map(f => ({
                  value: f.path,
                  label: `${f.name}  (${f.record_count} 条)`,
                }))}
              />
            </div>

            <Divider style={{ margin: '12px 0' }} />

            {/* 全选 & 保存 */}
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12, gap: 12 }}>
              <Checkbox
                indeterminate={selectedKeys.length > 0 && selectedKeys.length < fileData.length}
                checked={selectedKeys.length === fileData.length && fileData.length > 0}
                onChange={e => setSelectedKeys(e.target.checked ? fileData.map((_, i) => i) : [])}
              >
                全选
              </Checkbox>
              <Text type="secondary">已选 {selectedKeys.length} / {fileData.length} 条</Text>
              <Button
                type="primary"
                icon={<SaveOutlined />}
                disabled={!selectedKeys.length}
                loading={saving}
                onClick={handleSave}
              >
                保存到笔记数据
              </Button>
            </div>

            {/* 数据表格 */}
            <Table
              rowKey={(record) => fileData.indexOf(record as Record<string, unknown>)}
              columns={columns}
              dataSource={fileData}
              loading={fileLoading}
              size="small"
              scroll={{ x: 800 }}
              pagination={{ pageSize: 20, showTotal: t => `共 ${t} 条` }}
              locale={{ emptyText: '暂无数据' }}
            />
          </>
        )}
      </Card>

      {/* ── QR 登录弹框 ── */}
      <Modal
        title="小红书扫码登录"
        open={qrVisible}
        onCancel={handleQrCancel}
        footer={null}
        width={340}
        centered
      >
        {qrStatus === 'expired' ? (
          <div style={{ textAlign: 'center', padding: '24px 0' }}>
            <Text type="danger" style={{ fontSize: 16 }}>二维码已过期</Text>
            <br />
            <Button type="primary" style={{ marginTop: 16 }} loading={qrLoading} onClick={handleGetQr}>
              重新获取
            </Button>
          </div>
        ) : qrStatus === 'success' ? (
          <div style={{ textAlign: 'center', padding: '24px 0' }}>
            <Text type="success" style={{ fontSize: 16 }}>登录成功！</Text>
            <br />
            <Spin style={{ marginTop: 16 }} tip="正在提取 Cookie..." />
          </div>
        ) : qrStatus === 'need_verify' ? (
          <div style={{ padding: '8px 0' }}>
            <Alert
              type="warning"
              showIcon
              message="需要手机号验证"
              description={verifyHint || '小红书检测到异地登录，请按步骤完成手机验证'}
              style={{ marginBottom: 12 }}
            />
            {verifyStep === 'phone' ? (
              <>
                <Input
                  placeholder="账号绑定的手机号"
                  maxLength={11}
                  value={verifyPhone}
                  onChange={e => setVerifyPhone(e.target.value)}
                  onPressEnter={handleRequestCode}
                  style={{ marginBottom: 8 }}
                />
                <Button
                  type="primary"
                  block
                  loading={verifyLoading}
                  disabled={!verifyPhone.trim()}
                  onClick={handleRequestCode}
                >
                  发送验证码
                </Button>
              </>
            ) : (
              <>
                <Input
                  placeholder="收到的短信验证码"
                  maxLength={6}
                  value={verifyCode}
                  onChange={e => setVerifyCode(e.target.value)}
                  onPressEnter={handleSubmitVerify}
                  style={{ marginBottom: 8 }}
                />
                <Button
                  type="primary"
                  block
                  loading={verifyLoading}
                  disabled={!verifyCode.trim()}
                  onClick={handleSubmitVerify}
                  style={{ marginBottom: 6 }}
                >
                  提交验证码
                </Button>
                <Button
                  block
                  onClick={() => { setVerifyStep('phone'); setVerifyCode(''); }}
                >
                  重新发送
                </Button>
              </>
            )}
          </div>
        ) : (
          <>
            <div style={{ textAlign: 'center', marginBottom: 12 }}>
              <Text type="secondary">请用小红书 App 扫描二维码完成登录</Text>
            </div>
            {qrImage ? (
              <img
                src={`data:image/png;base64,${qrImage}`}
                alt="登录二维码"
                style={{ width: '100%', borderRadius: 8, display: 'block' }}
              />
            ) : (
              <div style={{ textAlign: 'center', padding: '48px 0' }}>
                <Spin tip="加载二维码..." />
              </div>
            )}
            <div style={{ textAlign: 'center', marginTop: 12 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                二维码每 5 分钟自动过期，请及时扫码
              </Text>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
