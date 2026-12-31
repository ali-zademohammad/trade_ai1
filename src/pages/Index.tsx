import { lazy, Suspense, useState } from "react";
import { useCryptoPrices } from "@/hooks/useCryptoPrices";
import { useTradingBot } from "@/hooks/useTradingBot";
import CryptoCard from "@/components/CryptoCard";
const CryptoChart = lazy(() => import("@/components/CryptoChart"));
import TradingDashboard from "@/components/TradingDashboard";
const AIConfigPanel = lazy(() => import("@/components/AIConfigPanel"));
const StrategySelector = lazy(() => import("@/components/StrategySelector"));
const TradingReports = lazy(() => import("@/components/TradingReports"));
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AIConfig } from "@/services/aiService";
import { TradingStrategy, DEFAULT_STRATEGIES } from "@/types/trading";

import { Bot } from "lucide-react";
import type { Source } from "@/services/market";

function Index() {
  const [source, select] = useState<Source>("demo");
  const [password, setPassword] = useState("");
  const [token, connect] = useState("");
  const [revision, restart] = useState(0);
  const [balance, setBalance] = useState(() => {
    try {
      const saved = Number(localStorage.getItem("demo-cash:" + source));
      return saved > 0 ? saved : 10000;
    } catch {
      return 10000;
    }
  });
  const [aiConfig, setAiConfig] = useState<AIConfig>({
    provider: "ollama",
    model: "llama3.2",
  });
  const [strategy, setStrategy] = useState(DEFAULT_STRATEGIES.moderate);
  return (
    <main dir="rtl" className="min-h-screen bg-slate-50 p-3 md:p-6">
      <div className="max-w-[1500px] mx-auto">
        <header className="rounded-2xl bg-slate-950 text-white p-5 mb-4 space-y-4">
          <h1 className="text-xl md:text-2xl font-bold flex gap-2">
            <Bot className="text-teal-300" /> آزمایشگاه معاملات
          </h1>
          <div className="flex flex-wrap gap-3 items-center">
            <label htmlFor="source">منبع قیمت</label>
            <select
              className="bg-white text-slate-900 rounded-lg p-2"
              id="source"
              value={source}
              onChange={(e) => {
                const next = e.target.value as Source;
                select(next);
                connect("");
                setPassword("");
                try {
                  setBalance(
                    Number(localStorage.getItem("demo-cash:" + next)) || 10000,
                  );
                } catch {
                  setBalance(10000);
                }
              }}
            >
              <option value="demo">دمو با قیمت ساختگی</option>
              <option value="coinranking">Coinranking · BTC / ETH</option>
              {["127.0.0.1", "localhost"].includes(location.hostname) && (
                <option value="mt5">MT5 Demo · فقط خواندن</option>
              )}
            </select>
            {source === "coinranking" && (
              <form
                className="flex gap-2 flex-wrap"
                onSubmit={(e) => {
                  e.preventDefault();
                  connect(password);
                  restart((v) => v + 1);
                }}
              >
                <input
                  aria-label="رمز داشبورد"
                  className="p-2 rounded-lg text-slate-900"
                  type="password"
                  placeholder="رمز داشبورد (نه کلید API)"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button className="bg-teal-700 px-4 rounded-lg py-2">
                  اتصال
                </button>
              </form>
            )}
          </div>
          <p className="text-teal-200 text-sm">
            فقط شبیه‌سازی در مرورگر • هیچ سفارشی به بروکر ارسال نمی‌شود. تغییر
            منبع، ربات را متوقف می‌کند.
          </p>
        </header>
        {source !== "coinranking" || token ? (
          <Session
            key={source + revision + ":" + balance}
            {...{ source, token, aiConfig, setAiConfig, strategy, setStrategy }}
            initialBalance={balance}
            handleBalanceChange={(v) => {
              try {
                localStorage.setItem("demo-cash:" + source, String(v));
              } catch {
                /* session only */
              }
              setBalance(v);
            }}
          />
        ) : (
          <p>
            برای شروع، رمز DASHBOARD_TOKEN را وارد کنید. کلید Coinranking فقط در
            سرور ذخیره می‌شود.
          </p>
        )}
      </div>
    </main>
  );
}

