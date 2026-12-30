import { search, download } from "./youtube.mjs";
import { libraryFile } from "./library-files.mjs";

let youtubeActive = false;
export async function api(req, res, next) {
  const isLibrary = req.url === "/sway-library";
  if (!isLibrary && req.url !== "/sway-youtube") return next();
  const host = req.headers.host;
  if (
    req.method !== "POST" ||
    !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
    req.headers.origin !== "http://" + host ||
    req.headers["content-type"] !== (isLibrary ? "application/octet-stream" : "application/json")
  ) {
    res.writeHead(403).end();
    return;
  }
  if (isLibrary) return libraryFile(req, res);
  if (youtubeActive)
    return res.writeHead(409).end("Another request is running.");
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  youtubeActive = true;
  try {
    let data = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      data += chunk;
      if (data.length > 4096) throw Error("Request too large");
    }
    const { query, id, format, edits } = JSON.parse(data);
    res.setHeader("Cache-Control", "no-store");
    if (typeof query === "string") {
      const result = await search(query, controller.signal);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(result));
    } else {
      const bytes = await download(id, format, controller.signal, edits);
      res.setHeader("Content-Type", "application/octet-stream");
      res.end(bytes);
    }
  } catch (e) {
    res.writeHead(400, { "Content-Type": "text/plain" }).end(e.message);
  } finally {
    youtubeActive = false;
  }
}
