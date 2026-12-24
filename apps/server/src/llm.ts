/**
 * The language models. Any OpenAI-compatible chat endpoint works. Two can be set; the first that
 * answers is used for each call:
 *
 *   1. Primary (hosted, fast, good at tool calling), e.g. Azure OpenAI GPT-4.1-mini:
 *      AGENT_LLM_URL   base URL ending in /v1 (Azure: https://<resource>.openai.azure.com/openai/v1)
 *      AGENT_LLM_MODEL deployment name
 *      AGENT_LLM_KEY   API key (never in the repository; Azure reads it from the api-key header)
 *   2. Backup on our own server: Ollama or llama.cpp (default http://127.0.0.1:11434/v1, qwen2.5:3b)
 *      LLM_URL, LLM_MODEL, LLM_KEY
 *
 *   LLM=off turns every model off; the rules write every text.
 *
 * A model never sets a signal. It reads words, writes words, and proposes; code checks every number
 * and a person approves anything public. When no model answers, every feature falls back to the rules.
 */

export interface Provider {
  name: "primary" | "backup";
  url: string;
  model: string;
  key: string;
}

export const llmConfig = {
  on: process.env.LLM !== "off",
  url: (process.env.LLM_URL ?? "http://127.0.0.1:11434/v1").replace(/\/$/, ""),
  model: process.env.LLM_MODEL ?? "qwen2.5:3b",
  key: process.env.LLM_KEY ?? "",
  /** The hosted model, tried first when set. */
  primary: process.env.AGENT_LLM_URL
    ? { url: process.env.AGENT_LLM_URL.replace(/\/$/, ""), model: process.env.AGENT_LLM_MODEL ?? "gpt-41-mini", key: process.env.AGENT_LLM_KEY ?? "" }
    : (null as null | { url: string; model: string; key: string }),
  /** Control-room answers (agent, drafts). Driver-facing calls pass their own, shorter limit. */
  timeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? 15_000),
};

/** The models to try, in order. */
export function providers(): Provider[] {
  const out: Provider[] = [];
  if (llmConfig.primary) out.push({ name: "primary", ...llmConfig.primary });
  out.push({ name: "backup", url: llmConfig.url, model: llmConfig.model, key: llmConfig.key });
  return out;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}
