#!/usr/bin/env node

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";

class CatalogError extends Schema.TaggedError<CatalogError>()("CatalogError", {
  message: Schema.String,
}) {}

type Entry = { raw: string; value: string };

function parseCatalog(source: string) {
  const entries = new Map<string, Entry>();
  const json = source.trimEnd();
  if (json === "{}") return entries;
  const parsed = JSON.parse(json) as Record<string, unknown>;
  if (!json.startsWith("{\n") || !json.endsWith("\n}"))
    throw new CatalogError({ message: "Unsupported catalog layout" });
  // Keep the original multiline values and order to avoid reformatting the entire catalog.
  const chunks = json.slice(2, -2).split(/,\n(?=  "[0-9a-f]{16}": )/);
  const keys = Object.keys(parsed);
  if (chunks.length !== keys.length)
    throw new CatalogError({ message: "Duplicate or malformed catalog keys" });
  for (const [index, raw] of chunks.entries()) {
    const key = keys[index]!;
    const prefix = `  "${key}": `;
    if (!/^[0-9a-f]{16}$/.test(key) || !raw.startsWith(prefix))
      throw new CatalogError({ message: `Unsupported catalog entry ${key}` });
    const value = JSON.stringify(parsed[key]);
    if (JSON.stringify(JSON.parse(raw.slice(prefix.length))) !== value)
      throw new CatalogError({ message: `Ambiguous catalog entry ${key}` });
    entries.set(key, { raw, value });
  }
  return entries;
}

export function mergeCatalog(base: string, upstream: string, patch: string) {
  const before = parseCatalog(base);
  const merged = parseCatalog(upstream);
  const local = parseCatalog(patch);
  for (const key of new Set([...local.keys(), ...before.keys()])) {
    const original = before.get(key)?.value;
    const incoming = merged.get(key)?.value;
    const custom = local.get(key);
    if (custom?.value === original || custom?.value === incoming) continue;
    if (incoming !== original)
      throw new CatalogError({ message: `Both sides changed translation ${key}` });
    if (custom) merged.set(key, custom);
    else merged.delete(key);
  }
  if (!merged.size) return "{}\n";
  const output = "{\n" + Array.from(merged.values(), (entry) => entry.raw).join(",\n") + "\n}\n";
  const check = parseCatalog(output);
  if (
    check.size !== merged.size ||
    [...merged].some(([key, entry]) => check.get(key)?.value !== entry.value)
  )
    throw new CatalogError({ message: "Merged catalog did not round-trip" });
  return output;
}

const processCatalog = Effect.fn("processCatalog")(function* (
  directory: string,
  name: string,
  verify: boolean,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = (version: string) => path.join(directory, name + "." + version);
  const base = yield* fs.readFileString(file("base"));
  const upstream = yield* fs.readFileString(file("upstream"));
  const patch = yield* fs.readFileString(file("patch"));
  const actual = verify ? yield* fs.readFileString(file("result")) : null;
  const merged = yield* Effect.try({
    try: () => {
      const output = mergeCatalog(base, upstream, patch);
      if (actual !== null) {
        const expected = parseCatalog(output);
        const result = parseCatalog(actual);
        if (
          result.size !== expected.size ||
          [...expected].some(([key, entry]) => result.get(key)?.value !== entry.value)
        )
          throw new CatalogError({
            message: "Replayed translations differ from the three-way merge",
          });
      }
      return output;
    },
    catch: (cause) =>
      new CatalogError({
        message: `${name} — ${cause instanceof Error ? cause.message : String(cause)}`,
      }),
  });
  if (!verify) yield* fs.writeFileString(file("result"), merged);
});

const command = Command.make(
  "catalogs",
  {
    verify: Flag.Boolean("verify").pipe(Flag.withDefault(false)),
    directory: Argument.String("directory"),
    names: Argument.String("name").pipe(Argument.variadic()),
  },
  ({ directory, names, verify }) =>
    Effect.forEach(names, (name) => processCatalog(directory, name, verify), { discard: true }),
);

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