function Session({
  source,
  token,
  aiConfig,
  setAiConfig,
  strategy,
  setStrategy,
  initialBalance,
  handleBalanceChange,
}: {
  source: Source;
  token: string;
  aiConfig: AIConfig;
  setAiConfig: (v: AIConfig) => void;
  strategy: TradingStrategy;
  setStrategy: (s: TradingStrategy) => void;
  initialBalance: number;
  handleBalanceChange: (v: number) => void;
}) {
  const { prices, priceHistory, error } = useCryptoPrices(source, token);
  const [isBotEnabled, setIsBotEnabled] = useState(false);
  const {
    portfolio,
    decisions,
    aiReports,
    isAnalyzing,
    resetPortfolio,
    modelError,
  } = useTradingBot(
    prices,
    priceHistory,
    isBotEnabled && !error,
    aiConfig,
    strategy,
    initialBalance,
    source,
  );
  const count = Math.max(
    0,
    ...Object.values(priceHistory).map((h) => h.length),
  );
  const cryptoSymbols = prices ? Object.keys(prices.prices) : [];
  return (
    <Suspense fallback={<p>بارگذاری نمودار…</p>}>
      <div className="mb-4 space-y-2 text-sm" role="status">
        {(error || modelError) && (
          <p className="rounded-lg p-3 bg-amber-100">{error || modelError}</p>
        )}
        <p>
          {!prices ? "در انتظار اولین قیمت…" : cryptoSymbols.join(" • ")} ·{" "}
          {aiConfig.model} ·{" "}
          {count < 26
            ? "آماده‌سازی تحلیل برای اولین نماد " + count + " از ۲۶"
            : "داده کافی برای تحلیل موجود است"}{" "}
          {isBotEnabled && error ? " · ربات موقتاً متوقف است" : ""}
        </p>
      </div>
      <Tabs defaultValue="trading" className="space-y-4">
        <TabsList className="grid w-full h-auto grid-cols-3 sm:grid-cols-6 max-w-4xl">
          <TabsTrigger value="trading">معاملات</TabsTrigger>
          <TabsTrigger value="exchange">حساب دمو</TabsTrigger>
          <TabsTrigger value="strategy">استراتژی</TabsTrigger>
          <TabsTrigger value="reports">گزارشات</TabsTrigger>
          <TabsTrigger value="market">بازار</TabsTrigger>
          <TabsTrigger value="config">تنظیمات AI</TabsTrigger>
        </TabsList>

        <TabsContent value="trading">
          <TradingDashboard
            portfolio={portfolio}
            decisions={decisions}
            aiReports={aiReports}
            isEnabled={isBotEnabled}
            isAnalyzing={isAnalyzing}
            onToggle={setIsBotEnabled}
            onReset={() => {
              if (confirm("همه معاملات این شبیه‌ساز پاک شوند؟")) {
                setIsBotEnabled(false);
                resetPortfolio();
              }
            }}
          />
        </TabsContent>

        <TabsContent value="exchange">
          <div className="max-w-2xl">
            <form
              className="bg-white rounded-xl border p-5 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                const value = Number(
                  new FormData(e.currentTarget).get("balance"),
                );
                if (
                  value !== initialBalance &&
                  value > 0 &&
                  confirm("پرتفوی فعلی با موجودی جدید جایگزین شود؟")
                ) {
                  resetPortfolio();
                  handleBalanceChange(value);
                }
              }}
            >
              <label className="block">
                موجودی اولیه به دلار مجازی
                <input
                  name="balance"
                  className="border rounded-lg mx-2 p-2"
                  type="number"
                  defaultValue={initialBalance}
                  min="1"
                  max="100000000"
                  required
                />
              </label>
              <button className="p-2 bg-slate-900 text-white rounded-lg">
                اعمال و شروع دوباره
              </button>
            </form>
          </div>
        </TabsContent>

        <TabsContent value="strategy">
          <div className="max-w-2xl">
            <StrategySelector strategy={strategy} onChange={setStrategy} />
          </div>
        </TabsContent>

        <TabsContent value="reports">
          <TradingReports portfolio={portfolio} aiReports={aiReports} />
        </TabsContent>

        <TabsContent value="market" className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {prices &&
              cryptoSymbols.map((symbol) => {
                const crypto = prices.prices[symbol];
                const history = priceHistory[symbol] || [];
                const previousPrice =
                  history.length > 1
                    ? history[history.length - 2].price
                    : undefined;

                return (
                  <CryptoCard
                    key={symbol}
                    crypto={crypto}
                    previousPrice={previousPrice}
                  />
                );
              })}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {cryptoSymbols.map((symbol) => {
              const history = priceHistory[symbol] || [];
              if (history.length < 2) return null;

              return (
                <CryptoChart key={symbol} symbol={symbol} data={history} />
              );
            })}
          </div>
        </TabsContent>

        <TabsContent value="config">
          <div className="max-w-2xl">
            <AIConfigPanel config={aiConfig} onChange={setAiConfig} />
          </div>
        </TabsContent>
      </Tabs>
    </Suspense>
  );
}
export default Index;
