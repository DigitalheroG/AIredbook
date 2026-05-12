import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { getUserId } from '../lib/auth-context';
import { stripReasoning, joinOpenAIUrl } from '../lib/llm-text';
import axios from 'axios';
import path from 'path';
import fs from 'fs';
import { spawn } from 'child_process';
import { config } from '../config';
import { publishNoteToXHS } from '../services/xhs-publish.service';

const router = Router();

// ── 走用户配置的模型（OpenAI 兼容协议）──────────────────────────────

type ModelType = 'llm' | 'image' | 'video' | 'audio' | 'lipsync';

interface ResolvedModel {
  id: number;
  userId: number;
  name: string;
  provider: string;
  modelId: string;
  apiKey: string;
  endpoint: string;
}

async function resolveUserModel(userId: number, modelType: ModelType): Promise<ResolvedModel | null> {
  // 优先默认模型，再回落到任一启用的同类型模型
  const m =
    (await prisma.aiModel.findFirst({ where: { userId, modelType, isDefault: true, isEnabled: true } })) ||
    (await prisma.aiModel.findFirst({
      where: { userId, modelType, isEnabled: true },
      orderBy: { updatedAt: 'desc' },
    }));
  if (!m) return null;

  // 凭据优先 AiProvider，回落 AiModel 行
  const prov = await prisma.aiProvider.findUnique({
    where: { userId_provider: { userId, provider: m.provider } },
  });
  const apiKey = prov?.apiKey || m.apiKey || '';
  const endpoint = (prov?.endpoint || m.endpoint || '').replace(/\/+$/, '');
  if (!apiKey || !endpoint) return null;
  return {
    id: m.id,
    userId: m.userId,
    name: m.name,
    provider: m.provider,
    modelId: m.modelId || m.name,
    apiKey,
    endpoint,
  };
}

async function chatCompletionWithModel(rm: ResolvedModel, messages: unknown[]): Promise<string> {
  const url = joinOpenAIUrl(rm.endpoint, 'chat/completions');
  const r = await axios.post(
    url,
    {
      model: rm.modelId,
      messages,
      temperature: 0.8,
      max_tokens: 4096, // 留足推理模型的 think 段空间
    },
    {
      headers: { Authorization: `Bearer ${rm.apiKey}`, 'Content-Type': 'application/json' },
      timeout: 90000,
      validateStatus: () => true,
    },
  );
  if (r.status < 200 || r.status >= 300) {
    const body = typeof r.data === 'string' ? r.data.slice(0, 400) : JSON.stringify(r.data).slice(0, 400);
    throw new Error(`HTTP ${r.status}: ${body}`);
  }
  const c = r.data?.choices?.[0]?.message?.content;
  let raw = '';
  if (typeof c === 'string') raw = c;
  else if (Array.isArray(c)) raw = c.map((p: any) => (typeof p === 'string' ? p : p?.text || '')).join('');
  else throw new Error('模型未返回内容');
  const cleaned = stripReasoning(raw);
  if (!cleaned) {
    // 整段都是 think、被截断了 → 提示用户
    throw new Error('模型只返回了思考过程没出最终答案，可能 max_tokens 不够或该推理模型不适合改写场景');
  }
  return cleaned;
}

