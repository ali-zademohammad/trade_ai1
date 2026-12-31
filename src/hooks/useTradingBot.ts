import { useEffect, useRef, useState } from "react";
import { PortfolioManager } from "@/services/portfolioManager";
import { TechnicalIndicators as TA } from "@/services/technicalIndicators";
import { analyze, type AIConfig } from "@/services/aiService";
import type { Source } from "@/services/market";
import type { TradingStrategy, AIDecision } from "@/types/trading";
import type { CryptoPricesResponse, PriceHistory } from "@/types/crypto";

type Report = {
  timestamp: number;
  symbol: string;
  analysis: string;
  indicators: string;
  decision: string;
  confidence: number;
};
export function useTradingBot(
  prices: CryptoPricesResponse | null,
  history: Record<string, PriceHistory[]>,
  enabled: boolean,
  config: AIConfig,
  strategy: TradingStrategy,
  balance: number,
  source: Source,
) {
  const [manager] = useState(
    () => new PortfolioManager(strategy, balance, source),
  );
  const [portfolio, setPortfolio] = useState(() => manager.getPortfolio());
  const [decisions, setDecisions] = useState<AIDecision[]>([]);
  const [aiReports, setReports] = useState<Report[]>([]);
  const [isAnalyzing, setBusy] = useState(false);
  const [modelError, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const latest = useRef(prices);
  const cursor = useRef(0);
  const seen = useRef(new Map<string, number>());
  useEffect(() => {
    manager.setStrategy(strategy);
    setBusy(false);
    setError("");
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [enabled, config, strategy, manager]);

  useEffect(() => {
    latest.current = prices;
    if (!prices) return;
    const values = Object.values(prices.prices);
    if (enabled) {
      manager.updatePositions(
        Object.fromEntries(values.map((r) => [r.symbol, r.price])),
      );
      setPortfolio(manager.getPortfolio());
    } else {
      const snapshot = manager.getPortfolio();
      snapshot.totalValue = snapshot.cash;
      for (const pos of snapshot.positions) {
        pos.currentPrice = prices.prices[pos.symbol]?.price ?? pos.currentPrice;
        pos.unrealizedPnl = (pos.currentPrice - pos.entryPrice) * pos.quantity;
        snapshot.totalValue += pos.quantity * pos.currentPrice;
      }
      snapshot.totalReturn = 100 * (snapshot.totalValue / balance - 1);
      setPortfolio(snapshot);
    }
    if (!enabled || pending.current) return;
    const ready = values.filter(
      (r) =>
        history[r.symbol]?.length >= 26 &&
        seen.current.get(r.symbol) !== r.timestamp,
    );
    if (!ready.length) return;
    const { symbol, price, timestamp } = ready[cursor.current++ % ready.length];
    seen.current.set(symbol, timestamp);
    const series = history[symbol].map((r) => r.price);
    const indicators = [
      "RSI14 " + TA.calculateRSI(series).toFixed(2),
      "EMA20 " + TA.calculateEMA(series, 20).toFixed(6),
      "MACD " + TA.calculateMACD(series).macd.toFixed(6),
    ].join(" | ");
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    const timer = setTimeout(() => controller.abort(), 45000);
    const position = manager
      .getPortfolio()
      .positions.find((p) => p.symbol === symbol);
    analyze(config, symbol, price, indicators, !!position, controller.signal)
      .then((d) => {
        if (controller.signal.aborted) return;
        const live = latest.current?.prices[symbol];
        if (
          !live ||
          Date.now() - live.timestamp >
            (source === "coinranking" ? 150000 : 15000)
        )
          return;
        setError("");
        setDecisions((old) => [d, ...old].slice(0, 10));
        setReports((old) =>
          [
            {
              timestamp: Date.now(),
              symbol,
              analysis: d.reasoning,
              indicators,
              decision: d.action,
              confidence: d.confidence,
            },
            ...old,
          ].slice(0, 50),
        );
        if (
          d.action === "BUY" &&
          d.stopLoss < live.price &&
          d.takeProfit > live.price
        ) {
          manager.executeTrade(
            d,
            live.price,
            manager.calculatePositionSize(d, live.price),
          );
        } else if (d.action === "SELL" && position) {
          manager.executeTrade(d, live.price, position.quantity);
        }
        setPortfolio(manager.getPortfolio());
      })
      .catch(() => {
        if (pending.current === controller)
          setError(
            "تحلیل ناموفق بود. اتصال، مدل و قالب JSON را بررسی کنید. سفارشی از این پاسخ ساخته نشد.",
          );
      })
      .finally(() => {
        clearTimeout(timer);
        if (pending.current === controller) {
          pending.current = null;
          setBusy(false);
        }
      });
  }, [prices, history, enabled, config, strategy, manager, balance, source]);

  function resetPortfolio() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    manager.resetPortfolio();
    setPortfolio(manager.getPortfolio());
    setDecisions([]);
    setReports([]);
    setError("");
    seen.current.clear();
  }
  return {
    portfolio,
    decisions,
    aiReports,
    isAnalyzing,
    modelError,
    resetPortfolio,
  };
}
