import { useEffect, useMemo, useState } from 'react';
import {
  Row,
  Col,
  Card,
  Button,
  Space,
  Modal,
  Form,
  Input,
  Select,
  Switch,
  message,
  Popconfirm,
  Tag,
  Tooltip,
  Tabs,
  Empty,
  AutoComplete,
  Skeleton,
  Typography,
  theme,
  Upload,
} from 'antd';
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  ThunderboltOutlined,
  ThunderboltFilled,
  EyeInvisibleOutlined,
  EyeTwoTone,
  ApiOutlined,
  LinkOutlined,
  ReloadOutlined,
  InfoCircleOutlined,
  StarFilled,
} from '@ant-design/icons';
import {
  getAiModels,
  createAiModel,
  updateAiModel,
  deleteAiModel,
  getModelCatalog,
  getAiProviders,
  upsertAiProvider,
  testAiProvider,
  getClonedVoices,
  deleteClonedVoice,
} from '../../api/aiModel';
import type {
  AiModel,
  AiProvider,
  ModelType,
  CatalogEntry,
  ModelCapabilities,
  ClonedVoice,
} from '../../api/aiModel';
import request from '../../api/request';
import { MINIMAX_VOICES } from './voices';

const { Text } = Typography;

// ── 静态映射 ─────────────────────────────────────────────────────────

const MODEL_TYPES: { value: ModelType; label: string; icon: string }[] = [
  { value: 'llm', label: '文本', icon: '🧠' },
  { value: 'image', label: '图像', icon: '🖼️' },
  { value: 'video', label: '视频', icon: '🎬' },
  { value: 'audio', label: '语音', icon: '🔊' },
  { value: 'lipsync', label: '对口型', icon: '👄' },
];

// 默认模型卡片定义 —— 每个 modelType 一张卡
const DEFAULT_SLOTS: { key: ModelType; title: string; icon: string; desc: string }[] = [
  { key: 'llm', title: '文案生成', icon: '📝', desc: '文案、回复、标题等文本生成' },
  { key: 'image', title: '图片生成', icon: '🖼️', desc: '封面、插图、配图等' },
  { key: 'video', title: '视频生成', icon: '🎬', desc: '图生视频、文生视频' },
  { key: 'audio', title: '语音合成', icon: '🔊', desc: '播报、配音' },
  { key: 'lipsync', title: '对口型', icon: '👄', desc: '视频口型同步' },
];

const PROVIDER_INFO: Record<
  string,
  { name: string; color: string; endpoint?: string; tutorial?: string; secretLabel?: string }
> = {
  ark: {
    name: '火山方舟（豆包）',
    color: 'volcano',
    endpoint: 'https://ark.cn-beijing.volces.com/api/v3',
    tutorial: 'https://www.volcengine.com/docs/82379/1099455',
  },
  bailian: {
    name: '阿里百炼',
    color: 'orange',
    endpoint: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    tutorial: 'https://help.aliyun.com/zh/dashscope/',
  },
  fal: {
    name: 'fal.ai',
    color: 'magenta',
    endpoint: 'https://fal.run',
    tutorial: 'https://fal.ai/dashboard/keys',
  },
  google: {
    name: 'Google AI Studio',
    color: 'blue',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
    tutorial: 'https://aistudio.google.com/apikey',
  },
  minimax: {
    name: 'MiniMax 海螺',
    color: 'purple',
    endpoint: 'https://api.minimaxi.com/v1',
    tutorial: 'https://platform.minimaxi.com/document/Fast%20access',
  },
  vidu: { name: 'Vidu', color: 'cyan', endpoint: 'https://api.vidu.cn/ent/v2', tutorial: 'https://platform.vidu.cn/' },
  openai: {
    name: 'OpenAI',
    color: 'green',
    endpoint: 'https://api.openai.com/v1',
    tutorial: 'https://platform.openai.com/api-keys',
  },
  zhipu: { name: '智谱 AI', color: 'geekblue', endpoint: 'https://open.bigmodel.cn/api/paas/v4', tutorial: 'https://open.bigmodel.cn/usercenter/apikeys' },
  deepseek: { name: 'DeepSeek', color: 'cyan', endpoint: 'https://api.deepseek.com/v1', tutorial: 'https://platform.deepseek.com/api_keys' },
  moonshot: { name: '月之暗面 Kimi', color: 'gold', endpoint: 'https://api.moonshot.cn/v1', tutorial: 'https://platform.moonshot.cn/console/api-keys' },
  volcengine: { name: '火山引擎视觉', color: 'red', secretLabel: 'Secret Key' },
  siliconflow: { name: '硅基流动', color: 'green', endpoint: 'https://api.siliconflow.cn/v1', tutorial: 'https://siliconflow.cn/' },
  xiangong: { name: '现工 AI', color: 'lime', endpoint: 'https://api.xiangong.ai/v1' },
  custom: { name: '自定义', color: 'default' },
};

