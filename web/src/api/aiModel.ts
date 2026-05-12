import request from './request';

export type ModelType = 'llm' | 'image' | 'video' | 'audio' | 'lipsync';

export interface LLMCapabilities {
  reasoningEffortOptions?: string[];
}
export interface ImageCapabilities {
  resolutionOptions?: string[];
}
export interface VideoCapabilities {
  generationModeOptions?: string[];
  generateAudioOptions?: boolean[];
  durationOptions?: number[];
  fpsOptions?: number[];
  resolutionOptions?: string[];
  firstlastframe?: boolean;
  supportGenerateAudio?: boolean;
}
export interface AudioCapabilities {
  voiceOptions?: string[];
  rateOptions?: string[];
}
export interface LipSyncCapabilities {
  modeOptions?: string[];
}
export interface ModelCapabilities {
  llm?: LLMCapabilities;
  image?: ImageCapabilities;
  video?: VideoCapabilities;
  audio?: AudioCapabilities;
  lipsync?: LipSyncCapabilities;
}

export interface AiModel {
  id: number;
  name: string;
  modelType: ModelType;
  provider: string;
  modelId: string;
  apiKey: string;
  apiSecret: string;
  endpoint: string;
  capabilities: ModelCapabilities;
  extras: Record<string, unknown>;
  isDefault: boolean;
  isEnabled: boolean;
  config: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface AiModelFormData {
  name: string;
  modelType: ModelType;
  provider: string;
  modelId?: string;
  apiKey?: string;
  apiSecret?: string;
  endpoint?: string;
  capabilities?: ModelCapabilities;
  extras?: Record<string, unknown>;
  isDefault?: boolean;
  isEnabled?: boolean;
}

export interface CatalogEntry {
  modelType: ModelType;
  provider: string;
  modelId: string;
  capabilities?: ModelCapabilities;
}

export function getAiModels(modelType?: ModelType) {
  return request.get<{ code: number; message: string; data: AiModel[] }>(
    '/api/ai-model',
    { params: modelType ? { modelType } : undefined },
  );
}

export function createAiModel(data: AiModelFormData) {
  return request.post<{ code: number; message: string; data: AiModel }>('/api/ai-model', data);
}

export function updateAiModel(id: number, data: Partial<AiModelFormData>) {
  return request.put<{ code: number; message: string; data: AiModel }>(`/api/ai-model/${id}`, data);
}

export function deleteAiModel(id: number) {
  return request.delete<{ code: number; message: string; data: null }>(`/api/ai-model/${id}`);
}

export function getModelCatalog() {
  return request.get<{ code: number; message: string; data: CatalogEntry[] }>('/api/ai-model/catalog');
}

export function lookupCatalog(modelType: ModelType, provider: string, modelId: string) {
  return request.get<{ code: number; message: string; data: CatalogEntry | null }>(
    '/api/ai-model/catalog/lookup',
    { params: { modelType, provider, modelId } },
  );
}

export function probeApiKey(data: { endpoint: string; apiKey: string }) {
  return request.post<{
    code: number;
    message: string;
    data: { url?: string; status?: number; modelIds?: string[] } | null;
  }>('/api/ai-model/probe', data);
}

// ── AiProvider ─────────────────────────────────────────────────────

export interface AiProvider {
  provider: string;
  name: string;
  apiKey: string;
  apiSecret: string;
  endpoint: string;
  extras: Record<string, unknown>;
  isHidden: boolean;
  createdAt: string;
  updatedAt: string;
}

export function getAiProviders() {
  return request.get<{ code: number; message: string; data: AiProvider[] }>('/api/ai-provider');
}

export function upsertAiProvider(provider: string, data: Partial<AiProvider>) {
  return request.put<{ code: number; message: string; data: AiProvider }>(
    `/api/ai-provider/${provider}`,
    data,
  );
}

export function testAiProvider(provider: string, override?: { endpoint?: string; apiKey?: string }) {
  return request.post<{
    code: number;
    message: string;
    data: { url?: string; status?: number; modelIds?: string[]; body?: string } | null;
  }>(`/api/ai-provider/${provider}/test`, override || {});
}

// ── 音色克隆 (MiniMax) ────────────────────────────────────────────

export interface ClonedVoice {
  voiceId: string;
  name: string;
  provider: string;
  createdAt: string;
}

export function getClonedVoices(provider?: string) {
  return request.get<{ code: number; message: string; data: ClonedVoice[] }>(
    '/api/ai-model/voices',
    { params: provider ? { provider } : undefined },
  );
}

export function deleteClonedVoice(provider: string, voiceId: string) {
  return request.delete<{ code: number; message: string; data: null }>(
    `/api/ai-model/voices/${provider}/${encodeURIComponent(voiceId)}`,
  );
}
