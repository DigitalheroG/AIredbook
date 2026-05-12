import { useEffect, useState } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { Layout, Menu, Dropdown, Button, theme, message, Modal, Progress, Tooltip } from 'antd';
import {
  DashboardOutlined,
  UserOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  ThunderboltOutlined,
  BookOutlined,
  ApiOutlined,
  SendOutlined,
  RobotOutlined,
  TeamOutlined,
  MessageOutlined,
  GlobalOutlined,
  PlayCircleOutlined,
  VideoCameraOutlined,
  TwitterOutlined,
  VideoCameraAddOutlined,
  CrownOutlined,
} from '@ant-design/icons';
import { useAuthStore } from '../store/useAuthStore';
import ErrorBoundary from '../components/ErrorBoundary';

const { Header, Sider, Content } = Layout;

const menuItems = [
  {
    type: 'group' as const,
    label: '数据管理',
    children: [
      { key: '/dashboard', icon: <DashboardOutlined />, label: '仪表盘' },
      { key: '/notes', icon: <BookOutlined />, label: '笔记数据' },
      { key: '/publish', icon: <SendOutlined />, label: '发送管理' },
    ],
  },
  {
    type: 'group' as const,
    label: '账号 & 模型',
    children: [
      { key: '/account', icon: <UserOutlined />, label: '账号管理' },
      { key: '/ai-model', icon: <ApiOutlined />, label: '模型管理' },
      { key: '/subscription', icon: <CrownOutlined />, label: '我的订阅' },
    ],
  },
  {
    type: 'group' as const,
    label: '自动化工具',
    children: [
      { key: '/crawler', icon: <RobotOutlined />, label: '爬虫直取' },
      { key: '/workflow', icon: <ThunderboltOutlined />, label: '工作流触发' },
      { key: '/auto-acquire', icon: <TeamOutlined />, label: '自动获客' },
      { key: '/reply-comments', icon: <MessageOutlined />, label: '回复评论' },
      { key: '/video-generator', icon: <VideoCameraAddOutlined />, label: '视频生成' },
    ],
  },
  {
    type: 'group' as const,
    label: '其他媒体',
    children: [
      { key: '/weibo', icon: <GlobalOutlined />, label: '微博监控' },
      { key: '/twitter', icon: <TwitterOutlined />, label: 'Twitter / X' },
      { key: '/bilibili', icon: <VideoCameraOutlined />, label: 'Bilibili' },
      { key: '/xiaoyuzhou', icon: <PlayCircleOutlined />, label: '小宇宙播客' },
    ],
  },
];

export default function AdminLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { username, logout } = useAuthStore();
  const { token: themeToken } = theme.useToken();

  const handleMenuClick = ({ key }: { key: string }) => {
    navigate(key);
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const userMenuItems = [
    {
      key: 'logout',
      icon: <LogoutOutlined />,
      label: '退出登录',
      onClick: handleLogout,
    },
  ];

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        trigger={null}
        collapsible
        collapsed={collapsed}
        width={220}
        style={{
          background: themeToken.colorBgContainer,
          borderRight: `1px solid ${themeToken.colorBorderSecondary}`,
        }}
      >
        <div
          style={{
            height: 64,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            borderBottom: `1px solid ${themeToken.colorBorderSecondary}`,
          }}
        >
          <div
            style={{
              width: 8,
              height: 8,
              background: themeToken.colorPrimary,
              flexShrink: 0,
            }}
          />
          {!collapsed && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
              <span
                style={{
                  fontSize: 15,
                  fontWeight: 700,
                  color: themeToken.colorText,
                  whiteSpace: 'nowrap',
                  lineHeight: 1.1,
                }}
              >
                社媒管理系统
              </span>
              <VersionTag />
            </div>
          )}
        </div>
        <Menu
          mode="inline"
          selectedKeys={[location.pathname]}
          items={menuItems}
          onClick={handleMenuClick}
          style={{ borderRight: 0, paddingTop: 8 }}
        />
      </Sider>
      <Layout>
        <Header
          style={{
            padding: '0 24px',
            background: themeToken.colorBgContainer,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: `1px solid ${themeToken.colorBorderSecondary}`,
          }}
        >
          <Button
            type="text"
            icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            onClick={() => setCollapsed(!collapsed)}
          />
          <Dropdown menu={{ items: userMenuItems }} placement="bottomRight">
            <Button type="text" icon={<UserOutlined />}>
              {username || 'admin'}
            </Button>
          </Dropdown>
        </Header>
        <Content
          style={{
            margin: 24,
            padding: 24,
            background: themeToken.colorBgContainer,
            borderRadius: themeToken.borderRadiusLG,
            minHeight: 280,
          }}
        >
          <ErrorBoundary>
            <Outlet />
          </ErrorBoundary>
        </Content>
      </Layout>
    </Layout>
  );
}