const KNOWN_PROVIDERS_ALL = Object.keys(PROVIDER_INFO);

function providerLabel(p: string) {
  return PROVIDER_INFO[p]?.name || p;
}

function maskKey(k?: string) {
  if (!k) return '';
  if (k.length <= 10) return k.slice(0, 2) + '••••' + k.slice(-2);
  return k.slice(0, 4) + '••••••••••••••••' + k.slice(-4);
}

// ── 顶层页面 ────────────────────────────────────────────────────────

export default function AiModelPage() {
  const [models, setModels] = useState<AiModel[]>([]);
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingModel, setEditingModel] = useState<Partial<AiModel> | null>(null);
  const [addProviderOpen, setAddProviderOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [mRes, pRes, cRes] = await Promise.all([getAiModels(), getAiProviders(), getModelCatalog()]);
      if (mRes.data.code === 200) setModels(mRes.data.data);
      if (pRes.data.code === 200) setProviders(pRes.data.data);
      if (cRes.data.code === 200) setCatalog(cRes.data.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // provider key → AiProvider 索引
  const providerByKey = useMemo(() => {
    const m = new Map<string, AiProvider>();
    for (const p of providers) m.set(p.provider, p);
    return m;
  }, [providers]);

  // provider key → 模型列表
  const modelsByProvider = useMemo(() => {
    const m = new Map<string, AiModel[]>();
    for (const x of models) {
      const k = x.provider || 'custom';
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(x);
    }
    return m;
  }, [models]);

  // 实际在用的 provider 列表：已配 key 的 + 已有模型的
  const activeProviders = useMemo(() => {
    const set = new Set<string>();
    for (const p of providers) set.add(p.provider);
    for (const m of models) set.add(m.provider);
    return Array.from(set).sort();
  }, [providers, models]);

  // 未添加的厂商候选（添加按钮用）
  const availableProvidersForAdd = useMemo(() => {
    const cur = new Set(activeProviders);
    return KNOWN_PROVIDERS_ALL.filter((k) => !cur.has(k));
  }, [activeProviders]);

  return (
    <div>
      {/* 默认模型选择区 */}
      <DefaultModelSection
        models={models}
        onChange={async (modelType, modelId) => {
          // 先把同类型的取消默认
          await Promise.all(
            models
              .filter((m) => m.modelType === modelType && m.isDefault)
              .map((m) => updateAiModel(m.id, { isDefault: false })),
          );
          // 再把目标设为默认
          if (modelId) await updateAiModel(modelId, { isDefault: true });
          load();
        }}
      />

      {/* 厂商配置区 */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '24px 0 12px' }}>
        <h3 style={{ margin: 0 }}>厂商配置</h3>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={load}>
            刷新
          </Button>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setAddProviderOpen(true)}>
            添加厂商
          </Button>
        </Space>
      </div>

      {loading ? (
        <Skeleton active />
      ) : activeProviders.length === 0 ? (
        <Empty description="还没有任何厂商，先添加一家">
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setAddProviderOpen(true)}>
            添加厂商
          </Button>
        </Empty>
      ) : (
        <Row gutter={[16, 16]}>
          {activeProviders.map((pKey) => (
            <Col key={pKey} xs={24} lg={12}>
              <ProviderCard
                providerKey={pKey}
                provider={providerByKey.get(pKey)}
                models={modelsByProvider.get(pKey) || []}
                catalog={catalog}
                onChanged={load}
                onEditModel={(m) => setEditingModel(m)}
                onAddModel={(modelType) =>
                  setEditingModel({
                    provider: pKey,
                    modelType,
                    isEnabled: true,
                    isDefault: false,
                    endpoint: providerByKey.get(pKey)?.endpoint || PROVIDER_INFO[pKey]?.endpoint || '',
                    apiKey: providerByKey.get(pKey)?.apiKey || '',
                    apiSecret: providerByKey.get(pKey)?.apiSecret || '',
                  })
                }
              />
            </Col>
          ))}
        </Row>
      )}

      {/* 模型编辑弹窗 */}
      <ModelEditModal
        editing={editingModel}
        catalog={catalog}
        provider={editingModel?.provider ? providerByKey.get(editingModel.provider) : undefined}
        onClose={(reload) => {
          setEditingModel(null);
          if (reload) load();
        }}
      />

      {/* 添加厂商弹窗 */}
      <AddProviderModal
        open={addProviderOpen}
        availableProviders={availableProvidersForAdd}
        onClose={(reload) => {
          setAddProviderOpen(false);
          if (reload) load();
        }}
      />
    </div>
  );
}

