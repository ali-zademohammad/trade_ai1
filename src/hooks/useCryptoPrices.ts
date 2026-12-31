import { useEffect, useState } from "react";
import type {
  CryptoPricesResponse,
  PriceHistory,
  CryptoPrice,
} from "@/types/crypto";
import { readRates, type Source } from "@/services/market";

export function useCryptoPrices(source: Source, token: string) {
  const [prices, setPrices] = useState<CryptoPricesResponse | null>(null);
  const [priceHistory, setHistory] = useState<Record<string, PriceHistory[]>>(
    {},
  );
  const [error, setError] = useState("");
  useEffect(() => {
    let stopped = false,
      timer: number,
      attempts = 0,
      controller: AbortController;
    let latest: Record<string, CryptoPrice> = {};
    const ttl = source === "coinranking" ? 150000 : 15000;
    function publish(rates: CryptoPrice[]) {
      if (stopped) return;
      const now = Date.now();
      const valid = rates.filter(
        (r) =>
          /^[A-Z0-9]{2,12}$/.test(r.symbol) &&
          Number.isFinite(r.price) &&
          r.price > 0 &&
          Number.isSafeInteger(r.timestamp) &&
          r.timestamp <= now + 2000 &&
          now - r.timestamp < ttl &&
          r.timestamp > (latest[r.symbol]?.timestamp ?? 0),
      );
      if (!valid.length) return;
      latest = { ...latest };
      for (const r of valid) latest[r.symbol] = r;
      setPrices({ prices: latest, serverTime: now });
      setHistory((old) => {
        const next = { ...old };
        for (const r of valid) {
          const h = old[r.symbol] || [];
          next[r.symbol] = [
            ...(h.length && r.timestamp - h[h.length - 1].timestamp > ttl
              ? []
              : h),
            r,
          ].slice(-100);
        }
        return next;
      });
      setError("");
      attempts = 0;
    }
    const expire = window.setInterval(() => {
      const fresh = Object.values(latest).filter(
        (r) => Date.now() - r.timestamp < ttl,
      );
      if (fresh.length !== Object.keys(latest).length) {
        latest = Object.fromEntries(fresh.map((r) => [r.symbol, r]));
        setPrices(
          fresh.length ? { prices: latest, serverTime: Date.now() } : null,
        );
        if (!fresh.length) setError("قیمت‌ها قدیمی شده‌اند. تحلیل متوقف است.");
      }
    }, 1000);
    async function run() {
      if (stopped) return;
      if (source === "demo") {
        publish(
          Object.entries({ BTC: 65000, ETH: 3200, SOL: 140 }).map(
            ([symbol, start]) => ({
              symbol,
              price:
                (latest[symbol]?.price ?? start) *
                (1 + (Math.random() - 0.5) * 0.006),
              timestamp: Date.now(),
            }),
          ),
        );
        timer = window.setTimeout(run, 5000);
        return;
      }
      controller = new AbortController();
      let watchdog = window.setTimeout(
        () => controller.abort(),
        source === "mt5" ? 8000 : 155000,
      );
      try {
        const response = await fetch(
          source === "mt5" ? "/api/mt5" : "/api/crypto-prices",
          {
            cache: "no-store",
            signal: controller.signal,
            headers:
              source === "mt5" ? {} : { Authorization: "Bearer " + token },
          },
        );
        if (stopped) return;
        if (source === "mt5") {
          if (!response.ok) throw Error();
          const data = await response.json();
          if (
            data.demo !== true ||
            !Array.isArray(data.rates) ||
            !data.rates.some(
              (r: CryptoPrice) => Math.abs(Date.now() - r.timestamp) < 15000,
            )
          )
            throw Error();
          publish(data.rates);
          timer = window.setTimeout(run, 3000);
          return;
        }
        if (!response.ok) {
          const reasons: Record<number, string> = {
            401: "رمز داشبورد اشتباه است",
            403: "دسترسی اشتراک رد شد",
            451: "محدودیت دسترسی سرویس",
            503: "متغیرهای سرور تنظیم نشده‌اند",
            429: "محدودیت تعداد درخواست‌ها",
          };
          setError(
            (reasons[response.status] || "خطای سرویس قیمت") +
              " (" +
              response.status +
              ")",
          );
          if ([401, 403, 451, 503, 404].includes(response.status)) return;
        } else if (
          response.body &&
          response.headers.get("content-type")?.includes("text/event-stream")
        ) {
          await readRates(response.body, (r) => {
            clearTimeout(watchdog);
            watchdog = window.setTimeout(() => controller.abort(), 155000);
            publish([r]);
          });
          if (!stopped) setError("جریان قیمت قطع شد. اتصال مجدد…");
        } else {
          setError("مسیر API به‌جای جریان قیمت، پاسخ دیگری برگرداند.");
          return;
        }
      } catch {
        if (!stopped)
          setError(
            source === "mt5"
              ? "قیمت تازه از حساب دمو دریافت نشد. پل محلی و باز بودن بازار را بررسی کنید."
              : "ارتباط با Coinranking برقرار نشد. تلاش مجدد…",
          );
      } finally {
        clearTimeout(watchdog);
      }
      if (!stopped)
        timer = window.setTimeout(run, Math.min(60000, 5000 * 2 ** attempts++));
    }
    void run();
    return () => {
      stopped = true;
      controller?.abort();
      clearInterval(expire);
      clearTimeout(timer);
    };
  }, [source, token]);
  return { prices, priceHistory, error };
}
