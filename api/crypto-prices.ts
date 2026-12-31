export const config = { runtime: "edge" };

export default async function handler(req: Request) {
  const key = process.env.COINRANKING_API_KEY;
  const password = process.env.DASHBOARD_TOKEN;
  const fail = (status: number) =>
    Response.json(
      { status },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  if (req.method !== "GET") return fail(405);
  if (!password || !key) return fail(503);
  if (req.headers.get("authorization") !== "Bearer " + password)
    return fail(401);
  const url = new URL("https://api.coinranking.com/v2/real-time/sse/rates");
  for (const id of ["Qwsogvtv82FCd", "razxDUgYGNAdQ"])
    url.searchParams.append("currency-uuids[]", id);
  try {
    const upstream = await fetch(url, {
      headers: { "x-access-token": key, Accept: "text/event-stream" },
      redirect: "error",
      signal: req.signal,
    });
    if (
      !upstream.ok ||
      !upstream.body ||
      !upstream.headers.get("content-type")?.includes("text/event-stream")
    ) {
      await upstream.body?.cancel();
      return fail(
        [429, 451, 403].includes(upstream.status) ? upstream.status : 502,
      );
    }
    return new Response(upstream.body, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "private, no-store, no-transform",
      },
    });
  } catch {
    return fail(502);
  }
}