// ── 默认模型区 ───────────────────────────────────────────────────────

function DefaultModelSection({
  models,
  onChange,
}: {
  models: AiModel[];
  onChange: (modelType: ModelType, modelId: number | null) => void;
}) {
  const { token } = theme.useToken();
  return (
    <Card
      title="默认模型"
      size="small"
      style={{ marginBottom: 8 }}
      extra={<Text type="secondary" style={{ fontSize: 12 }}>系统各处自动选用以下模型</Text>}
    >
      <Row gutter={[12, 12]}>
        {DEFAULT_SLOTS.map((slot) => {
          const candidates = models.filter((m) => m.modelType === slot.key && m.isEnabled);
          const current = candidates.find((m) => m.isDefault);
          return (
            <Col key={slot.key} xs={12} md={8} lg={Math.floor(24 / DEFAULT_SLOTS.length)}>
              <div
                style={{
                  border: `1px solid ${token.colorBorderSecondary}`,
                  borderRadius: 10,
                  padding: 10,
                  background: token.colorFillTertiary,
                  height: '100%',
                }}
              >
                <div style={{ fontSize: 13, color: token.colorTextSecondary, marginBottom: 2 }}>
                  {slot.icon} {slot.title}
                </div>
                <div style={{ fontSize: 11, color: token.colorTextTertiary, marginBottom: 8 }}>{slot.desc}</div>
                <Select
                  size="small"
                  style={{ width: '100%' }}
                  placeholder={candidates.length ? '请选择' : '尚无可用模型'}
                  disabled={candidates.length === 0}
                  value={current?.id}
                  allowClear
                  onChange={(v) => onChange(slot.key, v ?? null)}
                  options={candidates.map((m) => ({
                    value: m.id,
                    label: (
                      <span>
                        <Tag color={PROVIDER_INFO[m.provider]?.color || 'default'} style={{ marginRight: 4 }}>
                          {providerLabel(m.provider).slice(0, 4)}
                        </Tag>
                        {m.name}
                      </span>
                    ),
                  }))}
                />
              </div>
            </Col>
          );
        })}
      </Row>
    </Card>
  );
}

// ── Provider 卡片 ──────────────────────────────────────────────────

