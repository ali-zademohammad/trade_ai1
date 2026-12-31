export type Source = "demo" | "coinranking" | "mt5";
const symbols = new Map([
  ["Qwsogvtv82FCd", "BTC"],
  ["razxDUgYGNAdQ", "ETH"],
]);

export function parseRate(line: string) {
  if (!line.startsWith("data:")) return;
  const event = JSON.parse(line.slice(5));
  if (event.type === "error") throw Error("اشتراک قیمت پذیرفته نشد");
  const symbol = symbols.get(event.currencyUuid);
  const price = Number(event.price);
  if (event.type === "rate" && symbol && Number.isFinite(price) && price > 0)
    return { symbol, price, timestamp: Date.now() };
}
export async function readRates(
  stream: ReadableStream<Uint8Array>,
  accept: (rate: NonNullable<ReturnType<typeof parseRate>>) => void,
) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (pending + decoder.decode(value, { stream: true })).split(
        "\n",
      );
      pending = lines.pop()!;
      if (pending.length > 65536) throw Error("پیام قیمت نامعتبر است");
      for (const line of lines) {
        const rate = parseRate(line);
        if (rate) accept(rate);
      }
    }
  } finally {
    await reader.cancel();
  }
}
