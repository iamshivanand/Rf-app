/**
 * Guards against a silent NestJS DI failure.
 *
 * `import type { X }` is erased at compile time, so a class that is
 * constructor-injected through a type-only import has no runtime metadata and
 * Nest fails at boot with "can't resolve dependencies of X (?)".
 *
 * TypeScript cannot catch this (the types are correct) and Biome's import
 * organiser will happily produce it, so it gets its own check.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SRC = join(ROOT, "apps", "api", "src");

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (full.endsWith(".ts") && !full.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

function typeOnlyImports(source) {
  const names = new Set();
  for (const match of source.matchAll(/import\s+type\s*\{([^}]*)\}/g)) {
    for (const part of match[1].split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/)
        .pop()
        ?.trim();
      if (name) names.add(name);
    }
  }
  for (const match of source.matchAll(/import\s+type\s+([A-Za-z0-9_$]+)\s+from/g)) {
    names.add(match[1]);
  }
  // Inline form: import { type Foo, bar } from "..."
  for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from/g)) {
    for (const part of match[1].split(",")) {
      const inline = /^\s*type\s+([A-Za-z0-9_$]+)/.exec(part);
      if (inline) names.add(inline[1]);
    }
  }
  return names;
}

function injectedTypes(source) {
  const names = new Set();
  for (const ctor of source.matchAll(/constructor\s*\(([\s\S]*?)\)\s*\{/g)) {
    for (const param of ctor[1].split(",")) {
      // An explicit @Inject(TOKEN) supplies the runtime token, so the type
      // import can safely be type-only (e.g. `Database`, `Redis`).
      if (/@Inject\s*\(/.test(param)) continue;
      const match =
        /^\s*(?:@[A-Za-z0-9_$.]+\([^)]*\)\s*)*(?:(?:private|public|protected|readonly)\s+)*[A-Za-z0-9_$]+\s*:\s*([A-Za-z0-9_$]+)/.exec(
          param,
        );
      if (match) names.add(match[1]);
    }
  }
  return names;
}

const problems = [];

for (const file of walk(SRC)) {
  const source = readFileSync(file, "utf8");
  const typeImports = typeOnlyImports(source);
  if (typeImports.size === 0) continue;

  for (const injected of injectedTypes(source)) {
    if (typeImports.has(injected)) {
      problems.push(
        `${relative(ROOT, file)}: ${injected} is constructor-injected but imported with \`import type\``,
      );
    }
  }
}

if (problems.length > 0) {
  console.error("DI import check failed:\n");
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error("\nUse a value import for injected classes; Nest needs the runtime metadata.");
  process.exit(1);
}

console.log("DI imports OK — every injected class is a value import");
