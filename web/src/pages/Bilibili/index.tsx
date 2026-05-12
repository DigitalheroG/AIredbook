import { useState } from 'react';
import { Card, Input, Button, List, Typography, Space, Alert, message } from 'antd';
import { SearchOutlined, WifiOutlined, SaveOutlined } from '@ant-design/icons';

const { Text } = Typography;

const VIDEO_MOCK = [
  {
    id: 1,
    title: '【教程】Python 爬虫入门到精通 2024最新版',
    author: 'UP主：编程小白',
    plays: '23.4万播放',
    date: '2024-03-15',
    likes: 8234,
    comments: 312,
    color: '#FB7299',
  },
  {
    id: 2,
    title: '大数据分析实战：从零开始学 Pandas 和 NumPy',
    author: 'UP主：数据猿',
    plays: '8.7万播放',
    date: '2024-01-28',
    likes: 3241,
    comments: 156,
    color: '#00A1D6',
  },
];

export default function BilibiliPage() {
  const [proxyHost, setProxyHost] = useState('127.0.0.1');
  const [proxyPort, setProxyPort] = useState('7890');
  const [keyword, setKeyword] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(VIDEO_MOCK);

  const handleSaveProxy = () => {
    message.success(`代理已保存: ${proxyHost}:${proxyPort}`);
  };

  const handleSearch = () => {
    if (!keyword.trim()) return;
    setSearching(true);
    setTimeout(() => {
      setResults(VIDEO_MOCK);
      setSearching(false);
    }, 1000);
  };

  return (
    <div>
      <div style={{ marginBottom: 24, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 20, fontWeight: 700 }}>Bilibili</span>
        <span
          style={{
            background: '#FEE2E2',
            color: '#991B1B',
            padding: '2px 10px',
            borderRadius: 9999,
            fontSize: 12,
            fontWeight: 500,
          }}
        >
          需要代理
        </span>
      </div>

      <Alert
        message="代理配置说明"
        description="访问 Bilibili 需要配置 HTTP 代理。请提供代理服务器地址和端口，系统将通过代理获取视频、评论等内容。"
        type="error"
        showIcon
        style={{ marginBottom: 16 }}
      />

      <Card
        title={
          <Space>
            <WifiOutlined />
            <span>代理配置</span>
          </Space>
        }
        style={{ marginBottom: 16 }}
        extra={
          <Space>
            <Button type="primary" icon={<SaveOutlined />} onClick={handleSaveProxy}>
              保存代理
            </Button>
            <Button onClick={() => message.info('测试代理中...')}>测试代理</Button>
          </Space>
        }
      >
        <Space style={{ width: '100%' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>代理主机</div>
            <Input
              value={proxyHost}
              onChange={(e) => setProxyHost(e.target.value)}
              placeholder="127.0.0.1"
              style={{ width: 300 }}
            />
          </div>
          <div>
            <div style={{ fontSize: 12, color: '#666', marginBottom: 4 }}>端口</div>
            <Input
              value={proxyPort}
              onChange={(e) => setProxyPort(e.target.value)}
              placeholder="7890"
              style={{ width: 120 }}
            />
          </div>
        </Space>
      </Card>

      <Card
        title={
          <Space>
            <SearchOutlined />
            <span>视频搜索</span>
          </Space>
        }
      >
        <Space.Compact style={{ width: '100%', marginBottom: 16 }}>
          <Input
            placeholder="搜索 Bilibili 视频..."
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onPressEnter={handleSearch}
          />
          <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch} loading={searching}>
            搜索
          </Button>
        </Space.Compact>

        <List
          dataSource={results}
          renderItem={(item) => (
            <List.Item>
              <div style={{ display: 'flex', gap: 12, width: '100%' }}>
                <div
                  style={{
                    width: 80,
                    height: 52,
                    borderRadius: 4,
                    background: item.color,
                    flexShrink: 0,
                  }}
                />
                <div style={{ flex: 1 }}>
                  <Text strong style={{ fontSize: 13, display: 'block', marginBottom: 4 }}>
                    {item.title}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {item.author} · {item.plays} · {item.date}
                  </Text>
                  <div style={{ marginTop: 4 }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      👍 {item.likes.toLocaleString()} &nbsp; 💬 {item.comments}
                    </Text>
                  </div>
                </div>
              </div>
            </List.Item>
          )}
        />
      </Card>
    </div>
  );
}
