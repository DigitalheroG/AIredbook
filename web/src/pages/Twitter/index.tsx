import { useState } from 'react';
import { Card, Input, Button, List, Typography, Space, Alert, Divider, message } from 'antd';
import { SearchOutlined, KeyOutlined, SaveOutlined, ApiOutlined } from '@ant-design/icons';

const { Text, Paragraph } = Typography;

const TWEET_MOCK = [
  {
    id: 1,
    author: '@elonmusk',
    content:
      'The future of AI is going to be incredible. We are at the beginning of something truly transformative...',
    likes: '48.2K',
    reposts: '12.4K',
    time: '3h',
  },
  {
    id: 2,
    author: '@OpenAI',
    content: 'Introducing GPT-5: Our most capable model yet. Available to all ChatGPT users starting today.',
    likes: '92.1K',
    reposts: '31.6K',
    time: '6h',
  },
];

export default function TwitterPage() {
  const [cookie, setCookie] = useState('');
  const [keyword, setKeyword] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState(TWEET_MOCK);
  const [saved, setSaved] = useState(false);

  const handleSaveCookie = () => {
    if (!cookie.trim()) {
      message.warning('请输入 Cookie');
      return;
    }
    setSaved(true);
    message.success('Cookie 已保存');
  };

  const handleSearch = () => {
    if (!keyword.trim()) return;
    if (!saved) {
      message.warning('请先配置并保存 Cookie');
      return;
    }
    setSearching(true);
    setTimeout(() => {
      setResults(TWEET_MOCK);
      setSearching(false);
    }, 1000);
  };

  return (
    <div>
      <div style={{ marginBottom: 24, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 20, fontWeight: 700 }}>Twitter / X</span>
        <span
          style={{
            background: '#FEF3C7',
            color: '#92400E',
            padding: '2px 10px',
            borderRadius: 9999,
            fontSize: 12,
            fontWeight: 500,
          }}
        >
          需要 Cookie
        </span>
      </div>

      <Alert
        message="Cookie 配置说明"
        description='需要提供 Twitter Cookie 以解锁搜索和发帖功能。请在浏览器登录 x.com，安装 Cookie-Editor 插件，导出 Header String 后粘贴到下方。'
        type="warning"
        showIcon
        style={{ marginBottom: 16 }}
      />

      <Card
        title={
          <Space>
            <KeyOutlined />
            <span>Cookie 配置</span>
          </Space>
        }
        style={{ marginBottom: 16 }}
        extra={
          <Space>
            <Button icon={<SaveOutlined />} type="primary" onClick={handleSaveCookie}>
              保存 Cookie
            </Button>
            <Button icon={<ApiOutlined />} onClick={() => message.info('测试中...')}>
              测试连接
            </Button>
          </Space>
        }
      >
        <Input.TextArea
          placeholder="粘贴从 Cookie-Editor 导出的 Header String..."
          value={cookie}
          onChange={(e) => setCookie(e.target.value)}
          rows={3}
        />
      </Card>

      <Card
        title={
          <Space>
            <SearchOutlined />
            <span>内容搜索</span>
          </Space>
        }
      >
        <Space.Compact style={{ width: '100%', marginBottom: 16 }}>
          <Input
            placeholder="搜索 Twitter 内容..."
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
              <div style={{ width: '100%' }}>
                <div style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
                  <Text strong style={{ fontSize: 13 }}>
                    {item.author}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    · {item.time}
                  </Text>
                </div>
                <Paragraph style={{ fontSize: 13, margin: '0 0 8px 0' }}>{item.content}</Paragraph>
                <Space split={<Divider type="vertical" />}>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    ♥ {item.likes}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    🔁 {item.reposts}
                  </Text>
                </Space>
              </div>
            </List.Item>
          )}
        />
      </Card>
    </div>
  );
}
