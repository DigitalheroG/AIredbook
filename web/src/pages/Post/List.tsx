import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Table, Button, Tag, Space, Select, Input, Modal, message } from 'antd';
import { PlusOutlined, SearchOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { getPostPage, deletePost, publishPost } from '../../api/post';
import type { Post } from '../../api/post';

const statusMap: Record<number, { text: string; color: string }> = {
  0: { text: '草稿', color: 'default' },
  1: { text: '已发布', color: 'green' },
  2: { text: '失败', color: 'red' },
};

const contentTypeMap: Record<string, string> = {
  text: '图文',
  image: '图片',
  video: '视频',
};

export default function PostList() {
  const navigate = useNavigate();
  const [posts, setPosts] = useState<Post[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [size] = useState(10);
  const [status, setStatus] = useState<number | undefined>(undefined);
  const [keyword, setKeyword] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await getPostPage({ status, page, size });
      if (res.data.code === 200) {
        setPosts(res.data.data.records);
        setTotal(res.data.data.total);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [page, status]);

  const handleDelete = (id: number) => {
    Modal.confirm({
      title: '确认删除',
      content: '确定要删除这篇草稿吗？删除后不可恢复。',
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        const res = await deletePost(id);
        if (res.data.code === 200) {
          message.success('删除成功');
          loadData();
        } else {
          message.error(res.data.message);
        }
      },
    });
  };

  const handlePublish = async (id: number) => {
    const res = await publishPost(id);
    if (res.data.code === 200) {
      message.success('发布成功');
      loadData();
    } else {
      message.error(res.data.message);
    }
  };

  const columns = [
    {
      title: 'ID',
      dataIndex: 'id',
      width: 60,
    },
    {
      title: '标题',
      dataIndex: 'title',
      ellipsis: true,
    },
    {
      title: '类型',
      dataIndex: 'contentType',
      width: 80,
      render: (val: string) => contentTypeMap[val] || val,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 90,
      render: (val: number) => {
        const s = statusMap[val] || { text: '未知', color: 'default' };
        return <Tag color={s.color}>{s.text}</Tag>;
      },
    },
    {
      title: '创建时间',
      dataIndex: 'createdAt',
      width: 170,
      render: (val: string) => dayjs(val).format('YYYY-MM-DD HH:mm:ss'),
    },
    {
      title: '操作',
      width: 200,
      render: (_: unknown, record: Post) => (
        <Space>
          <Button size="small" onClick={() => navigate(`/post/edit/${record.id}`)}>
            编辑
          </Button>
          {record.status === 0 && (
            <Button size="small" type="primary" onClick={() => handlePublish(record.id)}>
              发布
            </Button>
          )}
          <Button size="small" danger onClick={() => handleDelete(record.id)}>
            删除
          </Button>
        </Space>
      ),
    },
  ];

  const filteredPosts = keyword
    ? posts.filter((p) => p.title.includes(keyword))
    : posts;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>内容管理</h2>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => navigate('/post/create')}>
          新建草稿
        </Button>
      </div>

      <div style={{ display: 'flex', gap: 12, marginBottom: 16 }}>
        <Select
          placeholder="状态筛选"
          allowClear
          style={{ width: 140 }}
          value={status}
          onChange={(val) => { setStatus(val); setPage(1); }}
          options={[
            { label: '全部', value: undefined },
            { label: '草稿', value: 0 },
            { label: '已发布', value: 1 },
            { label: '失败', value: 2 },
          ]}
        />
        <Input
          placeholder="搜索标题"
          prefix={<SearchOutlined />}
          style={{ width: 240 }}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
      </div>

      <Table
        rowKey="id"
        columns={columns}
        dataSource={filteredPosts}
        loading={loading}
        pagination={{
          current: page,
          pageSize: size,
          total,
          onChange: (p) => setPage(p),
          showTotal: (t) => `共 ${t} 条`,
        }}
      />
    </div>
  );
}
