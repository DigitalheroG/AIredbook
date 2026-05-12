import { useState } from 'react';
import { Tabs } from 'antd';
import PixelleTab from './PixelleTab';

export default function VideoGeneratorPage() {
  const [active, setActive] = useState<'mpt' | 'pixelle'>('pixelle');
  return (
    <Tabs
      activeKey={active}
      onChange={(k) => setActive(k as 'mpt' | 'pixelle')}
      style={{ height: 'calc(100vh - 96px)' }}
      items={[
        {
          key: 'pixelle',
          label: '⚡ 一句话视频 (Pixelle)',
          children: <PixelleTab />,
        },
        {
          key: 'mpt',
          label: '🎬 MPT 工作台',
          children: (
            <iframe
              src="/mpt/"
              style={{ width: '100%', height: 'calc(100vh - 140px)', border: 'none', display: 'block' }}
              allow="*"
            />
          ),
        },
      ]}
    />
  );
}
