import test from "node:test";
import assert from "node:assert/strict";
import { PortfolioManager } from "../src/services/portfolioManager.ts";
import { DEFAULT_STRATEGIES } from "../src/types/trading.ts";
import { TechnicalIndicators } from "../src/services/technicalIndicators.ts";
import { readRates, parseRate } from "../src/services/market.ts";
import { validateDecision } from "../src/services/aiService.ts";
import handler from "../api/crypto-prices.ts";
const storage = new Map();
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (k) => storage.get(k),
    setItem: (k, v) => storage.set(k, v),
  },
});
const strategy = DEFAULT_STRATEGIES.moderate;
const buy = {
  action: "BUY",
  symbol: "BTC",
  confidence: 0.85,
  reasoning: "test",
  stopLoss: 95000,
  takeProfit: 110000,
};
test("fractional purchase, missing price, target and persistence", () => {
  const m = new PortfolioManager(strategy, 10000, "a");
  const q = m.calculatePositionSize(buy, 100000);
  assert.equal(q, 0.002);
  m.executeTrade(buy, 100000, q);
  m.updatePositions({ ETH: 100 });
  assert.equal(m.getPortfolio().totalValue, 10000);
  m.updatePositions({ BTC: 110000 });
  const p = new PortfolioManager(strategy, 10000, "a").getPortfolio();
  assert.equal(p.cash, 10020);
  assert.equal(p.positions.length, 0);
  assert.equal(p.trades[0].realized, 20);
});
test("stop closes once, rejects invalid inputs", () => {
  const m = new PortfolioManager(strategy, 10000, "b");
  for (const q of [-1, 0, Infinity, NaN])
    assert.equal(m.executeTrade(buy, 100000, q), null);
  m.executeTrade(buy, 100000, 0.002);
  m.updatePositions({ BTC: 93000 });
  m.updatePositions({ BTC: 93000 });
  assert.equal(m.getPortfolio().cash, 9986);
  assert.equal(m.getPortfolio().trades.length, 2);
});
test("invalid model output cannot trigger a buy", () => {
  for (const data of [
    "BUY",
    "{}",
    JSON.stringify({ ...buy, confidence: 2 }),
    JSON.stringify({ ...buy, stopLoss: 120000 }),
  ])
    assert.throws(() => validateDecision(data, "BTC", 100000));
  assert.equal(
    validateDecision(JSON.stringify(buy), "BTC", 100000).action,
    "BUY",
  );
});
test("SSE handles split messages and ignores acknowledgement", async () => {
  const rates = [];
  const stream = new ReadableStream({
    start(c) {
      for (const s of [
        'data: {"type":"ack"}\n\ndata: {"type":"ra',
        'te","currencyUuid":"Qwsogvtv82FCd","price":"42"}\r\n\r\n',
      ])
        c.enqueue(new TextEncoder().encode(s));
      c.close();
    },
  });
  await readRates(stream, (r) => rates.push(r));
  assert.equal(rates.length, 1);
  assert.equal(rates[0].price, 42);
  assert.equal(
    parseRate(
      'data: {"type":"rate","currencyUuid":"Qwsogvtv82FCd","price":"-1"}',
    ),
    undefined,
  );
});
test("flat RSI and MACD", () => {
  const flat = Array(40).fill(10);
  assert.equal(TechnicalIndicators.calculateRSI(flat), 50);
  assert.equal(TechnicalIndicators.calculateMACD(flat).signal, 0);
});
test("server keeps secrets and handles restricted upstream", async (t) => {
  delete process.env.COINRANKING_API_KEY;
  const request = new Request("http://localhost");
  assert.equal((await handler(request)).status, 503);
  process.env.COINRANKING_API_KEY = "fake";
  process.env.DASHBOARD_TOKEN = "private";
  assert.equal((await handler(request)).status, 401);
  t.mock.method(globalThis, "fetch", (url, opts) => {
    assert.equal(opts.headers["x-access-token"], "fake");
    assert.equal(url.pathname, "/v2/real-time/sse/rates");
    return new Response("private upstream error", { status: 451 });
  });
  const result = await handler(
    new Request(request, { headers: { authorization: "Bearer private" } }),
  );
  assert.equal(result.status, 451);
  assert.deepEqual(await result.json(), { status: 451 });
});
