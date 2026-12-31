import type {
  Portfolio,
  Position,
  Trade,
  AIDecision,
  TradingStrategy,
} from "@/types/trading";

export class PortfolioManager {
  private portfolio: Portfolio;
  private initialCash: number;
  private strategy: TradingStrategy;
  private trailingStops: Map<string, number> = new Map();

  private key: string;
  constructor(strategy: TradingStrategy, balance = 10000, source = "demo") {
    this.key = "trade-ai:v2:" + source;
    this.strategy = strategy;
    this.initialCash = balance;
    this.portfolio = {
      cash: balance,
      totalValue: balance,
      totalReturn: 0,
      positions: [],
      trades: [],
    };
    try {
      const state = JSON.parse(localStorage.getItem(this.key) || "null");
      if (
        state?.balance === balance &&
        Array.isArray(state.positions) &&
        Array.isArray(state.trades) &&
        Number.isFinite(state.cash) &&
        state.cash >= 0 &&
        state.positions.every(
          (p: Position) =>
            p.quantity > 0 && p.entryPrice > 0 && p.currentPrice > 0,
        )
      ) {
        this.portfolio = state;
      }
    } catch {
      /* use the empty portfolio */
    }
  }

  setStrategy(strategy: TradingStrategy) {
    this.strategy = strategy;
  }

  getPortfolio(): Portfolio {
    return structuredClone(this.portfolio);
  }

  canOpenPosition(decision: AIDecision): boolean {
    // بررسی حداکثر تعداد پوزیشن
    const holding = this.portfolio.positions.find(
      (p) => p.symbol === decision.symbol,
    );
    if (
      holding &&
      (!this.strategy.useDCA ||
        (holding.entries ?? 1) >= this.strategy.dcaLevels)
    )
      return false;
    if (
      !holding &&
      this.portfolio.positions.length >= this.strategy.maxPositions
    ) {
      return false;
    }

    // بررسی حداقل اطمینان
    if (decision.confidence < this.strategy.minConfidence) {
      return false;
    }

    // بررسی تنوع‌بخشی
    if (this.strategy.diversification) {
      const existingPosition = this.portfolio.positions.find(
        (p) => p.symbol === decision.symbol,
      );
      if (existingPosition) {
        return false; // یک پوزیشن از این ارز داریم
      }
    }

    // بررسی زمان‌بندی بازار
    if (this.strategy.useMarketTiming && this.strategy.avoidWeekends) {
      const now = new Date();
      const day = now.getDay();
      if (day === 0 || day === 6) {
        return false; // آخر هفته
      }
    }

    return true;
  }

  calculatePositionSize(decision: AIDecision, currentPrice: number): number {
    const riskAmount = this.portfolio.cash * (this.strategy.riskPerTrade / 100);
    const quantity = riskAmount / currentPrice;
    return Math.floor(quantity * 1e8) / 1e8;
  }