function ProviderCard({
  providerKey,
  provider,
  models,
  catalog,
  onChanged,
  onEditModel,
  onAddModel,
}: {
  providerKey: string;
  provider?: AiProvider;
  models: AiModel[];
  catalog: CatalogEntry[];
  onChanged: () => void;
  onEditModel: (m: AiModel) => void;
  onAddModel: (modelType: ModelType) => void;
}) {
  const { token } = theme.useToken();
  const [keyOpen, setKeyOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [activeTab, setActiveTab] = useState<ModelType>('llm');
  const info = PROVIDER_INFO[providerKey] || { name: providerKey, color: 'default' };

  const apiKey = provider?.apiKey || '';
  const connected = !!apiKey;

  const handleTest = async () => {
    setTesting(true);
    try {
      const r = await testAiProvider(providerKey);
      if (r.data.code === 200) {
        const ids = r.data.data?.modelIds || [];
        Modal.success({
          title: `${info.name} 连接成功`,
          width: 560,
          content: (
            <div>
              <div style={{ color: '#666', marginBottom: 8, fontSize: 12 }}>{r.data.data?.url}</div>
              <div
                style={{
                  maxHeight: 220,
                  overflow: 'auto',
                  fontFamily: 'monospace',
                  fontSize: 12,
                  background: '#f5f5f5',
                  padding: 8,
                  borderRadius: 4,
                }}
              >
                {ids.length ? ids.map((id) => <div key={id}>{id}</div>) : <div style={{ color: '#999' }}>(空)</div>}
              </div>
            </div>
          ),
        });
      } else {
        message.error(r.data.message || '连接失败');
      }
    } finally {
      setTesting(false);
    }
  };

  const toggleModel = async (m: AiModel) => {
    const r = await updateAiModel(m.id, { isEnabled: !m.isEnabled });
    if (r.data.code === 200) onChanged();
  };

  const deleteModel = async (m: AiModel) => {
    const r = await deleteAiModel(m.id);
    if (r.data.code === 200) onChanged();
  };

  const modelsOfType = (t: ModelType) => models.filter((m) => m.modelType === t);

  // 决定显示哪些 tab：catalog 里这家有的类型 + 当前已添加的
  const visibleTypes = useMemo(() => {
    const set = new Set<ModelType>();
    catalog.filter((e) => e.provider === providerKey).forEach((e) => set.add(e.modelType));
    models.forEach((m) => set.add(m.modelType as ModelType));
    if (set.size === 0) MODEL_TYPES.forEach((t) => set.add(t.value));
    return MODEL_TYPES.filter((t) => set.has(t.value));
  }, [catalog, providerKey, models]);

  useEffect(() => {
    if (!visibleTypes.find((t) => t.value === activeTab) && visibleTypes[0]) {
      setActiveTab(visibleTypes[0].value);
    }
  }, [visibleTypes, activeTab]);

  return (
    <Card
      size="small"
      bodyStyle={{ padding: 12 }}
      title={
        <Space>
          <Tag color={info.color} style={{ marginRight: 0 }}>
            {info.name}
          </Tag>
          {connected ? (
            <Tooltip title="已配置 API Key">
              <ThunderboltFilled style={{ color: '#52c41a' }} />
            </Tooltip>
          ) : (
            <Tooltip title="未配置">
              <ApiOutlined style={{ color: '#d9d9d9' }} />
            </Tooltip>
          )}
        </Space>
      }
      extra={
        <Space size={4}>
          <Button size="small" icon={<ThunderboltOutlined />} loading={testing} disabled={!connected} onClick={handleTest}>
            测试连接
          </Button>
          {info.tutorial && (
            <Tooltip title="开通教程">
              <Button size="small" icon={<LinkOutlined />} onClick={() => window.open(info.tutorial, '_blank')}>
                教程
              </Button>
            </Tooltip>
          )}
        </Space>
      }
    >
      {/* API Key 行 */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 0',
          marginBottom: 8,
          borderBottom: `1px solid ${token.colorBorderSecondary}`,
        }}
      >
        <span style={{ fontSize: 13, color: token.colorTextSecondary, flex: '0 0 60px' }}>API Key</span>
        {connected ? (
          <>
            <span style={{ flex: 1, fontFamily: 'monospace', fontSize: 12, color: token.colorTextTertiary }}>
              {maskKey(apiKey)}
            </span>
            <Button size="small" type="link" onClick={() => setKeyOpen(true)}>
              修改
            </Button>
          </>
        ) : (
          <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => setKeyOpen(true)}>
            连接
          </Button>
        )}
      </div>

      {/* 类型 Tab */}
      <Tabs
        size="small"
        activeKey={activeTab}
        onChange={(k) => setActiveTab(k as ModelType)}
        items={visibleTypes.map((t) => ({
          key: t.value,
          label: (
            <span>
              {t.icon} {t.label}{' '}
              {modelsOfType(t.value).length > 0 && <Text type="secondary">{modelsOfType(t.value).length}</Text>}
            </span>
          ),
        }))}
        tabBarExtraContent={
          <Button size="small" icon={<PlusOutlined />} onClick={() => onAddModel(activeTab)}>
            添加
          </Button>
        }
      />

      {/* MiniMax 音色面板：仅在音频 Tab + MiniMax 厂商时出现 */}
      {activeTab === 'audio' && providerKey === 'minimax' && (
        <MiniMaxVoicePanel provider={provider} onChanged={onChanged} />
      )}

      <div style={{ maxHeight: 280, overflowY: 'auto' }}>
        {modelsOfType(activeTab).length === 0 ? (
          <div style={{ padding: '24px 0', textAlign: 'center', color: '#aaa', fontSize: 13 }}>
            尚未添加 {MODEL_TYPES.find((t) => t.value === activeTab)?.label} 模型
          </div>
        ) : (
          modelsOfType(activeTab).map((m) => (
            <ModelRow
              key={m.id}
              model={m}
              onToggle={() => toggleModel(m)}
              onEdit={() => onEditModel(m)}
              onDelete={() => deleteModel(m)}
            />
          ))
        )}
      </div>

      {/* API Key 编辑弹窗 */}
      <ApiKeyModal
        open={keyOpen}
        providerKey={providerKey}
        initial={provider}
        onClose={(reload) => {
          setKeyOpen(false);
          if (reload) onChanged();
        }}
      />
    </Card>
  );
}

// ── 模型行 ───────────────────────────────────────────────────────────

