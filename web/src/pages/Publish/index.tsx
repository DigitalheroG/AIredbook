import { useEffect, useState, useCallback } from 'react';
import {
  Table, Card, Button, Tag, Space, Typography, Statistic,
  Popconfirm, Input, Select, message, Tooltip, Empty, Row, Col,
} from 'antd';
import type { TableColumnsType } from 'antd';
import {
  ReloadOutlined, DeleteOutlined, RedoOutlined, SearchOutlined,
  CheckCircleOutlined, CloseCircleOutlined, ClockCircleOutlined,
  WarningOutlined, SyncOutlined,
} from '@ant-design/icons';
import request from '../../api/request';

const { Text } = Typography;
const { Search } = Input;

interface PublishLog {
  id: number;
  noteId: number;
  accountId: number;
  accountName: string;
  noteTitle: string;
  status: string;
  errorMessage: string;
  createdAt: string;
}

interface Stats {
  totalCount: number;
  pendingCount: number;
  successCount: number;
  failedCount: number;
}

const statusOptions = [
  { label: '全部状态', value: 'all' },
  { label: '待处理', value: 'pending' },
  { label: '发布中', value: 'publishing' },
  { label: '成功', value: 'success' },
  { label: '失败', value: 'failed' },
];

export default function PublishPage() {
  const [logs, setLogs]           = useState<PublishLog[]>([]);
  const [total, setTotal]         = useState(0);
  const [loading, setLoading]     = useState(false);
  const [page, setPage]           = useState(1);
  const [pageSize]                = useState(20);
  const [keyword, setKeyword]     = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [stats, setStats]         = useState<Stats>({ totalCount: 0, pendingCount: 0, successCount: 0, failedCount: 0 });

  const fetchLogs = useCallback(async (p = page, kw = keyword, st = statusFilter) => {
    setLoading(true);
    try {
      const res = await request.get('/api/publish/logs', {
        params: { page: p, size: pageSize, keyword: kw || undefined, status: st },
      });
      if (res.data.code === 200) {
        setLogs(res.data.data.records);
        setTotal(res.data.data.total);
      }
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, keyword, statusFilter]);

  const fetchStats = useCallback(async () => {
    try {
      const res = await request.get('/api/publish/stats');
      if (res.data.code === 200) setStats(res.data.data);
    } catch {}
  }, []);

  useEffect(() => { fetchLogs(); fetchStats(); }, [fetchLogs, fetchStats]);

  const handleRetry = async (logId: number) => {
    try {
      const res = await request.post(`/api/publish/logs/${logId}/retry`);
      if (res.data.code === 200) {
        message.success(res.data.message);
        fetchLogs();
        fetchStats();
      } else {
        message.error(res.data.message);
      }
    } catch {
      message.error('重试失败');
    }
  };

  const handleDelete = async (logId: number) => {
    try {
      const res = await request.delete(`/api/publish/logs/${logId}`);
      if (res.data.code === 200) {
        message.success('已删除');
        fetchLogs();
        fetchStats();
      } else {
        message.error(res.data.message);
      }
    } catch {
      message.error('删除失败');
    }
  };

  const handleClearAll = async () => {
    try {
      const res = await request.delete('/api/publish/logs', {
        params: { status: statusFilter },
      });
      if (res.data.code === 200) {
        message.success(res.data.message);
        fetchLogs();
        fetchStats();
      } else {
        message.error(res.data.message);
      }
    } catch {
      message.error('清除失败');
    }
  };

  const statusTag = (status: string) => {
    switch (status) {
      case 'success':
        return <Tag icon={<CheckCircleOutlined />} color="success">成功</Tag>;
      case 'failed':
        return <Tag icon={<CloseCircleOutlined />} color="error">失败</Tag>;
      case 'pending':
        return <Tag icon={<ClockCircleOutlined />} color="processing">待处理</Tag>;
      case 'publishing':
        return <Tag icon={<SyncOutlined spin />} color="processing">发布中</Tag>;
      default:
        return <Tag>{status}</Tag>;
    }
  };

  const columns: TableColumnsType<PublishLog> = [
    {
      title: 'ID',
      dataIndex: 'id',
      width: 60,
    },
    {
      title: '笔记标题',
      dataIndex: 'noteTitle',
      width: 200,
      ellipsis: true,
      render: (v: string) => (
        <Tooltip title={v}>
          <Text strong>{v || '（无标题）'}</Text>
        </Tooltip>
      ),
    },
    {
      title: '发送账号',
      dataIndex: 'accountName',
      width: 120,
      render: (v: string) => <Text>{v || '—'}</Text>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (v: string) => statusTag(v),
    },
    {
      title: '错误信息',
      dataIndex: 'errorMessage',
      width: 300,
      ellipsis: true,
      render: (v: string) => v ? (
        <Tooltip title={v} placement="topLeft">
          <Text type="danger" style={{ fontSize: 12 }}>{v}</Text>
        </Tooltip>
      ) : <Text type="secondary">—</Text>,
    },
    {
      title: '发送时间',
      dataIndex: 'createdAt',
      width: 170,
      render: (v: string) => (
        <Text type="secondary" style={{ fontSize: 12 }}>
          {v ? new Date(v).toLocaleString('zh-CN') : '—'}
        </Text>
      ),
    },
    {
      title: '操作',
      width: 140,
      fixed: 'right',
      render: (_: unknown, row: PublishLog) => (
        <Space>
          {row.status === 'failed' && (
            <Button size="small" icon={<RedoOutlined />} onClick={() => handleRetry(row.id)}>
              重试
            </Button>
          )}
          <Popconfirm title="确认删除此记录？" onConfirm={() => handleDelete(row.id)}>
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div>
      <h2 style={{ marginBottom: 16 }}>发送管理</h2>

      {/* 统计卡片 */}
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={6}>
          <Card size="small">
            <Statistic title="总发送次数" value={stats.totalCount} />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Statistic
              title="待处理"
              value={stats.pendingCount}
              valueStyle={{ color: '#1677ff' }}
              prefix={<ClockCircleOutlined />}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Statistic
              title="成功"
              value={stats.successCount}
              valueStyle={{ color: '#52c41a' }}
              prefix={<CheckCircleOutlined />}
            />
          </Card>
        </Col>
        <Col span={6}>
          <Card size="small">
            <Statistic
              title="失败"
              value={stats.failedCount}
              valueStyle={{ color: '#ff4d4f' }}
              prefix={<WarningOutlined />}
            />
          </Card>
        </Col>
      </Row>

      <Card>
        <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
          <Search
            placeholder="搜索笔记标题 / 账号名 / 错误信息"
            allowClear
            style={{ width: 300 }}
            prefix={<SearchOutlined />}
            onSearch={(v) => { setKeyword(v); setPage(1); fetchLogs(1, v, statusFilter); }}
          />
          <Select
            value={statusFilter}
            options={statusOptions}
            style={{ width: 130 }}
            onChange={(v) => { setStatusFilter(v); setPage(1); fetchLogs(1, keyword, v); }}
          />
          <Button icon={<ReloadOutlined />} onClick={() => { fetchLogs(); fetchStats(); }}>刷新</Button>
          <Popconfirm
            title={`确认清除${statusFilter === 'all' ? '全部' : statusOptions.find(o => o.value === statusFilter)?.label}日志？`}
            onConfirm={handleClearAll}
          >
            <Button danger icon={<DeleteOutlined />}>
              清除{statusFilter === 'all' ? '全部' : statusOptions.find(o => o.value === statusFilter)?.label}
            </Button>
          </Popconfirm>
          <Text type="secondary" style={{ lineHeight: '32px' }}>共 {total} 条</Text>
        </div>

        <Table
          rowKey="id"
          columns={columns}
          dataSource={logs}
          loading={loading}
          scroll={{ x: 1100 }}
          locale={{ emptyText: <Empty description="暂无发送记录" /> }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: false,
            showTotal: (t) => `共 ${t} 条`,
            onChange: (p) => { setPage(p); fetchLogs(p); },
          }}
        />
      </Card>
    </div>
  );
}
