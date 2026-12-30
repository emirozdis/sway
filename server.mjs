import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { api } from "./music-api.mjs";
export function serve(port = 4173) {
  const server = createServer((req, res) =>
    api(req, res, async () => {
      if (!["/", "/dist/index.html", "/index.html"].includes(req.url))
        return res.writeHead(404).end();
      try {
        const page = await readFile(
          new URL("./dist/index.html", import.meta.url),
        );
        res
          .writeHead(200, {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
          })
          .end(page);
      } catch {
        res.writeHead(503).end("Build Sway first.");
      }
    }),
  );
  return server.listen(port, "127.0.0.1");
}
if (import.meta.main) serve();
