import { useEffect, useState, useCallback } from 'react';
import { Card, Row, Col, Button, Tag, Typography, Alert, Spin, message, Space, Divider } from 'antd';
import { CrownFilled, ThunderboltOutlined, GiftOutlined, ReloadOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import request from '../../api/request';

const { Text, Title } = Typography;

interface Plan {
  key: string;
  name: string;
  tier: 'trial' | 'vip' | 'svip';
  amount: number;
  durationDays: number;
  desc: string;
}

interface MeData {
  tier: 'free' | 'trial' | 'vip' | 'svip';
  expires_at: string;
  remaining_days: number;
  is_expired: boolean;
}

const TIER_INFO: Record<string, { label: string; color: string; icon: React.ReactNode }> = {
  free: { label: '未开通', color: 'default', icon: <GiftOutlined /> },
  trial: { label: '试用中', color: 'cyan', icon: <GiftOutlined /> },
  vip:   { label: 'VIP', color: 'gold', icon: <CrownFilled /> },
  svip:  { label: 'SVIP', color: 'red', icon: <CrownFilled /> },
};

export default function SubscriptionPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [me, setMe] = useState<MeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [payingKey, setPayingKey] = useState('');
  const location = useLocation();
  const navigate = useNavigate();

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [pl, mr] = await Promise.all([
        request.get('/api/payments/plans'),
        request.get('/api/payments/me'),
      ]);
      if (pl.data.code === 200) setPlans(pl.data.data);
      if (mr.data.code === 200) setMe(mr.data.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // 支付完返回页带 ?paid=1，轮询 me 看是否激活
  useEffect(() => {
    if (location.search.includes('paid=1')) {
      message.loading('支付完成，正在验证激活状态...', 0);
      let tries = 0;
      const timer = setInterval(async () => {
        tries++;
        const r = await request.get('/api/payments/me').catch(() => null);
        const data = r?.data?.data;
        if (data && data.tier !== 'free' && data.remaining_days > 0) {
          message.destroy();
          message.success(`订阅已激活：${data.tier} 剩 ${data.remaining_days} 天`);
          clearInterval(timer);
          navigate('/subscription', { replace: true });
          refresh();
        } else if (tries > 20) {
          message.destroy();
          message.warning('未检测到激活，请稍后刷新本页。如长时间不到账请联系客服。');
          clearInterval(timer);
        }
      }, 3000);
      return () => { clearInterval(timer); message.destroy(); };
    }
  }, [location.search, navigate, refresh]);

  const handlePay = async (plan: Plan) => {
    setPayingKey(plan.key);
    try {
      const r = await request.post('/api/payments/alipay/create', { planKey: plan.key, mode: 'page' });
      if (r.data.code !== 200) {
        message.error(r.data.message || '创建订单失败');
        return;
      }
      const html = r.data.data?.pay_html;
      if (!html) { message.error('未收到支付页 HTML'); return; }
      // 新窗口打开支付宝表单，用户付完后自动 redirect 回 /api/payments/alipay/return → /subscription?paid=1
      const win = window.open('about:blank', '_blank');
      if (!win) { message.error('请允许浏览器打开新窗口'); return; }
      win.document.write(html);
      win.document.close();
    } finally {
      setPayingKey('');
    }
  };

  const renderMeCard = () => {
    if (!me) return null;
    const info = TIER_INFO[me.tier];
    return (
      <Card style={{ marginBottom: 24, background: 'linear-gradient(135deg, #fff8e6, #ffe7d6)' }}>
        <Space direction="vertical" size={8} style={{ width: '100%' }}>
          <Space size="large">
            <Tag color={info.color} icon={info.icon} style={{ fontSize: 14, padding: '4px 10px' }}>
              {info.label}
            </Tag>
            {me.tier !== 'free' && (
              <Text>
                {me.remaining_days > 0
                  ? <>还剩 <Text strong style={{ color: '#fa8c16', fontSize: 18 }}>{me.remaining_days}</Text> 天</>
                  : <Text type="danger">已过期</Text>}
              </Text>
            )}
            {me.tier === 'free' && <Text type="secondary">购买订阅后解锁全部能力</Text>}
          </Space>
          <Text type="secondary" style={{ fontSize: 12 }}>
            到期时间：{new Date(me.expires_at).toLocaleString('zh-CN')}
          </Text>
        </Space>
      </Card>
    );
  };

  const renderPlanCard = (plan: Plan) => {
    const isSvip = plan.tier === 'svip';
    const isQuarter = plan.key.includes('quarter');
    return (
      <Col xs={24} sm={12} md={8} lg={6} key={plan.key}>
        <Card
          hoverable
          style={{
            border: isSvip ? '2px solid #ff7a45' : isQuarter ? '2px solid #ffc53d' : undefined,
            height: '100%',
          }}
        >
          <div style={{ textAlign: 'center' }}>
            {isSvip && <Tag color="red" style={{ marginBottom: 8 }}>★ 推荐</Tag>}
            {isQuarter && !isSvip && <Tag color="gold" style={{ marginBottom: 8 }}>更划算</Tag>}
            <Title level={4} style={{ marginTop: 0 }}>{plan.name}</Title>
            <div style={{ margin: '12px 0' }}>
              <Text style={{ fontSize: 32, fontWeight: 700, color: '#ff4d4f' }}>¥{plan.amount.toFixed(2)}</Text>
              <Text type="secondary"> / {plan.durationDays} 天</Text>
            </div>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', minHeight: 36 }}>
              {plan.desc}
            </Text>
            <Button
              type="primary"
              size="large"
              block
              icon={<ThunderboltOutlined />}
              style={{ marginTop: 16, background: isSvip ? '#ff4d4f' : undefined, borderColor: isSvip ? '#ff4d4f' : undefined }}
              loading={payingKey === plan.key}
              onClick={() => handlePay(plan)}
            >
              立即开通
            </Button>
          </div>
        </Card>
      </Col>
    );
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h2 style={{ margin: 0 }}>我的订阅</h2>
        <Button icon={<ReloadOutlined />} onClick={refresh}>刷新</Button>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 60 }}><Spin size="large" /></div>
      ) : (
        <>
          {renderMeCard()}

          <Title level={5} style={{ marginTop: 24 }}>选择套餐</Title>
          <Row gutter={[16, 16]}>
            {plans.map(renderPlanCard)}
          </Row>

          <Divider />

          <Alert
            type="info"
            showIcon
            message="说明"
            description={
              <ul style={{ marginBottom: 0, paddingLeft: 20 }}>
                <li>新注册用户**自动赠送 7 天免费试用**，不需要支付任何费用</li>
                <li>支付通过支付宝完成，目前只支持电脑网页支付（手机扫码也可在浏览器扫支付宝展示的二维码）</li>
                <li>订阅续费会**累加在当前到期时间之上**，不会浪费剩余天数</li>
                <li>购买后 1 分钟内激活；如超过 5 分钟未到账请刷新本页或联系客服</li>
              </ul>
            }
          />
        </>
      )}
    </div>
  );
}