function ModelRow({
  model,
  onToggle,
  onEdit,
  onDelete,
}: {
  model: AiModel;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { token } = theme.useToken();
  const caps = (model.capabilities || {}) as ModelCapabilities;
  const nsCap = (caps[model.modelType] || {}) as Record<string, unknown>;
  const capLine: string[] = [];
  if (model.modelType === 'video') {
    const v = nsCap as { durationOptions?: number[]; resolutionOptions?: string[] };
    if (v.durationOptions?.length) capLine.push(`${v.durationOptions.join('/')}s`);
    if (v.resolutionOptions?.length) capLine.push(v.resolutionOptions.join('/'));
  } else if (model.modelType === 'image') {
    const v = nsCap as { resolutionOptions?: string[] };
    if (v.resolutionOptions?.length) capLine.push(v.resolutionOptions.join('/'));
  }

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 4px',
        borderBottom: `1px dashed ${token.colorBorderSecondary}`,
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 500 }}>
          <span>{model.name}</span>
          {model.isDefault && (
            <Tag color="gold" icon={<StarFilled />} style={{ fontSize: 10, padding: '0 4px' }}>
              默认
            </Tag>
          )}
          {capLine.length > 0 && (
            <Text type="secondary" style={{ fontSize: 11 }}>
              {capLine.join(' · ')}
            </Text>
          )}
        </div>
        <div style={{ fontSize: 11, color: '#999', fontFamily: 'monospace', marginTop: 2 }}>
          {model.modelId || '(未填 model id)'}
        </div>
      </div>
      <Switch
        size="small"
        checked={model.isEnabled}
        onChange={onToggle}
        checkedChildren={<CheckCircleOutlined />}
        unCheckedChildren={<CloseCircleOutlined />}
      />
      <Tooltip title="编辑">
        <Button size="small" type="text" icon={<EditOutlined />} onClick={onEdit} />
      </Tooltip>
      <Popconfirm title="确认删除？" onConfirm={onDelete}>
        <Button size="small" type="text" danger icon={<DeleteOutlined />} />
      </Popconfirm>
    </div>
  );
}

// ── API Key 编辑弹窗 ───────────────────────────────────────────────

