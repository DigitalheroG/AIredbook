import { useEffect, useState, useRef } from 'react';
import {
  Table, Card, Button, Modal, Form, Input, Select, Tag, Space,
  Popconfirm, message, Typography, Spin, Alert, Switch, Divider,
} from 'antd';
import type { TableColumnsType } from 'antd';
import {
  PlusOutlined, EditOutlined, DeleteOutlined,
  QrcodeOutlined, CheckCircleFilled, ReloadOutlined, GlobalOutlined, MobileOutlined, DesktopOutlined,
} from '@ant-design/icons';
import request from '../../api/request';

const { Text } = Typography;

interface SocialAccount {
  id: number;
  name: string;
  platform: string;
  avatar: string;
  status: string;
  remark: string;
  cookies: string;
  mainCookies: string;
  createdAt: string;
}

const platformOptions = [
  { label: '小红书', value: 'xiaohongshu' },
  { label: '抖音',   value: 'douyin' },
  { label: '微博',   value: 'weibo' },
  { label: '微信',   value: 'wechat' },
];

export default function AccountList() {
  const [accounts, setAccounts]   = useState<SocialAccount[]>([]);
  const [loading, setLoading]     = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editItem, setEditItem]   = useState<SocialAccount | null>(null);
  const [saving, setSaving]       = useState(false);
  const [form] = Form.useForm();

  // 登录弹窗
  const [qrModalOpen, setQrModalOpen]   = useState(false);
  const [qrAccount, setQrAccount]       = useState<SocialAccount | null>(null);
  const [qrStarting, setQrStarting]     = useState(false);
  const [sessionId, setSessionId]       = useState('');
  const [qrBase64, setQrBase64]         = useState('');
  const [headed, setHeaded]             = useState(false);
  const [loginStatus, setLoginStatus]   = useState<'idle' | 'pending' | 'success' | 'expired' | 'need_verify'>('idle');
  const [loginPlatform, setLoginPlatform] = useState<'creator' | 'main'>('creator');
  const [loginMode, setLoginMode]       = useState<'qr' | 'phone' | 'remote'>('phone'); // 默认手机号登录
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastQrUpdate = useRef<number>(0);
  const verifyEnteredRef = useRef(false);

  // 验证码（两步流程，扫码二次验证 & 手机号直接登录共用）
  const [verifyStep,    setVerifyStep]    = useState<'phone' | 'code'>('phone');
  const [verifyCode,    setVerifyCode]    = useState('');
  const [verifyPhone,   setVerifyPhone]   = useState('');
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyHint,    setVerifyHint]    = useState('');
  const [phoneStarting, setPhoneStarting] = useState(false); // 手机号登录初始化中

  // 远程浏览器
  const [rbSessionId,   setRbSessionId]   = useState('');
  const [rbScreenshot,  setRbScreenshot]  = useState('');
  const [rbUrl,         setRbUrl]         = useState('');
  const rbPollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  // 代理设置
  const [proxyEnabled,  setProxyEnabled]  = useState(false);
  const [proxyServer,   setProxyServer]   = useState('');
  const [proxyUsername, setProxyUsername] = useState('');
  const [proxyPassword, setProxyPassword] = useState('');
  const [proxySaving,   setProxySaving]   = useState(false);
  const [proxyExpanded, setProxyExpanded] = useState(false);

  const fetchAccounts = async () => {
    setLoading(true);
    try {
      const res = await request.get('/api/accounts');
      if (res.data.code === 200) setAccounts(res.data.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchAccounts(); }, []);

  const stopPoll = () => {
    if (pollTimer.current) {
      clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
  };

  const startPoll = (sid: string) => {
    stopPoll();
    pollTimer.current = setInterval(async () => {
      try {
        const res = await request.get(`/api/playwright/status/${sid}`);
        const data = res.data.data;
        if (data.status === 'success') {
          stopPoll();
          setLoginStatus('success');
          fetchAccounts();
        } else if (data.status === 'expired') {
          stopPoll();
          setLoginStatus('expired');
        } else if (data.status === 'need_verify') {
          setLoginStatus('need_verify');
          if (data.hint) setVerifyHint(data.hint);
          // 只在第一次进入 need_verify 时重置步骤，避免用户已在第二步时被打回第一步
          if (!verifyEnteredRef.current) {
            verifyEnteredRef.current = true;
            setVerifyStep('phone');
          }
          // 继续轮询，等待验证通过后切换到 success
        } else if (data.qrcode) {
          // 二维码每 60 秒刷新一次，避免频繁变化影响扫码
          const now = Date.now();
          if (now - lastQrUpdate.current >= 60000) {
            setQrBase64(data.qrcode);
            lastQrUpdate.current = now;
          }
        }
        if (typeof data.headed === 'boolean') setHeaded(data.headed);
      } catch {
        // ignore network error
      }
    }, 2500);
  };

  const openQrLogin = (account: SocialAccount, platform: 'creator' | 'main') => {
    setQrAccount(account);
    setLoginPlatform(platform);
    setSessionId('');
    setQrBase64('');
    setLoginStatus('idle');
    setLoginMode('phone'); // 默认手机号登录
    setVerifyStep('phone');
    setVerifyPhone('');
    setVerifyCode('');
    setQrModalOpen(true);
    // 打开弹窗时加载已保存的代理配置
    request.get('/api/playwright/proxy-config').then(r => {
      if (r.data.code === 200) {
        const cfg = r.data.data;
        setProxyEnabled(cfg.enabled ?? false);
        setProxyServer(cfg.server ?? '');
        setProxyUsername(cfg.username ?? '');
        setProxyPassword(cfg.password ?? '');
      }
    }).catch(() => {});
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

  const startQrLogin = async () => {
    if (!qrAccount) return;
    stopPoll();
    setQrStarting(true);
    setQrBase64('');
    verifyEnteredRef.current = false; // 重置验证步骤
    try {
      const res = await request.post(
        `/api/playwright/start/${qrAccount.id}?platform=${loginPlatform}`,
        {},
        { timeout: 120000 },
      );
      if (res.data.code === 200) {
        const { sessionId: sid, qrcode } = res.data.data;
        setSessionId(sid);
        setQrBase64(qrcode);
        lastQrUpdate.current = Date.now(); // 初始二维码已显示，60s 内不再刷新
        setLoginStatus('pending');
        startPoll(sid);
      } else {
        message.error(res.data.message);
      }
    } finally {
      setQrStarting(false);
    }
  };

  const closeQrModal = async () => {
    stopPoll();
    stopRbPoll();
    if (rbSessionId) await closeRemoteBrowser(rbSessionId);
    if (sessionId && loginStatus !== 'success') {
      await request.delete(`/api/playwright/session/${sessionId}`).catch(() => {});
    }
    setQrModalOpen(false);
    setLoginStatus('idle');
    setLoginMode('phone');
    setQrBase64('');
    setSessionId('');
    setVerifyCode('');
    setVerifyPhone('');
    verifyEnteredRef.current = false;
  };

  // 手机号登录：初始化后端 session，不需要二维码
  const startPhoneLogin = async () => {
    if (!qrAccount) return;
    stopPoll();
    setPhoneStarting(true);
    verifyEnteredRef.current = false;
    setVerifyStep('phone');
    setVerifyCode('');
    try {
      const res = await request.post(
        `/api/playwright/start-phone/${qrAccount.id}?platform=${loginPlatform}`,
        {},
        { timeout: 60000 },
      );
      if (res.data.code === 200) {
        const { sessionId: sid } = res.data.data;
        setSessionId(sid);
        setLoginStatus('need_verify');
        startPoll(sid);
      } else {
        message.error(res.data.message || '启动失败，请重试');
      }
    } catch {
      message.error('启动失败，请重试');
    } finally {
      setPhoneStarting(false);
    }
  };

  const handleRequestCode = async () => {
    if (!verifyPhone.trim()) return;
    setVerifyLoading(true);
    try {
      const res = await request.post(`/api/playwright/request-verify-code/${sessionId}`, {
        phone: verifyPhone,
      }, { timeout: 60000 });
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
      const res = await request.post(`/api/playwright/submit-verify/${sessionId}`, {
        code: verifyCode,
      }, { timeout: 60000 });
      if (res.data.code === 200) {
        message.success('验证码已提交，等待验证结果...');
        setVerifyCode('');
        setLoginStatus('pending');
      } else {
        message.error(res.data.message || '提交失败');
      }
    } catch {
      message.error('提交失败，请重试');
    } finally {
      setVerifyLoading(false);
    }
  };

  // ── 远程浏览器逻辑 ───────────────────────────────────────────
  const stopRbPoll = () => {
    if (rbPollTimer.current) { clearInterval(rbPollTimer.current); rbPollTimer.current = null; }
  };


  const closeRemoteBrowser = async (sid: string) => {
    stopRbPoll();
    if (sid) await request.delete(`/api/remote-browser/session/${sid}`).catch(() => {});
    setRbSessionId('');
    setRbScreenshot('');
    setRbUrl('');
  };

  const handleRbClick = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (!rbSessionId) return;
    const img = e.currentTarget;
    const rect = img.getBoundingClientRect();
    // 将点击坐标映射到 1280×800 的截图坐标系
    const x = ((e.clientX - rect.left) / rect.width) * 1280;
    const y = ((e.clientY - rect.top) / rect.height) * 800;
    const r = await request.post(`/api/remote-browser/click/${rbSessionId}`, { x, y });
    if (r.data?.data?.screenshot) setRbScreenshot(r.data.data.screenshot);
  };

  useEffect(() => () => { stopPoll(); stopRbPoll(); }, []);

  const openCreate = () => {
    setEditItem(null);
    form.resetFields();
    form.setFieldsValue({ platform: 'xiaohongshu', status: 'active' });
    setModalOpen(true);
  };

  const openEdit = (item: SocialAccount) => {
    setEditItem(item);
    form.setFieldsValue(item);
    setModalOpen(true);
  };

  const handleSave = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      const res = editItem
        ? await request.put(`/api/accounts/${editItem.id}`, values)
        : await request.post('/api/accounts', values);
      if (res.data.code === 200) {
        message.success(editItem ? '更新成功' : '添加成功');
        setModalOpen(false);
        fetchAccounts();
      } else {
        message.error(res.data.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    const res = await request.delete(`/api/accounts/${id}`);
    if (res.data.code === 200) {
      message.success('删除成功');
      fetchAccounts();
    } else {
      message.error(res.data.message);
    }
  };

  const platformLabel = loginPlatform === 'creator' ? '小红书' : '创作服务平台';

  const columns: TableColumnsType<SocialAccount> = [
    { title: 'ID', dataIndex: 'id', width: 60 },
    { title: '账号名称', dataIndex: 'name', render: (v) => <Text strong>{v}</Text> },
    {
      title: '平台',
      dataIndex: 'platform',
      render: (v) => {
        const opt = platformOptions.find(o => o.value === v);
        return <Tag color="blue">{opt?.label || v}</Tag>;
      },
    },
    {
      title: '状态',
      dataIndex: 'status',
      render: (v) => (
        <Tag color={v === 'active' ? 'green' : 'default'}>
          {v === 'active' ? '正常' : '未激活'}
        </Tag>
      ),
    },
    {
      title: '小红书凭证Cookie',
      dataIndex: 'cookies',
      width: 130,
      render: (v: string) =>
        v ? (
          <Tag color="green" icon={<CheckCircleFilled />}>已登录</Tag>
        ) : (
          <Tag color="default">未登录</Tag>
        ),
    },
    {
      title: '服务平台Cookie',
      dataIndex: 'mainCookies',
      width: 120,
      render: (v: string) =>
        v ? (
          <Tag color="blue" icon={<CheckCircleFilled />}>已登录</Tag>
        ) : (
          <Tag color="default">未登录</Tag>
        ),
    },
    { title: '备注', dataIndex: 'remark', render: (v) => v || '—' },
    {
      title: '操作',
      width: 380,
      render: (_, row) => (
        <Space>
          {row.platform === 'xiaohongshu' && (
            <Button
              size="small"
              icon={<QrcodeOutlined />}
              onClick={() => openQrLogin(row, 'creator')}
            >
              小红书登录
            </Button>
          )}
          {row.platform === 'xiaohongshu' && (
            <Button
              size="small"
              icon={<QrcodeOutlined />}
              onClick={() => openQrLogin(row, 'main')}
            >
              服务平台登录
            </Button>
          )}
          <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(row)}>编辑</Button>
          <Popconfirm title="确认删除该账号？" onConfirm={() => handleDelete(row.id)}>
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <h2 style={{ marginBottom: 16 }}>账号管理</h2>
      <Card>
        <Button type="primary" icon={<PlusOutlined />} onClick={openCreate} style={{ marginBottom: 16 }}>
          添加账号
        </Button>
        <Table
          rowKey="id"
          columns={columns}
          dataSource={accounts}
          loading={loading}
          locale={{ emptyText: '暂无账号，请点击"添加账号"' }}
        />
      </Card>

      {/* ── 编辑弹窗 ── */}
      <Modal
        title={editItem ? '编辑账号' : '添加账号'}
        open={modalOpen}
        onOk={handleSave}
        onCancel={() => setModalOpen(false)}
        okText="保存"
        cancelText="取消"
        confirmLoading={saving}
        forceRender
      >
        <Form form={form} layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item label="账号名称" name="name" rules={[{ required: true, message: '请输入账号名称' }]}>
            <Input placeholder="例如：小红书测试号" />
          </Form.Item>
          <Form.Item label="平台" name="platform">
            <Select options={platformOptions} />
          </Form.Item>
          <Form.Item label="头像URL" name="avatar">
            <Input placeholder="选填，账号头像图片URL" />
          </Form.Item>
          <Form.Item label="状态" name="status">
            <Select options={[{ label: '正常', value: 'active' }, { label: '未激活', value: 'inactive' }]} />
          </Form.Item>
          <Form.Item label="备注" name="remark">
            <Input.TextArea rows={2} placeholder="选填" />
          </Form.Item>
        </Form>
      </Modal>

      {/* ── 扫码登录弹窗 ── */}
      <Modal
        title={`扫码登录${platformLabel} — ${qrAccount?.name || ''}`}
        open={qrModalOpen}
        onCancel={closeQrModal}
        footer={null}
        width={loginMode === 'remote' && loginStatus === 'pending' ? 900 : 460}
        destroyOnHidden
      >
        <div style={{ textAlign: 'center', padding: '16px 0' }}>

          {/* 初始状态 */}
          {loginStatus === 'idle' && (
            <div style={{ padding: '24px 0' }}>
              {/* 登录方式切换 */}
              <div style={{ display: 'flex', gap: 8, marginBottom: 24, justifyContent: 'center' }}>
                <Button
                  type={loginMode === 'phone' ? 'primary' : 'default'}
                  icon={<MobileOutlined />}
                  onClick={() => setLoginMode('phone')}
                >
                  手机号登录
                </Button>
                <Button
                  type={loginMode === 'qr' ? 'primary' : 'default'}
                  icon={<QrcodeOutlined />}
                  onClick={() => setLoginMode('qr')}
                >
                  扫码登录
                </Button>
                <Button
                  type={loginMode === 'remote' ? 'primary' : 'default'}
                  icon={<DesktopOutlined />}
                  onClick={() => setLoginMode('remote')}
                >
                  远程浏览器
                </Button>
              </div>

              {loginMode === 'phone' ? (
                <>
                  <MobileOutlined style={{ fontSize: 48, color: '#1677ff', marginBottom: 12, display: 'block' }} />
                  <Text type="secondary" style={{ display: 'block', marginBottom: 20 }}>
                    使用账号绑定的手机号接收验证码登录
                  </Text>
                  <Button
                    type="primary"
                    size="large"
                    icon={<MobileOutlined />}
                    loading={phoneStarting}
                    onClick={startPhoneLogin}
                  >
                    开始手机号登录
                  </Button>
                </>
              ) : loginMode === 'qr' ? (
                <>
                  <QrcodeOutlined style={{ fontSize: 48, color: '#d9d9d9', marginBottom: 12, display: 'block' }} />
                  <Text type="secondary" style={{ display: 'block', marginBottom: 20 }}>
                    点击下方按钮，将自动打开小红书{platformLabel}并截取登录二维码
                  </Text>
                  <Button
                    type="primary"
                    size="large"
                    icon={<QrcodeOutlined />}
                    loading={qrStarting}
                    onClick={startQrLogin}
                  >
                    获取登录二维码
                  </Button>
                </>
              ) : (
                <>
                  <DesktopOutlined style={{ fontSize: 48, color: '#1677ff', marginBottom: 12, display: 'block' }} />
                  <Text strong style={{ display: 'block', marginBottom: 8 }}>本地浏览器登录</Text>
                  <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 16 }}>
                    在你的电脑上运行脚本，本地打开浏览器完成登录，Cookie 自动上传到服务器
                  </Text>

                  <div style={{ textAlign: 'left', background: '#f6f8fa', borderRadius: 8, padding: '12px 16px', marginBottom: 16, fontSize: 12 }}>
                    <div style={{ marginBottom: 8, display: 'flex', gap: 8, justifyContent: 'center' }}>
                      {(['windows', 'mac'] as const).map((osKey) => (
                        <Button
                          key={osKey}
                          type={osKey === 'windows' ? 'primary' : 'default'}
                          size="large"
                          icon={<DesktopOutlined />}
                          onClick={async () => {
                            try {
                              const res = await request.post(
                                `/api/accounts/${qrAccount?.id}/prepare-download`,
                                { platform: loginPlatform, os: osKey },
                              );
                              if (res.data.code === 200) {
                                const { dlToken } = res.data.data;
                                window.location.href = `/api/accounts/download?dlToken=${dlToken}`;
                              } else {
                                message.error(res.data.message || '下载失败');
                              }
                            } catch {
                              message.error('下载失败，请重试');
                            }
                          }}
                        >
                          {osKey === 'windows' ? '下载 Windows 版' : '下载 Mac 版'}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <Text type="secondary" style={{ fontSize: 11 }}>
                    Windows: 解压 → 双击 xhs_login.exe。Mac: 解压 → 右键 run.command → 打开。
                    <br />
                    <strong>新版用本机 Chrome</strong>，不再下载 150MB Chromium。请先装 Google Chrome。
                  </Text>
                </>
              )}

              {/* 代理设置 */}
              <Divider style={{ margin: '24px 0 12px' }} />
              <div style={{ textAlign: 'left' }}>
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginBottom: proxyExpanded ? 12 : 0 }}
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

          {/* 等待扫码 / 远程浏览器实时截图 */}
          {loginStatus === 'pending' && loginMode === 'remote' && (
            <div style={{ textAlign: 'left' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <Spin size="small" />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {rbUrl || '远程浏览器启动中...'}
                </Text>
                <Button size="small" danger onClick={() => { closeRemoteBrowser(rbSessionId); setLoginStatus('idle'); }} style={{ marginLeft: 'auto' }}>
                  关闭
                </Button>
              </div>
              {rbScreenshot ? (
                <img
                  src={`data:image/jpeg;base64,${rbScreenshot}`}
                  alt="远程浏览器"
                  style={{ width: '100%', borderRadius: 8, cursor: 'crosshair', border: '1px solid #f0f0f0' }}
                  onClick={handleRbClick}
                />
              ) : (
                <div style={{ padding: '64px 0', textAlign: 'center' }}>
                  <Spin size="large" />
                  <Text type="secondary" style={{ display: 'block', marginTop: 12 }}>加载截图...</Text>
                </div>
              )}
              <Text type="secondary" style={{ fontSize: 11, display: 'block', marginTop: 8 }}>
                点击截图可操作浏览器；登录成功后将自动保存 Cookie
              </Text>
            </div>
          )}

          {/* 等待扫码（二维码模式） */}
          {loginStatus === 'pending' && loginMode !== 'remote' && (
            <>
              <Text type="secondary" style={{ display: 'block', marginBottom: 12 }}>
                <Text strong style={{ color: '#1677ff' }}>已弹出 Chrome 窗口</Text>，请在窗口里用 <Text strong>小红书 App</Text> 扫码登录{platformLabel}。
                <br /><Text style={{ fontSize: 12, color: '#fa8c16' }}>
                  ⚠️ 注意：扫码后小红书可能弹出 <Text strong>二次确认</Text> 窗口，需要再次扫码或点击确认。请耐心等待，登录成功窗口会自动关闭。
                </Text>
                <br /><Text type="secondary" style={{ fontSize: 12 }}>
                  会话有效期 15 分钟。如未弹出 Chrome 请确认已安装 Google Chrome。下方二维码作为备选。
                </Text>
                {loginPlatform === 'main' && (
                  <><br /><Text type="secondary" style={{ fontSize: 12 }}>登录后将获取创作服务平台 Cookie，用于笔记数据操作</Text></>
                )}
              </Text>

              {headed ? (
                <div style={{
                  padding: '48px 24px',
                  background: '#f0f7ff',
                  border: '1px dashed #1677ff',
                  borderRadius: 12,
                  textAlign: 'center',
                }}>
                  <Spin size="large" />
                  <Text strong style={{ display: 'block', marginTop: 16, fontSize: 14 }}>
                    请在弹出的 Chrome 窗口里完成登录
                  </Text>
                  <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>
                    扫码 → 手机端确认（小红书会要求二次扫码确认，请耐心操作）<br />
                    登录完成后这里会自动显示"登录成功"
                  </Text>
                </div>
              ) : qrBase64 ? (
                <div style={{
                  display: 'inline-block',
                  border: '2px solid #f0f0f0',
                  borderRadius: 12,
                  padding: 12,
                  background: '#fff',
                  boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
                }}>
                  <img
                    src={`data:image/png;base64,${qrBase64}`}
                    alt="登录二维码"
                    style={{ width: 300, height: 'auto', display: 'block' }}
                  />
                </div>
              ) : (
                <div style={{ padding: '48px 0' }}>
                  <Spin size="large" />
                  <Text type="secondary" style={{ display: 'block', marginTop: 12 }}>加载二维码...</Text>
                </div>
              )}

              {!headed && (
                <div style={{ marginTop: 16, color: '#999', fontSize: 12 }}>
                  <Spin size="small" style={{ marginRight: 6 }} />
                  等待扫码中，二维码每隔几秒自动刷新
                </div>
              )}

              <Button
                size="small"
                icon={<ReloadOutlined />}
                style={{ marginTop: 12 }}
                onClick={startQrLogin}
                loading={qrStarting}
              >
                重新获取
              </Button>
            </>
          )}

          {/* 手机号验证（手机号直接登录 或 扫码后二次验证） */}
          {loginStatus === 'need_verify' && (
            <div style={{ padding: '8px 0', textAlign: 'left' }}>
              {loginMode === 'qr' && (
                <Alert
                  type="warning"
                  showIcon
                  message="需要手机号验证"
                  description={verifyHint || '小红书检测到异地登录，请按步骤完成手机验证'}
                  style={{ marginBottom: 16 }}
                />
              )}
              {loginMode === 'phone' && verifyStep === 'phone' && (
                <Alert
                  type="info"
                  showIcon
                  message="手机号登录"
                  description="请输入该账号绑定的手机号，点击发送验证码"
                  style={{ marginBottom: 16 }}
                />
              )}
              {verifyStep === 'phone' ? (
                <>
                  <Input
                    placeholder="请输入账号绑定的手机号"
                    maxLength={11}
                    value={verifyPhone}
                    onChange={e => setVerifyPhone(e.target.value)}
                    onPressEnter={handleRequestCode}
                    size="large"
                    style={{ marginBottom: 12 }}
                  />
                  <Button
                    type="primary"
                    size="large"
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
                    placeholder="请输入收到的短信验证码"
                    maxLength={6}
                    value={verifyCode}
                    onChange={e => setVerifyCode(e.target.value)}
                    onPressEnter={handleSubmitVerify}
                    size="large"
                    style={{ marginBottom: 10 }}
                  />
                  <Button
                    type="primary"
                    size="large"
                    block
                    loading={verifyLoading}
                    disabled={!verifyCode.trim()}
                    onClick={handleSubmitVerify}
                    style={{ marginBottom: 8 }}
                  >
                    提交验证码
                  </Button>
                  <Button
                    size="large"
                    block
                    onClick={() => { setVerifyStep('phone'); setVerifyCode(''); }}
                  >
                    重新发送
                  </Button>
                </>
              )}
            </div>
          )}

          {/* 登录成功 */}
          {loginStatus === 'success' && (
            <div style={{ padding: '32px 0' }}>
              <CheckCircleFilled style={{ fontSize: 64, color: '#52c41a', marginBottom: 16, display: 'block' }} />
              <Text strong style={{ fontSize: 20, display: 'block', marginBottom: 8 }}>登录成功!</Text>
              <Text type="secondary" style={{ display: 'block', marginBottom: 28 }}>
                {platformLabel} Cookie 已保存
              </Text>
              <Button type="primary" size="large" onClick={closeQrModal}>完成</Button>
            </div>
          )}

          {/* 已过期 */}
          {loginStatus === 'expired' && (
            <div style={{ padding: '16px 0' }}>
              <Alert
                message="二维码已过期"
                description="登录会话已超时（5分钟），请重新获取"
                type="warning"
                showIcon
                style={{ marginBottom: 20, textAlign: 'left' }}
              />
              <Button
                type="primary"
                icon={<ReloadOutlined />}
                loading={qrStarting}
                onClick={startQrLogin}
              >
                重新获取二维码
              </Button>
            </div>
          )}

        </div>
      </Modal>
    </div>
  );
}