// 把任意 remote URL / data URL 落到本地 uploads/generated/，返回 /uploads/... 持久化路径
async function persistMedia(rawUrl: string, prefix = 'gen', extHint = 'png'): Promise<string> {
  const dir = path.join(config.uploadDir, 'generated');
  fs.mkdirSync(dir, { recursive: true });

  let buf: Buffer;
  let ext = extHint;

  if (rawUrl.startsWith('data:')) {
    // data:image/png;base64,xxxx
    const m = /^data:([^;,]+)?(?:;base64)?,(.+)$/.exec(rawUrl);
    if (!m) throw new Error('无法解析 data URL');
    const mime = m[1] || 'image/png';
    ext = mime.split('/')[1] || extHint;
    const isB64 = rawUrl.includes(';base64,');
    buf = isB64 ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]), 'utf8');
  } else if (rawUrl.startsWith('/uploads/')) {
    // 已经是本地了
    return rawUrl;
  } else {
    // 远程 URL：拉下来
    const resp = await axios.get(rawUrl, { responseType: 'arraybuffer', timeout: 120000, validateStatus: () => true });
    if (resp.status < 200 || resp.status >= 300) {
      throw new Error(`下载图片失败 HTTP ${resp.status}`);
    }
    buf = Buffer.from(resp.data);
    const ct = String(resp.headers?.['content-type'] || '');
    if (ct.includes('jpeg') || ct.includes('jpg')) ext = 'jpg';
    else if (ct.includes('webp')) ext = 'webp';
    else if (ct.includes('gif')) ext = 'gif';
    else if (ct.includes('mp4')) ext = 'mp4';
    else if (ct.includes('mp3') || ct.includes('mpeg')) ext = 'mp3';
    else if (ct.includes('png')) ext = 'png';
  }

  const fname = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  fs.writeFileSync(path.join(dir, fname), buf);
  return `/uploads/generated/${fname}`;
}

async function generateImageWithModel(rm: ResolvedModel, prompt: string): Promise<string> {
  // 大部分图像 API 走 OpenAI /v1/images/generations 兼容接口
  const url = joinOpenAIUrl(rm.endpoint, 'images/generations');
  const r = await axios.post(
    url,
    { model: rm.modelId, prompt, n: 1, size: '1024x1024' },
    {
      headers: { Authorization: `Bearer ${rm.apiKey}`, 'Content-Type': 'application/json' },
      timeout: 120000,
      validateStatus: () => true,
    },
  );
  if (r.status < 200 || r.status >= 300) {
    const body = typeof r.data === 'string' ? r.data.slice(0, 400) : JSON.stringify(r.data).slice(0, 400);
    throw new Error(`HTTP ${r.status}: ${body}`);
  }
  // OpenAI 兼容：data[0].url 或 data[0].b64_json
  const item = r.data?.data?.[0];
  let raw: string | undefined;
  if (item?.url) raw = item.url;
  else if (item?.b64_json) raw = `data:image/png;base64,${item.b64_json}`;
  else if (r.data?.output?.results?.[0]?.url) raw = r.data.output.results[0].url;
  if (!raw) throw new Error('图像接口未返回 URL/b64：' + JSON.stringify(r.data).slice(0, 300));

  // ★ 关键：远程 URL 大部分是临时的（1-24h 过期），下载到本地，返回持久化路径
  try {
    return await persistMedia(raw, 'img', 'png');
  } catch (e) {
    // 落地失败时回落原 URL（至少当前会话可用）
    console.warn('[generateImage] persist failed, fallback to remote url:', e instanceof Error ? e.message : e);
    return raw;
  }
}

// ── 语音合成 TTS（OpenAI 兼容 /v1/audio/speech，百炼 /api/v1/services/aigc/multimodal-generation）─────

