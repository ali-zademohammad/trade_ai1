import {
  defineConfig,
  loadEnv,
  type ViteDevServer,
  type PreviewServer,
} from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";
import { readFile } from "node:fs/promises";
import handler from "./api/crypto-prices";

function configure(server: ViteDevServer | PreviewServer) {
  server.middlewares.use("/api/mt5", async (_, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    try {
      res.end(await readFile(".mt5.local"));
    } catch {
      res.statusCode = 503;
      res.end("{}");
    }
  });
  server.middlewares.use("/api/crypto-prices", async (req, res) => {
    const controller = new AbortController();
    res.on("close", () => controller.abort());
    try {
      const result = await handler(
        new Request("http://localhost/api/crypto-prices", {
          headers: { authorization: req.headers.authorization ?? "" },
          method: req.method,
          signal: controller.signal,
        }),
      );
      res.writeHead(
        result.status,
        Object.fromEntries(result.headers.entries()),
      );
      res.flushHeaders();
      const reader = result.body?.getReader();
      if (reader)
        while (!res.destroyed) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
    } catch {
      if (!res.headersSent) res.statusCode = 502;
    } finally {
      res.end();
    }
  });
}
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), [
    "COINRANKING_API_KEY",
    "DASHBOARD_TOKEN",
  ]);
  for (const [key, value] of Object.entries(env)) process.env[key] ??= value;
  const options = {
    host: "127.0.0.1",
    port: 8080,
    fs: {
      deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.mt5.local"],
    },
  };
  return {
    server: options,
    preview: options,
    plugins: [
      react(),
      {
        name: "market-api",
        configureServer: configure,
        configurePreviewServer: configure,
      },
    ],
    resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  };
});