export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}
export interface ToolSpec {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

const downUntil: Record<string, number> = {};
let lastOk = 0;
let lastModel = "";
let inflight = 0;
const warned = new Set<string>();

/** Is a slow local model working on a request now? (A hosted model takes many at once.) */
export const llmBusy = () => inflight > 0 && !llmConfig.primary;

/** Is a model answering right now (for the status badge)? */
export const llmStatus = () => ({
  on: llmConfig.on,
  model: lastModel || (llmConfig.primary?.model ?? llmConfig.model),
  backup: llmConfig.primary ? llmConfig.model : null,
  reachable: llmConfig.on && Date.now() - lastOk < 10 * 60_000,
});

function headers(p: Provider): Record<string, string> {
  return { "content-type": "application/json", ...(p.key ? { authorization: `Bearer ${p.key}`, "api-key": p.key } : {}) };
}

export interface ChatResult {
  content: string | null;
  toolCalls: ToolCall[];
  /** Which model answered. */
  model: string;
  provider: Provider["name"];
  ms: number;
  tokens?: { prompt: number; completion: number };
}

/** One chat completion from the first model that answers, or null (then the caller uses its rules). */
export async function chat(
  messages: ChatMessage[],
  opts: { tools?: ToolSpec[]; maxTokens?: number; temperature?: number; json?: boolean; timeoutMs?: number; toolChoice?: "auto" | "required" } = {},
): Promise<ChatResult | null> {
  if (!llmConfig.on) return null;
  for (const p of providers()) {
    if (Date.now() < (downUntil[p.url] ?? 0)) continue;
    const t0 = Date.now();
    inflight++;
    try {
      const r = await fetch(`${p.url}/chat/completions`, {
        method: "POST",
        headers: headers(p),
        body: JSON.stringify({
          model: p.model,
          messages,
          max_tokens: opts.maxTokens ?? 400,
          temperature: opts.temperature ?? 0.2,
          ...(opts.tools ? { tools: opts.tools, tool_choice: opts.toolChoice ?? "auto" } : {}),
          ...(opts.json ? { response_format: { type: "json_object" } } : {}),
        }),
        signal: AbortSignal.timeout(opts.timeoutMs ?? llmConfig.timeoutMs),
      });
      if (r.status === 429) throw Object.assign(new Error("model 429 (rate limit)"), { soft: true });
      if (!r.ok) throw new Error(`model ${r.status}`);
      const data = (await r.json()) as { choices?: { message?: { content?: string | null; tool_calls?: ToolCall[] } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const m = data.choices?.[0]?.message;
      lastOk = Date.now();
      lastModel = p.model;
      return {
        content: m?.content?.trim() || null,
        toolCalls: m?.tool_calls ?? [],
        model: p.model,
        provider: p.name,
        ms: Date.now() - t0,
        ...(data.usage ? { tokens: { prompt: data.usage.prompt_tokens ?? 0, completion: data.usage.completion_tokens ?? 0 } } : {}),
      };
    } catch (e) {
      // A slow answer or a rate limit only skips this model for this call. A model that is not there
      // at all is skipped for a minute, so no request keeps waiting on it.
      const err = e as Error & { soft?: boolean };
      if (err.name !== "TimeoutError" && !err.soft) downUntil[p.url] = Date.now() + 60_000;
      if (!warned.has(p.url)) console.warn(`[model] ${p.name} not answering at ${p.url} (${err.message}); ${p.name === "primary" ? "trying the backup" : "the rules write the text"}`);
      warned.add(p.url);
    } finally {
      inflight--;
    }
  }
  return null;
}

/** A short text for a person to read, or null (then the rules' text is used). */
export async function draft(system: string, prompt: string, maxTokens = 400): Promise<string | null> {
  const r = await chat(
    [
      { role: "system", content: system },
      { role: "user", content: prompt },
    ],
    { maxTokens },
  );
  return r?.content ?? null;
}

/** For tests: forget that the model was down. */
export function resetLlmState() {
  for (const k of Object.keys(downUntil)) delete downUntil[k];
  warned.clear();
}

/**
 * A live check for the status badge: does the model server answer within the limit, and does it have
 * the configured model? It lists models (no generation), so it costs the model nothing.
 */
let healthCache: { at: number; v: { online: boolean; model: string; latencyMs: number } } | null = null;
let healthMs = 0;
export async function aiHealth(timeoutMs = 1500): Promise<{ online: boolean; model: string; latencyMs: number }> {
  const t0 = Date.now();
  if (!llmConfig.on) return { online: false, model: llmConfig.model, latencyMs: 0 };
  if (llmConfig.primary) {
    // A hosted model: one tiny completion (a deployment is not always listed under /models), at most
    // once a minute; a real answer in the last minute counts as a check.
    if (Date.now() - lastOk < 60_000 && lastModel === llmConfig.primary.model) return { online: true, model: lastModel, latencyMs: healthMs };
    if (healthCache && Date.now() - healthCache.at < 60_000) return healthCache.v;
    const r = await chat([{ role: "user", content: "ok" }], { maxTokens: 1, timeoutMs: Math.max(timeoutMs, 4000) });
    const v = { online: r?.provider === "primary", model: r?.model ?? llmConfig.primary.model, latencyMs: Date.now() - t0 };
    if (v.online) healthMs = v.latencyMs;
    healthCache = { at: Date.now(), v };
    return v;
  }
  try {
    const r = await fetch(`${llmConfig.url}/models`, {
      headers: llmConfig.key ? { authorization: `Bearer ${llmConfig.key}`, "api-key": llmConfig.key } : {},
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - t0;
    if (!r.ok) return { online: false, model: llmConfig.model, latencyMs };
    const data = (await r.json().catch(() => ({}))) as { data?: { id?: string }[] };
    const ids = (data.data ?? []).map((m) => m.id ?? "");
    // Online only if the configured model is there: Ollama answers with an empty list before a pull finishes.
    const online = ids.some((id) => id === llmConfig.model || id === `${llmConfig.model}:latest`);
    if (online) lastOk = Date.now();
    return { online, model: llmConfig.model, latencyMs };
  } catch {
    return { online: false, model: llmConfig.model, latencyMs: Date.now() - t0 };
  }
}