async function generateAudioWithModel(rm: ResolvedModel, text: string, voice?: string): Promise<string> {
  const isBailian = rm.provider === 'bailian' || rm.endpoint.includes('dashscope');
  const isMiniMax = rm.provider === 'minimax' || rm.endpoint.includes('minimax');
  let buf: Buffer;
  let ext = 'mp3';

  // 没传 voice 时，从 provider extras 读默认音色（用户在 模型管理 → 语音 里设的）
  let chosenVoice = voice;
  if (!chosenVoice) {
    try {
      const prov = await prisma.aiProvider.findFirst({
        where: { userId: rm.userId, provider: rm.provider },
      });
      if (prov?.extras) {
        const ex = JSON.parse(prov.extras);
        if (typeof ex.defaultVoiceId === 'string') chosenVoice = ex.defaultVoiceId;
      }
    } catch {}
  }

  if (isMiniMax) {
    // MiniMax T2A v2 同步接口：返回 hex 编码的音频
    const baseHost = rm.endpoint.replace(/\/v1\/?$/, '').replace(/\/+$/, '');
    const url = `${baseHost}/v1/t2a_v2`;
    const r = await axios.post(
      url,
      {
        model: rm.modelId || 'speech-02-hd',
        text,
        stream: false,
        voice_setting: {
          voice_id: chosenVoice || 'female-shaonv',
          speed: 1,
          vol: 1,
          pitch: 0,
        },
        audio_setting: {
          sample_rate: 32000,
          bitrate: 128000,
          format: 'mp3',
          channel: 1,
        },
      },
      {
        headers: { Authorization: `Bearer ${rm.apiKey}`, 'Content-Type': 'application/json' },
        timeout: 60000,
        validateStatus: () => true,
      },
    );
    if (r.status < 200 || r.status >= 300) {
      throw new Error(`MiniMax TTS HTTP ${r.status}: ${JSON.stringify(r.data).slice(0, 300)}`);
    }
    const baseResp = r.data?.base_resp;
    if (baseResp && baseResp.status_code !== 0) {
      throw new Error(`MiniMax TTS 业务错误 ${baseResp.status_code}: ${baseResp.status_msg}`);
    }
    const hexAudio = r.data?.data?.audio;
    if (!hexAudio || typeof hexAudio !== 'string') {
      throw new Error('MiniMax TTS 返回无音频: ' + JSON.stringify(r.data).slice(0, 300));
    }
    buf = Buffer.from(hexAudio, 'hex');
  } else if (isBailian) {
    const baseHost = rm.endpoint.replace(/\/compatible-mode\/v1\/?$/, '').replace(/\/+$/, '');
    const submitUrl = `${baseHost}/api/v1/services/aigc/multimodal-generation/generation`;
    const r = await axios.post(
      submitUrl,
      {
        model: rm.modelId,
        input: {
          messages: [{ role: 'user', content: [{ text }] }],
        },
        parameters: { voice: voice || 'Cherry', response_format: 'wav' },
      },
      {
        headers: { Authorization: `Bearer ${rm.apiKey}`, 'Content-Type': 'application/json' },
        timeout: 60000,
        validateStatus: () => true,
      },
    );
    if (r.status < 200 || r.status >= 300) {
      throw new Error(`百炼 TTS HTTP ${r.status}: ${JSON.stringify(r.data).slice(0, 300)}`);
    }
    const audioBase64 = r.data?.output?.audio?.data || r.data?.output?.audio_data || r.data?.output?.audio;
    if (!audioBase64) throw new Error('百炼 TTS 返回无音频数据: ' + JSON.stringify(r.data).slice(0, 300));
    buf = Buffer.from(audioBase64, 'base64');
    ext = 'wav';
  } else {
    // OpenAI 兼容 /v1/audio/speech：openai / siliconflow / 部分代理网关
    const url = joinOpenAIUrl(rm.endpoint, 'audio/speech');
    const r = await axios.post(
      url,
      {
        model: rm.modelId,
        input: text,
        voice: voice || 'alloy',
        response_format: 'mp3',
      },
      {
        headers: { Authorization: `Bearer ${rm.apiKey}`, 'Content-Type': 'application/json' },
        responseType: 'arraybuffer',
        timeout: 60000,
        validateStatus: () => true,
      },
    );
    if (r.status < 200 || r.status >= 300) {
      const body = Buffer.from(r.data).toString('utf8').slice(0, 400);
      throw new Error(`TTS HTTP ${r.status}: ${body}`);
    }
    buf = Buffer.from(r.data);
  }

  // 保存到 uploads/audio/ 并返回相对 URL
  const dir = path.join(config.uploadDir, 'audio');
  fs.mkdirSync(dir, { recursive: true });
  const filename = `tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  fs.writeFileSync(path.join(dir, filename), buf);
  return `/uploads/audio/${filename}`;
}

// ── FFmpeg 合成 ────────────────────────────────────────────────────────

function findFfmpeg(): string {
  // 1) 用户在 PATH 里装的 ffmpeg
  // 2) Playwright 自带的 ffmpeg（开发机一般会有）
  const playwrightFfmpeg = path.join(
    process.env.LOCALAPPDATA || '',
    'ms-playwright', 'ffmpeg-1011', 'ffmpeg-win64.exe',
  );
  if (process.env.LOCALAPPDATA && fs.existsSync(playwrightFfmpeg)) return playwrightFfmpeg;
  return 'ffmpeg';
}

function runFfmpeg(args: string[], cwd?: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const bin = findFfmpeg();
    const p = spawn(bin, args, { cwd, windowsHide: true });
    let stderr = '';
    p.stderr.on('data', (d) => (stderr += d.toString()));
    p.on('error', (e) => reject(new Error(`ffmpeg spawn failed (${bin}): ${e.message}`)));
    p.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exit ${code}: ${stderr.slice(-600)}`));
    });
  });
}