  executeTrade(
    decision: AIDecision,
    currentPrice: number,
    quantity: number,
  ): Trade | null {
    if (
      !Number.isFinite(currentPrice) ||
      currentPrice <= 0 ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      !Number.isFinite(decision.confidence) ||
      decision.confidence < 0 ||
      decision.confidence > 1 ||
      (decision.action !== "BUY" && decision.action !== "SELL")
    )
      return null;

    const trade: Trade = {
      id: crypto.randomUUID(),
      symbol: decision.symbol,
      type: decision.action,
      quantity,
      price: currentPrice,
      timestamp: Date.now(),
      reason: decision.reasoning,
      confidence: decision.confidence,
    };

    if (decision.action === "BUY") {
      if (!this.canOpenPosition(decision)) {
        console.warn("نمی‌توان پوزیشن جدید باز کرد");
        return null;
      }

      const cost = quantity * currentPrice;
      if (cost > this.portfolio.cash) {
        console.warn("موجودی کافی نیست");
        return null;
      }

      this.portfolio.cash -= cost;

      const existingPosition = this.portfolio.positions.find(
        (p) => p.symbol === decision.symbol,
      );
      if (existingPosition && this.strategy.useDCA) {
        // DCA - میانگین‌گیری هزینه
        const totalQuantity = existingPosition.quantity + quantity;
        const avgPrice =
          (existingPosition.entryPrice * existingPosition.quantity +
            currentPrice * quantity) /
          totalQuantity;
        existingPosition.entries = (existingPosition.entries ?? 1) + 1;
        existingPosition.quantity = totalQuantity;
        existingPosition.entryPrice = avgPrice;
        existingPosition.currentPrice = currentPrice;
        existingPosition.stopLoss =
          decision.stopLoss ?? existingPosition.stopLoss;
        existingPosition.takeProfit = decision.takeProfit;
      } else {
        // پوزیشن جدید
        const leverage = 1;
        this.portfolio.positions.push({
          symbol: decision.symbol,
          quantity,
          entryPrice: currentPrice,
          currentPrice,
          leverage,
          unrealizedPnl: 0,
          entryTime: Date.now(),
          stopLoss: decision.stopLoss,
          takeProfit: decision.takeProfit,
        });

        // تنظیم حد ضرر متحرک
        if (this.strategy.useTrailingStop) {
          this.trailingStops.set(decision.symbol, currentPrice);
        }
      }
    } else if (decision.action === "SELL") {
      const positionIndex = this.portfolio.positions.findIndex(
        (p) => p.symbol === decision.symbol,
      );
      if (positionIndex === -1) {
        console.warn("پوزیشنی برای فروش وجود ندارد");
        return null;
      }

      const position = this.portfolio.positions[positionIndex];
      const sellQuantity = Math.min(quantity, position.quantity);
      const proceeds = sellQuantity * currentPrice;

      this.portfolio.cash += proceeds;
      position.quantity -= sellQuantity;

      if (position.quantity <= 0) {
        this.portfolio.positions.splice(positionIndex, 1);
        this.trailingStops.delete(decision.symbol);
      }

      trade.quantity = sellQuantity;
      trade.realized = (currentPrice - position.entryPrice) * sellQuantity;
    }

    this.portfolio.trades.unshift(trade);
    this.savePortfolio();
    return trade;
  }

  updatePositions(prices: Record<string, number>): void {
    for (const p of [...this.portfolio.positions]) {
      const price = prices[p.symbol];
      if (!Number.isFinite(price) || price <= 0) continue;
      p.currentPrice = price;
      if (this.strategy.useTrailingStop) {
        const peak = Math.max(
          price,
          this.trailingStops.get(p.symbol) ?? p.entryPrice,
        );
        this.trailingStops.set(p.symbol, peak);
        p.stopLoss = Math.max(
          p.stopLoss ?? 0,
          peak * (1 - this.strategy.trailingStopPercent / 100),
        );
      }
      const stop = p.stopLoss && price <= p.stopLoss;
      const target =
        (p.takeProfit && price >= p.takeProfit) ||
        (this.strategy.useScalping &&
          price >=
            p.entryPrice * (1 + this.strategy.scalpingTargetPercent / 100));
      if (stop || target)
        this.executeTrade(
          {
            action: "SELL",
            symbol: p.symbol,
            confidence: 1,
            reasoning: stop ? "حد ضرر آزمایشی" : "حد سود آزمایشی",
          },
          price,
          p.quantity,
        );
    }
    this.savePortfolio();
  }

  resetPortfolio(): void {
    this.portfolio = {
      cash: this.initialCash,
      totalValue: this.initialCash,
      positions: [],
      trades: [],
      totalReturn: 0,
    };
    this.trailingStops.clear();
    this.savePortfolio();
  }

  private savePortfolio(): void {
    const p = this.portfolio;
    p.totalValue = p.cash;
    for (const pos of p.positions) {
      pos.unrealizedPnl = (pos.currentPrice - pos.entryPrice) * pos.quantity;
      p.totalValue += pos.currentPrice * pos.quantity;
    }
    p.totalReturn = 100 * (p.totalValue / this.initialCash - 1);
    try {
      localStorage.setItem(
        this.key,
        JSON.stringify({ ...p, balance: this.initialCash }),
      );
    } catch {
      console.warn("ذخیره پرتفوی در مرورگر ممکن نیست");
    }
  }
}
