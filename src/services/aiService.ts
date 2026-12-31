export type AIProvider = "openai" | "openrouter" | "ollama";

export interface AIConfig {
  provider: AIProvider;
  apiKey?: string;
  model?: string;
  baseURL?: string;
}

import type { AIDecision } from "../types/trading";

export function validateDecision(
  text: string,
  symbol: string,
  price: number,
): AIDecision {
  const d = JSON.parse(text);
  if (
    !["BUY", "SELL", "HOLD"].includes(d.action) ||
    !Number.isFinite(d.confidence) ||
    d.confidence < 0 ||
    d.confidence > 1 ||
    typeof d.reasoning !== "string" ||
    !d.reasoning.trim()
  )
    throw Error("پاسخ مدل معتبر نیست");
  if (
    d.action === "BUY" &&
    !(
      Number.isFinite(d.stopLoss) &&
      d.stopLoss > 0 &&
      d.stopLoss < price &&
      Number.isFinite(d.takeProfit) &&
      d.takeProfit > price
    )
  )
    throw Error("حدود قیمت معتبر نیست");
  return {
    symbol,
    action: d.action,
    confidence: d.confidence,
    reasoning: d.reasoning.slice(0, 800),
    stopLoss: d.stopLoss,
    takeProfit: d.takeProfit,
  };
}

export async function analyze(
  config: AIConfig,
  symbol: string,
  price: number,
  indicators: string,
  held: boolean,
  signal: AbortSignal,
) {
  const local = config.provider === "ollama";
  const base = new URL(config.baseURL || "http://127.0.0.1:11434");
  if (
    local &&
    (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname) ||
      !["http:", "https:"].includes(base.protocol))
  )
    throw Error("فقط آدرس محلی Ollama مجاز است");
  if (!local && !config.apiKey) throw Error("کلید سرویس مدل وارد نشده است");
  const prompt =
    JSON.stringify({ symbol, price, indicators, held }) +
    " Paper simulation only. Return JSON only with action BUY, SELL or HOLD, confidence number 0 to 1, reasoning as a brief Persian summary. For BUY require positive numeric stopLoss below price and takeProfit above price. Use HOLD when uncertain.";
  const url = local
    ? new URL("/api/generate", base)
    : config.provider === "openai"
      ? "https://api.openai.com/v1/chat/completions"
      : "https://openrouter.ai/api/v1/chat/completions";
  const headers = new Headers({ "Content-Type": "application/json" });
  if (!local) headers.set("Authorization", "Bearer " + config.apiKey);
  const response = await fetch(url, {
    method: "POST",
    headers,
    signal,
    redirect: "error",
    body: JSON.stringify({
      model: config.model,
      stream: false,
      ...(local
        ? { prompt, format: "json" }
        : { messages: [{ role: "user", content: prompt }] }),
    }),
  });
  if (!response.ok) throw Error("خطای مدل " + response.status);
  const data = await response.json();
  return validateDecision(
    local ? data.response : data.choices?.[0]?.message?.content,
    symbol,
    price,
  );
}