async function downloadTo(url: string, dest: string): Promise<void> {
  if (url.startsWith('/uploads/')) {
    // 本机生成的，直接从 uploadDir 拷
    const localSrc = path.join(config.uploadDir, url.replace(/^\/uploads\//, ''));
    if (!fs.existsSync(localSrc)) throw new Error(`本地文件不存在: ${localSrc}`);
    fs.copyFileSync(localSrc, dest);
    return;
  }
  const r = await axios.get(url, { responseType: 'arraybuffer', timeout: 120000 });
  fs.writeFileSync(dest, Buffer.from(r.data));
}

async function probeDuration(file: string): Promise<number> {
  // 用 ffmpeg -hide_banner -i 解析 stderr 里的 Duration
  return new Promise((resolve) => {
    const bin = findFfmpeg();
    const p = spawn(bin, ['-hide_banner', '-i', file], { windowsHide: true });
    let stderr = '';
    p.stderr.on('data', (d) => (stderr += d.toString()));
    p.on('exit', () => {
      const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
      if (!m) return resolve(0);
      const sec = parseInt(m[1]) * 3600 + parseInt(m[2]) * 60 + parseFloat(m[3]);
      resolve(sec);
    });
  });
}

async function composeMp4(
  userId: number,
  noteId: number,
  items: Array<{ url?: string; videoUrl?: string; audioUrl?: string }>,
): Promise<string> {
  const workDir = path.join(config.uploadDir, 'composed', `note-${noteId}-${Date.now()}`);
  fs.mkdirSync(workDir, { recursive: true });

  const segmentFiles: string[] = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const seg = path.join(workDir, `seg-${i}.mp4`);

    // 准备音频（如果有）
    let audioFile = '';
    if (it.audioUrl) {
      audioFile = path.join(workDir, `audio-${i}.in`);
      await downloadTo(it.audioUrl, audioFile);
    }

    if (it.videoUrl) {
      // 有视频：下载、与音频对齐
      const videoFile = path.join(workDir, `video-${i}.mp4`);
      await downloadTo(it.videoUrl, videoFile);
      if (audioFile) {
        const audioDur = await probeDuration(audioFile);
        const videoDur = await probeDuration(videoFile);
        const targetDur = audioDur > 0 ? audioDur : videoDur;
        // 把视频拉伸/裁剪到 audio 长度，用 audio 作为音轨
        await runFfmpeg([
          '-y',
          '-i', videoFile,
          '-i', audioFile,
          '-map', '0:v:0',
          '-map', '1:a:0',
          '-c:v', 'libx264',
          '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k',
          '-vf', `scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,fps=30`,
          '-t', String(targetDur || 3),
          '-shortest',
          seg,
        ]);
      } else {
        // 只有视频
        await runFfmpeg([
          '-y',
          '-i', videoFile,
          '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k',
          '-vf', `scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,fps=30`,
          seg,
        ]);
      }
    } else if (it.url) {
      // 只有图片：照片成视频
      const imgFile = path.join(workDir, `img-${i}.in`);
      await downloadTo(it.url, imgFile);
      const dur = audioFile ? await probeDuration(audioFile) : 3;
      const cmd: string[] = ['-y', '-loop', '1', '-i', imgFile];
      if (audioFile) cmd.push('-i', audioFile);
      cmd.push(
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        '-vf', `scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:black,fps=30`,
        '-t', String(dur || 3),
      );
      if (audioFile) cmd.push('-c:a', 'aac', '-b:a', '128k', '-shortest');
      cmd.push(seg);
      await runFfmpeg(cmd);
    } else {
      // 啥都没有，跳过
      continue;
    }
    segmentFiles.push(seg);
  }

  if (segmentFiles.length === 0) {
    throw new Error('所有素材都为空（没有图片也没有视频），无法合成');
  }

  // concat demuxer
  const listFile = path.join(workDir, 'list.txt');
  fs.writeFileSync(
    listFile,
    segmentFiles.map((f) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'),
    'utf8',
  );
  const finalDir = path.join(config.uploadDir, 'composed');
  fs.mkdirSync(finalDir, { recursive: true });
  const finalName = `note-${noteId}-${Date.now()}.mp4`;
  const finalPath = path.join(finalDir, finalName);
  // 因为每段已统一编码参数，可以直接 concat 而不需要重编码
  await runFfmpeg([
    '-y',
    '-f', 'concat', '-safe', '0', '-i', listFile,
    '-c', 'copy',
    finalPath,
  ]);
  // 清理临时段
  try {
    for (const f of segmentFiles) fs.unlinkSync(f);
    fs.rmSync(workDir, { recursive: true, force: true });
  } catch {}
  return finalPath;
}

// ── 视频生成（异步任务，支持火山方舟 ark + 阿里百炼 bailian/wan）─────
async function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

async function generateVideoWithModel(rm: ResolvedModel, prompt: string, imageUrl?: string): Promise<string> {
  const isArk = rm.provider === 'ark' || /\/api\/v3$/.test(rm.endpoint);
  const isBailian = rm.provider === 'bailian' || rm.endpoint.includes('dashscope');

  if (isArk) {
    // POST /api/v3/contents/generations/tasks
    const submitUrl = `${rm.endpoint.replace(/\/+$/, '')}/contents/generations/tasks`;
    const content: any[] = [{ type: 'text', text: prompt }];
    if (imageUrl) content.push({ type: 'image_url', image_url: { url: imageUrl } });
    const submit = await axios.post(
      submitUrl,
      { model: rm.modelId, content },
      { headers: { Authorization: `Bearer ${rm.apiKey}`, 'Content-Type': 'application/json' }, timeout: 30000, validateStatus: () => true },
    );
    if (submit.status < 200 || submit.status >= 300) {
      throw new Error(`Ark 提交失败 HTTP ${submit.status}: ${JSON.stringify(submit.data).slice(0, 300)}`);
    }
    const taskId = submit.data?.id || submit.data?.task_id;
    if (!taskId) throw new Error('Ark 未返回 task id: ' + JSON.stringify(submit.data).slice(0, 200));

    // 轮询最多 4 分钟
    const queryUrl = `${rm.endpoint.replace(/\/+$/, '')}/contents/generations/tasks/${taskId}`;
    for (let i = 0; i < 80; i++) {
      await sleep(3000);
      const q = await axios.get(queryUrl, {
        headers: { Authorization: `Bearer ${rm.apiKey}` }, timeout: 15000, validateStatus: () => true,
      });
      const status = (q.data?.status || '').toLowerCase();
      if (status === 'succeeded' || status === 'success') {
        const videoUrl = q.data?.content?.video_url || q.data?.video_url;
        if (!videoUrl) throw new Error('Ark 完成但无 video_url: ' + JSON.stringify(q.data).slice(0, 300));
        return videoUrl;
      }
      if (status === 'failed' || status === 'error' || status === 'cancelled') {
        throw new Error('Ark 任务失败: ' + (q.data?.error?.message || JSON.stringify(q.data).slice(0, 300)));
      }
    }
    throw new Error('Ark 视频生成超时（4 分钟）');
  }

  if (isBailian) {
    // 百炼 wan 系列：POST /api/v1/services/aigc/video-generation/video-synthesis
    const baseHost = rm.endpoint.replace(/\/compatible-mode\/v1\/?$/, '').replace(/\/+$/, '');
    const submitUrl = `${baseHost}/api/v1/services/aigc/video-generation/video-synthesis`;
    const input: any = { prompt };
    if (imageUrl) input.img_url = imageUrl;
    const submit = await axios.post(
      submitUrl,
      { model: rm.modelId, input, parameters: { duration: 5, resolution: '720P' } },
      {
        headers: {
          Authorization: `Bearer ${rm.apiKey}`,
          'Content-Type': 'application/json',
          'X-DashScope-Async': 'enable',
        },
        timeout: 30000,
        validateStatus: () => true,
      },
    );
    if (submit.status < 200 || submit.status >= 300) {
      throw new Error(`百炼提交失败 HTTP ${submit.status}: ${JSON.stringify(submit.data).slice(0, 300)}`);
    }
    const taskId = submit.data?.output?.task_id;
    if (!taskId) throw new Error('百炼未返回 task_id: ' + JSON.stringify(submit.data).slice(0, 200));

    for (let i = 0; i < 80; i++) {
      await sleep(3000);
      const q = await axios.get(`${baseHost}/api/v1/tasks/${taskId}`, {
        headers: { Authorization: `Bearer ${rm.apiKey}` }, timeout: 15000, validateStatus: () => true,
      });
      const status = (q.data?.output?.task_status || '').toUpperCase();
      if (status === 'SUCCEEDED') {
        const videoUrl = q.data?.output?.video_url || q.data?.output?.results?.[0]?.url;
        if (!videoUrl) throw new Error('百炼完成但无 video_url: ' + JSON.stringify(q.data).slice(0, 300));
        return videoUrl;
      }
      if (status === 'FAILED' || status === 'CANCELED' || status === 'UNKNOWN') {
        throw new Error('百炼任务失败: ' + (q.data?.output?.message || JSON.stringify(q.data).slice(0, 300)));
      }
    }
    throw new Error('百炼视频生成超时（4 分钟）');
  }

  throw new Error(
    `当前选用的视频模型「${rm.provider}/${rm.modelId}」暂未对接。已支持的厂商：火山方舟（ark）/ 阿里百炼（bailian）。请到 模型管理 添加这两家任一并设为「视频」默认。`,
  );
}


// GET /api/notes  分页查询
router.get('/', async (req: Request, res: Response) => {
  try {
    const userId   = getUserId(req);
    const page     = Math.max(1, parseInt(String(req.query.page  || '1'),  10));
    const size     = Math.min(100, Math.max(1, parseInt(String(req.query.size || '20'), 10)));
    const keyword  = req.query.keyword  ? String(req.query.keyword)  : undefined;
    const nickname = req.query.nickname ? String(req.query.nickname) : undefined;

    const where: Record<string, unknown> = { userId };
    if (nickname) where.nickname = { contains: nickname };
    if (keyword) {
      where.OR = [
        { title:    { contains: keyword } },
        { desc:     { contains: keyword } },
        { nickname: { contains: keyword } },
        { gxWenan:  { contains: keyword } },
      ];
    }

    const [records, total] = await Promise.all([
      prisma.redBookNote.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * size,
        take: size,
      }),
      prisma.redBookNote.count({ where }),
    ]);

    res.json({
      code: 200,
      message: '操作成功',
      data: { records, total, size, current: page, pages: Math.ceil(total / size) },
    });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '查询失败', data: null });
  }
});

