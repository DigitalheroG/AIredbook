import React, { useState, useEffect, useRef } from 'react';
import { Form, Input, Select, Button, Card, Alert, Timeline, Tag, Typography, message, Statistic } from 'antd';
import {
  ThunderboltOutlined,
  LoadingOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  LinkOutlined,
  StopOutlined,
  DatabaseOutlined,
} from '@ant-design/icons';
import request from '../../api/request';

const { Text } = Typography;

const RUN_ID_KEY = 'workflow_run_id';
const POLL_INTERVAL = 15000; // 15秒

const sortOptions = [
  { label: '综合排序', value: 0 },
  { label: '时间排序', value: 1 },
  { label: '最多点赞', value: 2 },
  { label: '最多评论', value: 3 },
  { label: '最多收藏', value: 4 },
];

interface SocialAccount {
  id: number;
  name: string;
  cookies: string;
  mainCookies: string;
}

interface WorkflowStep {
  seqId: string;
  nodeTitle: string;
  content: string;
  isFinish: boolean;
}

type RunStatus = 'idle' | 'running' | 'done' | 'error';

export default function WorkflowPage() {
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<RunStatus>('idle');
  const [steps, setSteps] = useState<WorkflowStep[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [debugUrl, setDebugUrl] = useState('');
  const [savedCount, setSavedCount] = useState(0);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // 新增：账号列表和加载状态
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<SocialAccount | null>(null);

  // 新增：获取账号列表
  useEffect(() => {
    const fetchAccounts = async () => {
      setAccountsLoading(true);
      try {
        const res = await request.get('/api/accounts');
        if (res.data?.code === 200) {
          setAccounts(res.data.data || []);
        }
      } catch (err) {
        console.error('获取账号列表失败:', err);
      } finally {
        setAccountsLoading(false);
      }
    };
    fetchAccounts();
  }, []);

  const stopPolling = () => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const applyProgress = (data: {
    status: string;
    steps?: WorkflowStep[];
    errorMsg?: string;
    debugUrl?: string;
    savedCount?: number;
  }) => {
    if (data.status === 'expired') {
      stopPolling();
      localStorage.removeItem(RUN_ID_KEY);
      setStatus('idle');
      setLoading(false);
      return;
    }
    setStatus(data.status as RunStatus);
    if (data.steps) setSteps(data.steps);
    if (data.errorMsg) setErrorMsg(data.errorMsg);
    if (data.debugUrl) setDebugUrl(data.debugUrl);
    if (data.savedCount !== undefined) setSavedCount(data.savedCount);
    if (data.status === 'done' || data.status === 'error') {
      stopPolling();
      localStorage.removeItem(RUN_ID_KEY);
      setLoading(false);
    }
  };

  const startPolling = (runId: string) => {
    stopPolling();
    // 立即执行第一次查询
    request.get(`/api/workflow/progress/${runId}`)
      .then(res => applyProgress(res.data?.data ?? {}))
      .catch(() => {});
    // 之后每 15 秒轮询一次
    pollTimerRef.current = setInterval(() => {
      request.get(`/api/workflow/progress/${runId}`)
        .then(res => applyProgress(res.data?.data ?? {}))
        .catch(() => {});
    }, POLL_INTERVAL);
  };

  // 页面加载时恢复未完成的任务
  useEffect(() => {
    const savedRunId = localStorage.getItem(RUN_ID_KEY);
    if (savedRunId) {
      setLoading(true);
      setStatus('running');
      startPolling(savedRunId);
    }
    return () => stopPolling();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onFinish = async (values: { key_words: string; time: number; accountId: number }) => {
    setLoading(true);
    setStatus('running');
    setSteps([]);
    setErrorMsg('');
    setDebugUrl('');
    setSavedCount(0);
    stopPolling();

    // 新增：根据选择的账号ID获取对应的cookie
    const selectedAccount = accounts.find(account => account.id === values.accountId);
    if (!selectedAccount) {
      setStatus('error');
      setErrorMsg('请选择有效的账号');
      setLoading(false);
      return;
    }
    if (!selectedAccount.cookies) {
      setStatus('error');
      setErrorMsg('该账号未登录创作平台，请先在账号管理中完成创作平台扫码登录');
      setLoading(false);
      return;
    }

    try {
      const res = await request.post('/api/workflow/run', {
        key_words: values.key_words,
        time: values.time,
        cookie: selectedAccount.cookies,
      });
      const runId = res.data?.data?.runId;
      if (!runId) throw new Error(res.data?.message || '未获取到运行ID');
      localStorage.setItem(RUN_ID_KEY, runId);
      startPolling(runId);
    } catch (err) {
      setStatus('error');
      setErrorMsg(err instanceof Error ? err.message : '触发失败，请重试');
      setLoading(false);
    }
  };

  const handleStopWorkflow = async () => {
    const runId = localStorage.getItem(RUN_ID_KEY);
    if (!runId) return;
    try {
      await request.post(`/api/workflow/stop/${runId}`);
      stopPolling();
      setStatus('done');
      setLoading(false);
      localStorage.removeItem(RUN_ID_KEY);
      message.success('工作流已停止');
    } catch {
      message.error('停止失败');
    }
  };

  // ── Timeline 数据 ──────────────────────────────────────────
  const timelineItems: { dot: React.ReactNode; children: React.ReactNode }[] = [];

  if (status === 'running') {
    timelineItems.push({
      dot: steps.length === 0
        ? <LoadingOutlined style={{ color: '#1677ff' }} spin />
        : <CheckCircleOutlined style={{ color: '#52c41a' }} />,
      children: (
        <Text type={steps.length === 0 ? 'secondary' : undefined}>
          {steps.length === 0 ? '工作流已启动，等待 Coze 响应...' : '工作流已启动'}
        </Text>
      ),
    });
  }

  steps.forEach(step => {
    timelineItems.push({
      dot: step.isFinish
        ? <CheckCircleOutlined style={{ color: '#52c41a' }} />
        : <LoadingOutlined style={{ color: '#1677ff' }} spin />,
      children: (
        <div style={{ marginBottom: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <Text strong>{step.nodeTitle}</Text>
            <Tag color={step.isFinish ? 'success' : 'processing'}>
              {step.isFinish ? '完成' : '执行中'}
            </Tag>
          </div>
          {step.content && (
            <Text type="secondary" style={{ fontSize: 13, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
              {step.content}
            </Text>
          )}
        </div>
      ),
    });
  });

  if (status === 'done') {
    timelineItems.push({
      dot: <CheckCircleOutlined style={{ color: '#52c41a', fontSize: 16 }} />,
      children: (
        <div>
          <Text strong style={{ color: '#52c41a' }}>
            工作流执行完成{savedCount > 0 ? `，共入库 ${savedCount} 条笔记` : ''}
          </Text>
          {debugUrl && (
            <div style={{ marginTop: 4 }}>
              <a href={debugUrl} target="_blank" rel="noreferrer">
                <LinkOutlined /> 查看执行详情
              </a>
            </div>
          )}
        </div>
      ),
    });
  } else if (status === 'error' && steps.length > 0) {
    timelineItems.push({
      dot: <CloseCircleOutlined style={{ color: '#ff4d4f', fontSize: 16 }} />,
      children: <Text type="danger">执行出错</Text>,
    });
  }

  return (
    <div>
      <h2 style={{ marginBottom: 24 }}>工作流触发</h2>
      <Card style={{ maxWidth: 700 }}>
        <p style={{ color: '#666', marginBottom: 24 }}>
          输入关键词，触发Coze工作流自动采集小红书数据。每15秒自动刷新进度，切换标签页后进度不会丢失。
        </p>
        <Form layout="vertical" onFinish={onFinish} initialValues={{ time: 0 }}>
          <Form.Item
            label="搜索关键词"
            name="key_words"
            rules={[
              { required: true, message: '请输入搜索关键词' },
              { max: 100, message: '关键词不能超过100个字符' },
            ]}
          >
            <Input placeholder="例如：美食推荐、旅行攻略" />
          </Form.Item>

          <Form.Item
            label="用户账号"
            name="accountId"
            rules={[{ required: true, message: '请选择用户账号' }]}
          >
            <Select
              placeholder="请选择用户账号"
              loading={accountsLoading}
              options={accounts.map(account => ({
                label: account.name,
                value: account.id,
              }))}
              onChange={(value) => {
                const account = accounts.find(acc => acc.id === value);
                setSelectedAccount(account || null);
              }}
            />
          </Form.Item>

          {selectedAccount && (
            <Form.Item label="创作平台 Cookie 值">
              <Input.TextArea
                value={selectedAccount.cookies}
                readOnly
                autoSize={{ minRows: 3, maxRows: 6 }}
                placeholder="当前账号的创作平台 Cookie 值（用于数据采集）"
                style={{ backgroundColor: '#f5f5f5', cursor: 'not-allowed' }}
              />
              {!selectedAccount.cookies && (
                <Alert
                  type="warning"
                  message="该账号尚未登录创作平台，请先在账号管理页面完成创作平台扫码登录"
                  showIcon
                  style={{ marginTop: 8 }}
                />
              )}
            </Form.Item>
          )}

          <Form.Item label="排序方式" name="time">
            <Select options={sortOptions} />
          </Form.Item>

          <Form.Item>
            <Button
              type="primary"
              htmlType="submit"
              loading={loading}
              disabled={loading}
              icon={<ThunderboltOutlined />}
            >
              {loading ? '执行中...' : '触发工作流'}
            </Button>
          </Form.Item>
        </Form>

        {/* 触发失败（无步骤时） */}
        {status === 'error' && steps.length === 0 && (
          <Alert type="error" message={errorMsg || '触发失败'} showIcon style={{ marginTop: 8 }} />
        )}

        {/* 进度展示 */}
        {status !== 'idle' && (
          <div style={{ marginTop: 24 }}>
            <div style={{ marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
              <Text strong>执行进度</Text>
              {status === 'running' && (
                <>
                  <Tag color="processing" icon={<LoadingOutlined />}>运行中（每15秒刷新）</Tag>
                  <Button
                    size="small"
                    danger
                    icon={<StopOutlined />}
                    onClick={handleStopWorkflow}
                  >
                    停止
                  </Button>
                </>
              )}
              {status === 'done' && <Tag color="success">已完成</Tag>}
              {status === 'error' && <Tag color="error">出错</Tag>}
            </div>

            {/* 入库统计 */}
            {savedCount > 0 && (
              <div style={{
                marginBottom: 16,
                padding: '12px 16px',
                background: '#f6ffed',
                border: '1px solid #b7eb8f',
                borderRadius: 8,
                display: 'flex',
                alignItems: 'center',
                gap: 12,
              }}>
                <DatabaseOutlined style={{ fontSize: 20, color: '#52c41a' }} />
                <Statistic
                  title="已入库笔记"
                  value={savedCount}
                  suffix="条"
                  valueStyle={{ fontSize: 20, color: '#52c41a' }}
                />
              </div>
            )}

            <Timeline items={timelineItems} />
            {status === 'error' && errorMsg && (
              <Alert type="error" message={errorMsg} showIcon style={{ marginTop: 8 }} />
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
