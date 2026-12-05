import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

export async function resolve(specifier, context, next) {
  let target = specifier;
  if (target.startsWith("@/")) target = pathToFileURL(path.join(root, target.slice(2))).href;
  const relative = target.startsWith("./") || target.startsWith("../") || target.startsWith("file:");
  if (relative && !path.extname(target.split("?")[0])) {
    const base = target.startsWith("file:") ? fileURLToPath(target) : fileURLToPath(new URL(target, context.parentURL));
    for (const candidate of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) {
      if (existsSync(candidate)) return next(pathToFileURL(candidate).href, context);
    }
  }
  return next(target, context);
}
