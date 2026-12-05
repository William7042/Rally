// Lets `node --test` run Rally's TypeScript modules without a build step:
// Node strips the types, and this hook resolves extensionless and "@/" imports.
import { register } from "node:module";

register("./resolve-hook.mjs", import.meta.url);
