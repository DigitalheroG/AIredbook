import { useState } from 'react';
import { Card, Input, Select, Button, List, Tag, Typography, Space, Divider, Row, Col, Spin } from 'antd';
import { SearchOutlined, FireOutlined, RiseOutlined } from '@ant-design/icons';

const { Text } = Typography;

const HOT_SEARCH_MOCK = [
  { rank: 1, title: 'AI大模型最新进展', hot: '892万' },
  { rank: 2, title: 'Python编程入门教程', hot: '456万' },
  { rank: 3, title: '副业赚钱方法汇总', hot: '321万' },
  { rank: 4, title: '小红书运营技巧', hot: '218万' },
  { rank: 5, title: '短视频创作变现', hot: '167万' },
];

const SEARCH_RESULTS_MOCK = [
  {
    id: 1,
    author: '科技博主张三',
    avatar: 'Z',
    content: '分享一下我用AI工具做副业的经历，每月额外收入3000+，感兴趣的朋友可以了解一下...',
    likes: 1243,
    reposts: 328,
    comments: 89,
    time: '2小时前',
  },
  {
    id: 2,
    author: '程序员李四',
    avatar: 'L',
    content: 'Python零基础到月薪2万的完整学习路线，附免费资源合集，建议收藏！',
    likes: 856,
    reposts: 245,
    comments: 67,
    time: '4小时前',
  },
];

const rankColors = ['#E42313', '#E42313', '#E42313', '#7A7A7A', '#7A7A7A'];

export default function WeiboPage() {
  const [keyword, setKeyword] = useState('');
  const [contentType, setContentType] = useState('all');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(SEARCH_RESULTS_MOCK);

  const handleSearch = () => {
    if (!keyword.trim()) return;
    setSearching(true);
    setTimeout(() => {
      setResults(SEARCH_RESULTS_MOCK);
      setSearching(false);
    }, 1000);
  };

  return (
    <div>
      <div style={{ marginBottom: 24, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 20, fontWeight: 700 }}>微博监控</span>
        <Tag color="success">无需登录</Tag>
      </div>

      <Card style={{ marginBottom: 16 }}>
        <div style={{ marginBottom: 8, color: '#666', fontSize: 13 }}>
          通过关键词搜索微博内容，无需登录即可使用。基于 Agent Reach 支持。
        </div>
        <Space.Compact style={{ width: '100%' }}>
          <Input
            placeholder="输入搜索关键词，如：Python教程"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onPressEnter={handleSearch}
            style={{ flex: 1 }}
          />
          <Select
            value={contentType}
            onChange={setContentType}
            style={{ width: 120 }}
            options={[
              { value: 'all', label: '全部类型' },
              { value: 'hot', label: '热门' },
              { value: 'latest', label: '最新' },
            ]}
          />
          <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch} loading={searching}>
            搜索微博
          </Button>
        </Space.Compact>
      </Card>

      <Row gutter={16}>
        <Col span={8}>
          <Card
            title={
              <Space>
                <FireOutlined style={{ color: '#E42313' }} />
                <span>实时热搜榜</span>
              </Space>
            }
            size="small"
          >
            <List
              dataSource={HOT_SEARCH_MOCK}
              renderItem={(item) => (
                <List.Item style={{ padding: '8px 0' }}>
                  <Space>
                    <span
                      style={{
                        width: 20,
                        textAlign: 'center',
                        fontWeight: 700,
                        color: rankColors[item.rank - 1] || '#7A7A7A',
                        fontSize: 13,
                      }}
                    >
                      {item.rank}
                    </span>
                    <Text style={{ fontSize: 13 }}>{item.title}</Text>
                  </Space>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    {item.hot}
                  </Text>
                </List.Item>
              )}
            />
          </Card>
        </Col>

        <Col span={16}>
          <Card
            title={
              <Space>
                <RiseOutlined />
                <span>搜索结果</span>
              </Space>
            }
            size="small"
          >
            {searching ? (
              <Spin style={{ display: 'block', margin: '40px auto' }} />
            ) : (
              <List
                dataSource={results}
                renderItem={(item) => (
                  <List.Item>
                    <div style={{ width: '100%' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                        <div
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: '50%',
                            background: '#E42313',
                            color: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        >
                          {item.avatar}
                        </div>
                        <Text strong style={{ fontSize: 13 }}>
                          {item.author}
                        </Text>
                        <Text type="secondary" style={{ fontSize: 11 }}>
                          {item.time}
                        </Text>
                      </div>
                      <Text style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>{item.content}</Text>
                      <Space split={<Divider type="vertical" />}>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          ♥ {item.likes}
                        </Text>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          🔁 {item.reposts}
                        </Text>
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          💬 {item.comments}
                        </Text>
                      </Space>
                    </div>
                  </List.Item>
                )}
              />
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
}
