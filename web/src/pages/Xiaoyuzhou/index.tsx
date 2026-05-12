import { useState } from 'react';
import { Card, Input, Button, Typography, Space, Alert, message, Spin } from 'antd';
import { AudioOutlined, KeyOutlined, SaveOutlined, PlayCircleOutlined } from '@ant-design/icons';

const { Text, Paragraph } = Typography;

const TRANSCRIPT_MOCK = `[00:00] 主持人：大家好，欢迎收听科技早知道，我是 Turbo。今天我们要聊的话题是 AI 时代下，内容创作者特别是播客人该如何利用 AI 工具来提升效率...

[02:15] 嘉宾 A：我觉得最大的变化是脚本创作。以前我们每期节目要花2-3天来准备大纲，现在用 Claude 或者 GPT，半天就能搞定初稿，而且质量还不错...

[08:42] 嘉宾 B：转录这块也是。以前一期一小时的节目，人工转录要花3-4小时，现在 Whisper 几分钟就处理好了，准确率也非常高...

[15:30] 主持人：那在内容分发上呢？有没有用 AI 辅助推广？

[16:05] 嘉宾 A：有的，我们现在用 AI 自动生成每期节目的摘要、关键词、以及适合小红书/微博发布的宣传文案，节省了大量时间。`;

export default function XiaoyuzhouPage() {
  const [apiKey, setApiKey] = useState('');
  const [podcastUrl, setPodcastUrl] = useState('');
  const [transcribing, setTranscribing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [episodeTitle, setEpisodeTitle] = useState('');
  const [keySaved, setKeySaved] = useState(false);

  const handleSaveKey = () => {
    if (!apiKey.trim()) {
      message.warning('请输入 Groq API Key');
      return;
    }
    setKeySaved(true);
    message.success('Groq API Key 已保存');
  };

  const handleTranscribe = () => {
    if (!podcastUrl.trim()) {
      message.warning('请输入播客节目 URL');
      return;
    }
    if (!keySaved) {
      message.warning('请先配置并保存 Groq API Key');
      return;
    }
    setTranscribing(true);
    setTimeout(() => {
      setEpisodeTitle('#142 AI 时代的内容创作：播客人如何用 AI 提效？');
      setTranscript(TRANSCRIPT_MOCK);
      setTranscribing(false);
      message.success('转录完成');
    }, 2000);
  };

  return (
    <div>
      <div style={{ marginBottom: 24, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 20, fontWeight: 700 }}>小宇宙播客</span>
        <span
          style={{
            background: '#F3E8FF',
            color: '#6B21A8',
            padding: '2px 10px',
            borderRadius: 9999,
            fontSize: 12,
            fontWeight: 500,
          }}
        >
          需要 Groq Key
        </span>
      </div>

      <Alert
        message="小宇宙播客配置说明"
        description="输入播客节目 URL，系统将通过 Groq Whisper 自动转录音频内容，支持搜索和分析播客节目内容。需要配置 Groq API Key。"
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
      />

      <Card
        title={
          <Space>
            <KeyOutlined />
            <span>Groq API Key 配置</span>
          </Space>
        }
        style={{ marginBottom: 16 }}
        extra={
          <Space>
            <Button type="primary" icon={<SaveOutlined />} onClick={handleSaveKey}>
              保存 Key
            </Button>
            <Button onClick={() => keySaved ? message.success('Key 有效') : message.warning('请先保存 Key')}>
              验证 Key
            </Button>
          </Space>
        }
      >
        <Input.Password
          placeholder="gsk_xxxxxxxxxxxxxxxxxxxx"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
        />
      </Card>

      <Card
        title={
          <Space>
            <AudioOutlined />
            <span>播客转录</span>
          </Space>
        }
      >
        <Space.Compact style={{ width: '100%', marginBottom: 16 }}>
          <Input
            placeholder="https://www.xiaoyuzhoufm.com/episode/..."
            value={podcastUrl}
            onChange={(e) => setPodcastUrl(e.target.value)}
            prefix={<PlayCircleOutlined style={{ color: '#9333EA' }} />}
          />
          <Button type="primary" onClick={handleTranscribe} loading={transcribing}>
            开始转录
          </Button>
        </Space.Compact>

        {transcribing && (
          <div style={{ textAlign: 'center', padding: 40 }}>
            <Spin />
            <div style={{ marginTop: 12, color: '#666', fontSize: 13 }}>正在通过 Groq Whisper 转录音频...</div>
          </div>
        )}

        {transcript && !transcribing && (
          <div>
            <div style={{ marginBottom: 8, padding: '8px 12px', background: '#FAFAFA', borderRadius: 4 }}>
              <Text strong style={{ fontSize: 13 }}>
                {episodeTitle}
              </Text>
            </div>
            <div
              style={{
                background: '#0D0D0D',
                borderRadius: 4,
                padding: 16,
                maxHeight: 360,
                overflowY: 'auto',
              }}
            >
              <Paragraph
                style={{
                  color: '#D4D4D4',
                  fontSize: 12,
                  fontFamily: 'monospace',
                  margin: 0,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {transcript}
              </Paragraph>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