function ApiKeyModal({
  open,
  providerKey,
  initial,
  onClose,
}: {
  open: boolean;
  providerKey: string;
  initial?: AiProvider;
  onClose: (reload?: boolean) => void;
}) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const info = PROVIDER_INFO[providerKey] || { name: providerKey };

  useEffect(() => {
    if (open) {
      form.setFieldsValue({
        apiKey: initial?.apiKey || '',
        apiSecret: initial?.apiSecret || '',
        endpoint: initial?.endpoint || info.endpoint || '',
      });
    }
  }, [open, initial, info, form]);

  const handleSave = async () => {
    const v = await form.validateFields();
    setSaving(true);
    try {
      const r = await upsertAiProvider(providerKey, {
        name: info.name,
        apiKey: v.apiKey,
        apiSecret: v.apiSecret || '',
        endpoint: v.endpoint || '',
      });
      if (r.data.code === 200) {
        message.success('已保存');
        onClose(true);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={`${info.name} 凭据`} open={open} onCancel={() => onClose()} onOk={handleSave} confirmLoading={saving} destroyOnClose>
      <Form form={form} layout="vertical" style={{ marginTop: 12 }}>
        <Form.Item label="API Key" name="apiKey" rules={[{ required: true, message: '请输入 API Key' }]}>
          <Input.Password iconRender={(v) => (v ? <EyeTwoTone /> : <EyeInvisibleOutlined />)} />
        </Form.Item>
        {(providerKey === 'volcengine' || providerKey === 'custom') && (
          <Form.Item label={info.secretLabel || 'API Secret'} name="apiSecret">
            <Input.Password iconRender={(v) => (v ? <EyeTwoTone /> : <EyeInvisibleOutlined />)} />
          </Form.Item>
        )}
        <Form.Item label="接口地址（Endpoint）" name="endpoint">
          <Input placeholder="https://..." />
        </Form.Item>
        {info.tutorial && (
          <Text type="secondary" style={{ fontSize: 12 }}>
            <InfoCircleOutlined /> 不知道如何获取 Key？
            <a href={info.tutorial} target="_blank" rel="noreferrer" style={{ marginLeft: 4 }}>
              查看开通教程
            </a>
          </Text>
        )}
      </Form>
    </Modal>
  );
}

// ── 添加厂商弹窗 ───────────────────────────────────────────────────

function AddProviderModal({
  open,
  availableProviders,
  onClose,
}: {
  open: boolean;
  availableProviders: string[];
  onClose: (reload?: boolean) => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [customKey, setCustomKey] = useState('');
  const [saving, setSaving] = useState(false);

  const handleAdd = async () => {
    const key = selected === 'custom' ? customKey.trim() : selected;
    if (!key) {
      message.warning('请选择或填入厂商标识');
      return;
    }
    setSaving(true);
    try {
      const r = await upsertAiProvider(key, {
        name: PROVIDER_INFO[key]?.name || key,
        endpoint: PROVIDER_INFO[key]?.endpoint || '',
      });
      if (r.data.code === 200) {
        message.success('已添加，请配置 API Key');
        setSelected(null);
        setCustomKey('');
        onClose(true);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="添加厂商" open={open} onCancel={() => onClose()} onOk={handleAdd} confirmLoading={saving} destroyOnClose>
      <div style={{ marginTop: 8 }}>
        <Select
          style={{ width: '100%' }}
          placeholder="选择厂商"
          showSearch
          optionFilterProp="label"
          value={selected}
          onChange={(v) => setSelected(v)}
          options={availableProviders.map((p) => ({
            label: PROVIDER_INFO[p]?.name || p,
            value: p,
          }))}
        />
        {selected === 'custom' && (
          <Input
            style={{ marginTop: 8 }}
            placeholder="自定义厂商标识，如 my-llm"
            value={customKey}
            onChange={(e) => setCustomKey(e.target.value)}
          />
        )}
      </div>
    </Modal>
  );
}

// ── 模型添加/编辑 弹窗 ────────────────────────────────────────────

function ModelEditModal({
  editing,
  catalog,
  provider,
  onClose,
}: {
  editing: Partial<AiModel> | null;
  catalog: CatalogEntry[];
  provider?: AiProvider;
  onClose: (reload?: boolean) => void;
}) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [modelType, setModelType] = useState<ModelType>('llm');

  useEffect(() => {
    if (!editing) return;
    const mt = (editing.modelType || 'llm') as ModelType;
    setModelType(mt);
    const cap = editing.capabilities || {};
    const nsCap = (cap[mt] || {}) as Record<string, unknown>;
    form.setFieldsValue({
      modelType: mt,
      name: editing.name || '',
      modelId: editing.modelId || '',
      isDefault: editing.isDefault || false,
      isEnabled: editing.isEnabled !== false,
      _cap: nsCap,
    });
  }, [editing, form]);

  const providerKey = editing?.provider || '';

  const modelIdOptions = useMemo(() => {
    return catalog
      .filter((e) => e.modelType === modelType && e.provider === providerKey)
      .map((e) => ({ value: e.modelId, label: e.modelId }));
  }, [catalog, modelType, providerKey]);

  const onModelIdChange = (val: string) => {
    const hit = catalog.find((e) => e.modelType === modelType && e.provider === providerKey && e.modelId === val);
    if (hit?.capabilities) {
      const ns = (hit.capabilities[modelType] || {}) as Record<string, unknown>;
      form.setFieldValue('_cap', ns);
      if (!form.getFieldValue('name')) {
        form.setFieldValue('name', val);
      }
    }
  };

  const handleSave = async () => {
    const v = await form.validateFields();
    setSaving(true);
    try {
      const cap: ModelCapabilities = {};
      if (v._cap && Object.keys(v._cap).length) {
        cap[v.modelType as ModelType] = v._cap;
      }
      const payload: Partial<AiModel> & { name: string; provider: string; modelType: ModelType } = {
        name: v.name,
        modelType: v.modelType,
        provider: providerKey,
        modelId: v.modelId,
        apiKey: provider?.apiKey || '',
        apiSecret: provider?.apiSecret || '',
        endpoint: provider?.endpoint || '',
        capabilities: cap,
        isDefault: v.isDefault,
        isEnabled: v.isEnabled,
      };
      const r = editing?.id ? await updateAiModel(editing.id, payload) : await createAiModel(payload);
      if (r.data.code === 200) {
        message.success(editing?.id ? '更新成功' : '添加成功');
        onClose(true);
      } else {
        message.error(r.data.message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`${editing?.id ? '编辑' : '添加'}模型 · ${PROVIDER_INFO[providerKey]?.name || providerKey}`}
      open={!!editing}
      onOk={handleSave}
      onCancel={() => onClose()}
      confirmLoading={saving}
      width={620}
      destroyOnClose
    >
      <Form form={form} layout="vertical" style={{ marginTop: 8 }}>
        <Form.Item label="类型" name="modelType" rules={[{ required: true }]}>
          <Select
            options={MODEL_TYPES.map((t) => ({ label: `${t.icon} ${t.label}`, value: t.value }))}
            onChange={(v) => {
              setModelType(v as ModelType);
              form.setFieldValue('_cap', {});
            }}
          />
        </Form.Item>

        <Form.Item label="模型 ID" name="modelId" rules={[{ required: true, message: '请填写或选择 model id' }]}>
          <AutoComplete
            options={modelIdOptions}
            placeholder="选已知或自定义"
            onChange={onModelIdChange}
            filterOption={(input, option) =>
              (option?.value ?? '').toString().toLowerCase().includes(input.toLowerCase())
            }
          />
        </Form.Item>

        <Form.Item label="展示名称" name="name" rules={[{ required: true, message: '请输入名称' }]}>
          <Input placeholder="如 Doubao Seedance 1.0 Pro" />
        </Form.Item>

        <CapabilityFields modelType={modelType} form={form} />

        <Space size="large" style={{ marginTop: 8 }}>
          <Form.Item label="设为该类型默认" name="isDefault" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Switch />
          </Form.Item>
          <Form.Item label="启用" name="isEnabled" valuePropName="checked" style={{ marginBottom: 0 }}>
            <Switch />
          </Form.Item>
        </Space>
      </Form>
    </Modal>
  );
}

function CapabilityFields({ modelType, form }: { modelType: ModelType; form: any }) {
  const arrayField = (
    name: string,
    label: string,
    type: 'string' | 'number' | 'boolean' = 'string',
  ) => (
    <Form.Item label={label} name={['_cap', name]}>
      <Select
        mode="tags"
        placeholder={`输入或选择 ${label}`}
        allowClear
        tokenSeparators={[',', ' ']}
        onChange={(vals: unknown[]) => {
          let converted: unknown[] = vals;
          if (type === 'number') converted = vals.map((x) => Number(x)).filter(Number.isFinite);
          else if (type === 'boolean') converted = vals.map((x) => x === true || x === 'true');
          form.setFieldValue(['_cap', name], converted);
        }}
      />
    </Form.Item>
  );

  if (modelType === 'video') {
    return (
      <>
        {arrayField('durationOptions', '时长（秒）', 'number')}
        {arrayField('resolutionOptions', '分辨率')}
        {arrayField('fpsOptions', '帧率', 'number')}
        {arrayField('generationModeOptions', '生成模式')}
        <Space size="large">
          <Form.Item label="支持首尾帧" name={['_cap', 'firstlastframe']} valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item label="支持音轨" name={['_cap', 'supportGenerateAudio']} valuePropName="checked">
            <Switch />
          </Form.Item>
        </Space>
      </>
    );
  }
  if (modelType === 'image') return arrayField('resolutionOptions', '分辨率');
  if (modelType === 'audio')
    return (
      <>
        {arrayField('voiceOptions', '音色')}
        {arrayField('rateOptions', '语速')}
      </>
    );
  if (modelType === 'llm') return arrayField('reasoningEffortOptions', '推理深度');
  if (modelType === 'lipsync') return arrayField('modeOptions', '模式');
  return null;
}

// ── MiniMax 音色面板 ────────────────────────────────────────────────

function MiniMaxVoicePanel({
  provider,
  onChanged,
}: {
  provider?: AiProvider;
  onChanged: () => void;
}) {
  const [voices, setVoices] = useState<ClonedVoice[]>([]);
  const [defaultVoice, setDefaultVoice] = useState<string>('');
  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneFile, setCloneFile] = useState<File | null>(null);
  const [cloneName, setCloneName] = useState('');
  const [cloning, setCloning] = useState(false);
  const [saving, setSaving] = useState(false);

  const fetchVoices = async () => {
    try {
      const r = await getClonedVoices('minimax');
      if (r.data.code === 200) setVoices(r.data.data || []);
    } catch {}
  };

  useEffect(() => {
    fetchVoices();
    const extras = (provider?.extras || {}) as Record<string, unknown>;
    setDefaultVoice((extras.defaultVoiceId as string) || '');
  }, [provider]);

  const handleSetDefault = async (vid: string) => {
    if (vid === defaultVoice) return;
    setSaving(true);
    try {
      const extras = { ...(provider?.extras || {}), defaultVoiceId: vid } as Record<string, unknown>;
      const r = await upsertAiProvider('minimax', { extras });
      if (r.data.code === 200) {
        setDefaultVoice(vid);
        message.success('已设为默认音色');
        onChanged();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleClone = async () => {
    if (!cloneFile) { message.warning('请先选择音频文件'); return; }
    setCloning(true);
    try {
      const fd = new FormData();
      fd.append('file', cloneFile);
      fd.append('provider', 'minimax');
      if (cloneName.trim()) fd.append('voiceName', cloneName.trim());
      const r = await request.post('/api/ai-model/voice-clone', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120000,
      });
      if (r.data.code === 200) {
        message.success(`克隆成功！voice_id: ${r.data.data?.voiceId}`);
        setCloneOpen(false);
        setCloneFile(null);
        setCloneName('');
        fetchVoices();
        onChanged();
      } else {
        message.error(r.data.message || '克隆失败');
      }
    } finally {
      setCloning(false);
    }
  };

  const handleDeleteVoice = async (voiceId: string) => {
    const r = await deleteClonedVoice('minimax', voiceId);
    if (r.data.code === 200) {
      message.success('已删除');
      if (defaultVoice === voiceId) handleSetDefault('');
      fetchVoices();
    }
  };

  return (
    <div style={{
      padding: 10, marginBottom: 8,
      background: '#fff7e6', border: '1px solid #ffe1a8', borderRadius: 6,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Text strong style={{ fontSize: 12 }}>🎤 默认音色（所有 TTS 调用使用）</Text>
        <Select
          size="small"
          style={{ flex: 1, minWidth: 240, maxWidth: 380 }}
          placeholder="选择音色（默认 少女）"
          value={defaultVoice || undefined}
          allowClear
          showSearch
          optionFilterProp="label"
          loading={saving}
          onChange={(v) => handleSetDefault(v || '')}
          options={[
            ...(voices.length > 0
              ? [{
                  label: '🎤 我的克隆音色',
                  options: voices.map((v) => ({ label: v.name, value: v.voiceId })),
                }]
              : []),
            {
              label: '🔊 MiniMax 系统音色',
              options: MINIMAX_VOICES.map((v) => ({
                label: `${v.name} (${v.lang})`,
                value: v.voiceId,
              })),
            },
          ]}
        />
        <Button size="small" type="primary" ghost onClick={() => setCloneOpen(true)}>
          + 克隆我的声音
        </Button>
      </div>

      {voices.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <Text type="secondary" style={{ fontSize: 11 }}>已克隆：</Text>
          <Space wrap size={4} style={{ marginLeft: 6 }}>
            {voices.map((v) => (
              <Tag
                key={v.voiceId}
                color={defaultVoice === v.voiceId ? 'gold' : 'default'}
                closable
                onClose={(e) => { e.preventDefault(); handleDeleteVoice(v.voiceId); }}
              >
                {v.name}
              </Tag>
            ))}
          </Space>
        </div>
      )}

      <Modal
        title="克隆我的声音"
        open={cloneOpen}
        onOk={handleClone}
        onCancel={() => { setCloneOpen(false); setCloneFile(null); setCloneName(''); }}
        confirmLoading={cloning}
        okText="开始克隆"
        cancelText="取消"
      >
        <Text type="secondary" style={{ fontSize: 12 }}>
          上传录音 mp3 / m4a / wav，10 秒 ~ 5 分钟，清晰单人朗读效果最好。
          需要先在「MiniMax 卡片」头部填好 API Key。
        </Text>
        <Form layout="vertical" style={{ marginTop: 12 }}>
          <Form.Item label="音色名称">
            <Input value={cloneName} onChange={(e) => setCloneName(e.target.value)} placeholder="例：我自己 / 老婆的声音" />
          </Form.Item>
          <Form.Item label="录音文件">
            <Upload.Dragger
              beforeUpload={(f) => {
                if (f.size > 20 * 1024 * 1024) { message.error('文件需小于 20MB'); return Upload.LIST_IGNORE; }
                if (!/\.(mp3|m4a|wav)$/i.test(f.name)) { message.error('仅支持 mp3 / m4a / wav'); return Upload.LIST_IGNORE; }
                setCloneFile(f as unknown as File);
                return false;
              }}
              fileList={cloneFile ? [{ uid: '1', name: cloneFile.name, status: 'done' } as any] : []}
              onRemove={() => setCloneFile(null)}
              maxCount={1}
              accept=".mp3,.m4a,.wav"
            >
              <p style={{ fontSize: 13 }}>点击或拖拽音频到此</p>
              <p style={{ fontSize: 11, color: '#999' }}>10 秒 ~ 5 分钟，建议清晰单人朗读</p>
            </Upload.Dragger>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