// POST /api/notes  手工新建笔记
router.post('/', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const {
      title = '',
      nickname = '',
      desc = '',
      gxWenan = '',
      gImage = '',
      prompt = '',
      noteUrl,
    } = req.body as Record<string, string>;

    // noteUrl 为空则自动生成（手工新建用，userId+noteUrl 联合唯一）
    const finalUrl = noteUrl?.trim() || `manual:${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const created = await prisma.redBookNote.create({
      data: {
        userId,
        noteUrl: finalUrl,
        title: title.trim(),
        nickname: nickname.trim(),
        desc,
        gxWenan,
        gImage,
        prompt,
      },
    });
    res.json({ code: 200, message: '创建成功', data: created });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '创建失败', data: null });
  }
});

// PUT /api/notes/:id  编辑（title / gxWenan / gImage）
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const id = parseInt(req.params.id, 10);
    const { title, gxWenan, gImage, prompt } = req.body;

    const note = await prisma.redBookNote.findUnique({ where: { id } });
    if (!note || note.userId !== userId) {
      res.json({ code: 4004, message: '笔记不存在', data: null });
      return;
    }

    const updated = await prisma.redBookNote.update({
      where: { id },
      data: {
        ...(title    !== undefined && { title }),
        ...(gxWenan  !== undefined && { gxWenan }),
        ...(gImage   !== undefined && { gImage }),
        ...(prompt   !== undefined && { prompt }),
      },
    });

    res.json({ code: 200, message: '更新成功', data: updated });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '更新失败', data: null });
  }
});

// POST /api/notes/:id/publish  发送到指定账号（记录操作）
router.post('/:id/publish', async (req: Request, res: Response) => {
  try {
    const userId    = getUserId(req);
    const id        = parseInt(req.params.id, 10);
    const { accountId } = req.body;

    if (!accountId) {
      res.json({ code: 4001, message: '请选择账号', data: null });
      return;
    }

    const [note, account] = await Promise.all([
      prisma.redBookNote.findUnique({ where: { id } }),
      prisma.socialAccount.findUnique({ where: { id: parseInt(accountId, 10) } }),
    ]);

    if (!note || note.userId !== userId)       { res.json({ code: 4004, message: '笔记不存在', data: null });   return; }
    if (!account || account.userId !== userId) { res.json({ code: 4004, message: '账号不存在', data: null });   return; }
    if (account.status !== 'active') {
      res.json({ code: 4001, message: '该账号未激活，无法发送', data: null });
      return;
    }
    if (!account.mainCookies) {
      res.json({ code: 4001, message: '该账号未登录服务平台，请先在账号管理中完成服务平台扫码登录', data: null });
      return;
    }

    // 创建发布日志
    const log = await prisma.notePublishLog.create({
      data: {
        userId,
        noteId: id,
        accountId: account.id,
        accountName: account.name,
        noteTitle: note.title || '（无标题）',
        status: 'pending',
      },
    });

    // 立即返回，后台异步处理发布
    res.json({
      code: 200,
      message: `已提交发布任务，笔记《${note.title}》→ 账号「${account.name}」`,
      data: { logId: log.id, noteId: id, accountId: account.id, accountName: account.name },
    });

    // 异步执行发布（fire-and-forget）
    publishNoteToXHS(log.id, note, account).catch(err => {
      console.error(`[Route] 发布异常 logId=${log.id}:`, err);
    });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '发送失败', data: null });
  }
});

// POST /api/notes/:id/rewrite  智能改写文案
router.post('/:id/rewrite', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const id = parseInt(req.params.id, 10);
    const note = await prisma.redBookNote.findUnique({ where: { id } });
    if (!note || note.userId !== userId) { res.json({ code: 4004, message: '笔记不存在', data: null }); return; }

    const rm = await resolveUserModel(userId, 'llm');
    if (!rm) {
      res.json({
        code: 4040,
        message: '尚未配置可用的「文本/LLM」模型，请到 模型管理 添加并设为默认',
        data: null,
      });
      return;
    }

    const prompt = `你是一位小红书文案专家。请根据以下笔记信息，改写出一段适合小红书发布的文案，要求：语气活泼、带emoji、有话题标签、吸引互动。

笔记标题：${note.title}
原文案：${note.desc || '（无）'}
已有改写：${note.gxWenan || '（无）'}

请直接输出改写后的文案，不要包含任何解释。`;

    const result = await chatCompletionWithModel(rm, [{ role: 'user', content: prompt }]);
    res.json({
      code: 200,
      message: '改写成功',
      data: { gxWenan: result.trim(), usedModel: { provider: rm.provider, modelId: rm.modelId } },
    });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '改写失败', data: null });
  }
});

// POST /api/notes/:id/generate-video  生成视频（图生视频/文生视频）
router.post('/:id/generate-video', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const { prompt, imageUrl } = req.body as { prompt?: string; imageUrl?: string };
    if (!prompt?.trim()) {
      res.json({ code: 4001, message: '请提供视频提示词', data: null });
      return;
    }

    const rm = await resolveUserModel(userId, 'video');
    if (!rm) {
      res.json({
        code: 4040,
        message:
          '尚未配置可用的「视频」模型，请到 模型管理 添加豆包 Seedance 或 百炼 wan 系列并设为默认',
        data: null,
      });
      return;
    }

    const remoteUrl = await generateVideoWithModel(rm, prompt.trim(), imageUrl?.trim() || undefined);
    // 视频 URL 同样多为临时 CDN（豆包/百炼几小时过期），下载到本地持久化
    let videoUrl = remoteUrl;
    try {
      videoUrl = await persistMedia(remoteUrl, 'vid', 'mp4');
    } catch (e) {
      console.warn('[generate-video] persist failed, fallback to remote url:', e instanceof Error ? e.message : e);
    }
    res.json({
      code: 200,
      message: '生成成功',
      data: { videoUrl, usedModel: { provider: rm.provider, modelId: rm.modelId } },
    });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '生成失败', data: null });
  }
});

// POST /api/notes/:id/generate-audio  文字转语音
router.post('/:id/generate-audio', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const { text, voice } = req.body as { text?: string; voice?: string };
    if (!text?.trim()) {
      res.json({ code: 4001, message: '请提供语音文本', data: null });
      return;
    }

    const rm = await resolveUserModel(userId, 'audio');
    if (!rm) {
      res.json({
        code: 4040,
        message: '尚未配置可用的「语音」模型，请到 模型管理 添加 OpenAI tts / 百炼 qwen-tts / MiniMax speech 等并设为默认',
        data: null,
      });
      return;
    }

    const audioUrl = await generateAudioWithModel(rm, text.trim(), voice);
    res.json({
      code: 200,
      message: '生成成功',
      data: { audioUrl, usedModel: { provider: rm.provider, modelId: rm.modelId } },
    });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '生成失败', data: null });
  }
});

// POST /api/notes/:id/compose  ffmpeg 合成单条笔记成片
router.post('/:id/compose', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const id = parseInt(req.params.id, 10);
    const note = await prisma.redBookNote.findUnique({ where: { id } });
    if (!note || note.userId !== userId) {
      res.json({ code: 4004, message: '笔记不存在', data: null });
      return;
    }
    const items = (req.body?.items || []) as Array<{ url?: string; videoUrl?: string; audioUrl?: string }>;
    if (!items.length) {
      res.json({ code: 4001, message: '没有可合成的素材', data: null });
      return;
    }
    const mp4Path = await composeMp4(userId, id, items);
    // 返回 web 可访问的 url（由 server static /uploads 提供）
    const filename = path.basename(mp4Path);
    res.json({ code: 200, message: 'ok', data: { mp4Url: `/uploads/composed/${filename}` } });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '合成失败', data: null });
  }
});

// POST /api/notes/:id/generate-image  智能画图
router.post('/:id/generate-image', async (req: Request, res: Response) => {
  try {
    const userId = getUserId(req);
    const { prompt } = req.body;
    if (!prompt) { res.json({ code: 4001, message: '请提供画图描述', data: null }); return; }

    const rm = await resolveUserModel(userId, 'image');
    if (!rm) {
      res.json({
        code: 4040,
        message: '尚未配置可用的「图像」模型，请到 模型管理 添加并设为默认',
        data: null,
      });
      return;
    }

    const imageUrl = await generateImageWithModel(rm, prompt);
    res.json({
      code: 200,
      message: '生成成功',
      data: { imageUrl, usedModel: { provider: rm.provider, modelId: rm.modelId } },
    });
  } catch (err) {
    res.json({ code: 5000, message: err instanceof Error ? err.message : '生成失败', data: null });
  }
});

export default router;
