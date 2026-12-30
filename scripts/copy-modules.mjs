import { cpSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const output = process.argv[2];
const copied = new Set();

// Preserve npm's hoisted and nested module paths, including package licenses.
function copyDependencies(folder, dependencies) {
  for (const name of Object.keys(dependencies ?? {})) {
    let parent = folder;
    let source = join(parent, "node_modules", name);
    while (!existsSync(join(source, "package.json"))) {
      if (parent === ".") throw new Error("Missing dependency " + name);
      parent = dirname(parent);
      source = join(parent, "node_modules", name);
    }
    if (copied.has(source)) continue;
    copied.add(source);
    cpSync(source, join(output, source), {
      recursive: true,
      filter: (path) => path !== join(source, "node_modules"),
    });
    const manifest = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
    copyDependencies(source, manifest.dependencies);
  }
}

copyDependencies(".", { "node-taglib-sharp": true });