function VersionTag() {
  const inElectron = typeof window !== 'undefined' && !!window.electronAPI;
  const [state, setState] = useState<
    | { kind: 'idle' }
    | { kind: 'checking' }
    | { kind: 'no-update' }
    | { kind: 'downloading'; percent: number }
    | { kind: 'ready'; version: string }
    | { kind: 'error'; message?: string }
  >({ kind: 'idle' });

  useEffect(() => {
    if (!inElectron) return;
    const off = window.electronAPI!.onUpdaterEvent((e) => {
      if (e.type === 'checking') setState({ kind: 'checking' });
      else if (e.type === 'not-available') setState({ kind: 'no-update' });
      else if (e.type === 'available') setState({ kind: 'downloading', percent: 0 });
      else if (e.type === 'progress')
        setState({ kind: 'downloading', percent: Math.round(e.percent || 0) });
      else if (e.type === 'downloaded') setState({ kind: 'ready', version: e.version || '' });
      else if (e.type === 'error') setState({ kind: 'error', message: e.message });
    });
    return () => off();
  }, [inElectron]);

  const handleClick = async () => {
    if (!inElectron) {
      message.info(`当前版本 ${__APP_VERSION__}（开发模式）`);
      return;
    }
    if (state.kind === 'ready') {
      Modal.confirm({
        title: `更新到 ${state.version}`,
        content: '将关闭程序并安装新版本，请确认已保存工作。',
        okText: '立即安装',
        cancelText: '取消',
        onOk: () => window.electronAPI!.installUpdateNow(),
      });
      return;
    }
    setState({ kind: 'checking' });
    try {
      const r = await window.electronAPI!.checkForUpdates();
      if (!r.ok) {
        message.error(r.message || '检查更新失败');
        setState({ kind: 'error', message: r.message });
        return;
      }
      if (r.hasUpdate) {
        message.info(`发现新版本 ${r.latestVersion}，开始下载…`);
      } else {
        message.success(`已是最新版本 ${r.currentVersion}`);
        setState({ kind: 'no-update' });
      }
    } catch (e) {
      message.error('检查更新出错');
      setState({ kind: 'error' });
    }
  };

  let label = `v${__APP_VERSION__}`;
  let color: string = '#999';
  let tip = '点击检查更新';
  if (state.kind === 'checking') {
    label = '检查中…';
    color = '#1677ff';
    tip = '正在检查新版本';
  } else if (state.kind === 'downloading') {
    label = `下载 ${state.percent}%`;
    color = '#1677ff';
    tip = `新版本下载中 ${state.percent}%`;
  } else if (state.kind === 'ready') {
    label = `★ ${state.version} 已就绪`;
    color = '#52c41a';
    tip = '点击立即安装';
  } else if (state.kind === 'no-update') {
    tip = '已是最新版本';
  } else if (state.kind === 'error') {
    tip = `更新出错: ${state.message || ''}`;
  }

  return (
    <Tooltip title={tip} placement="right">
      <span
        onClick={handleClick}
        style={{
          fontSize: 11,
          color,
          cursor: 'pointer',
          lineHeight: 1.2,
          userSelect: 'none',
        }}
      >
        {label}
        {state.kind === 'downloading' && (
          <Progress
            percent={state.percent}
            size="small"
            showInfo={false}
            style={{ width: 80, marginLeft: 6, verticalAlign: 'middle' }}
          />
        )}
      </span>
    </Tooltip>
  );
}
