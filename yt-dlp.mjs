import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execute = promisify(execFile);
const bundled = fileURLToPath(
  new URL("../.build/sway-tools/yt-dlp", import.meta.url),
);

export async function runYtDlp(args, signal, run = execute) {
  const options = { signal, timeout: 300000, maxBuffer: 8 * 1024 * 1024 };
  // Finder launches can omit Homebrew's uv, FFmpeg and Deno.
  if (process.platform === "darwin") {
    options.env = {
      ...process.env,
      PATH: `${process.env.PATH || "/usr/bin:/bin"}:/opt/homebrew/bin:/usr/local/bin`,
    };
  }
  try {
    return await run(bundled, args, options);
  } catch (error) {
    if (error.code === "ENOENT") return run("yt-dlp", args, options);
    // The release zipapp uses /usr/bin/env python3, which can pick up
    // the analysis venv. Only retry interpreter startup failures.
    if (
      !/^(ImportError: .*unsupported version of Python|(?:\/usr\/bin\/)?env: .*python3.*No such file)/im.test(
        error.stderr,
      )
    )
      throw error;
  }

  let python;
  try {
    const result = await run(
      "uv",
      [
        "python",
        "find",
        "--system",
        "--no-python-downloads",
        "--no-cache",
        ">=3.11",
      ],
      options,
    );
    python = result.stdout.trim();
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error(
      "YouTube requires Python 3.11 or newer. Run uv python install 3.11 or put a compatible python3 first on PATH.",
      { cause: error },
    );
  }
  return run(python, ["-I", bundled, ...args], options);
}
