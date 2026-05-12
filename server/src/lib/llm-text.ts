/**
 * 智能拼 OpenAI 兼容路径。
 * 各家厂商 endpoint 千奇百怪：
 *   OpenAI       https://api.openai.com/v1
 *   ark 火山     https://ark.cn-beijing.volces.com/api/v3
 *   google       https://generativelanguage.googleapis.com/v1beta/openai
 *   zhipu        https://open.bigmodel.cn/api/paas/v4
 *   deepseek     https://api.deepseek.com/v1
 *   moonshot     https://api.moonshot.cn/v1
 *   bailian      https://dashscope.aliyuncs.com/compatible-mode/v1
 * 凡是路径里已包含 v数字 或 /openai，则直接 append 子路径；
 * 否则补 /v1 前缀。
 */
export function joinOpenAIUrl(endpoint: string, sub: string): string {
  const base = (endpoint || '').replace(/\/+$/, '');
  const path = sub.replace(/^\/+/, '');
  if (!base) return path;
  if (/\/(v\d+[a-z]*|openai)(\/[^?#]*)?$/.test(base)) {
    return `${base}/${path}`;
  }
  return `${base}/v1/${path}`;
}

/**
 * 清理推理模型（qwq / deepseek-r1 / minimax-vl 等）返回里的思考过程标签。
 * 这些模型会在 <think>...</think> / <thinking> / <reasoning> 段里写自言自语，
 * 然后才给最终答案；直接展示给用户体验很差，得剥干净。
 */
export function stripReasoning(text: string): string {
  if (!text) return text;
  let s = text;
  // 闭合的 think/thinking/reasoning/analysis 块
  s = s.replace(/<(think|thinking|reasoning|analysis)>[\s\S]*?<\/\1>/gi, '');
  // 未闭合（被 max_tokens 截断）：从开标签起一律砍掉
  s = s.replace(/<(think|thinking|reasoning|analysis)>[\s\S]*$/i, '');
  // 一些模型用 markdown 块包裹
  s = s.replace(/^```(?:think|thinking|reasoning)[\s\S]*?(?:```|$)/gim, '');
  return s.trim();
}
