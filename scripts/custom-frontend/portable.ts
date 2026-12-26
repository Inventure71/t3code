#!/usr/bin/env node
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import { vitePlusCommand } from "../check-changed-command.ts";

class FrontendBuildError extends Schema.TaggedError<FrontendBuildError>()("FrontendBuildError", {
  message: Schema.String,
}) {}

export const buildPortable = Effect.fn("buildPortable")(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const root = yield* path.fromFileUrl(new URL("../../", import.meta.url));
  const refresh = yield* fs.readFileString(path.join(root, "scripts/custom-frontend/refresh"));
  const version = /^base=v(\d+\.\d+\.\d+-nightly\.\d+\.\d+)\r?$/m.exec(refresh)?.[1];
  if (!version) return yield* new FrontendBuildError({ message: "Missing pinned Nightly version" });
  const dir = path.join(root, ".t3");
  yield* fs.makeDirectory(dir, { recursive: true });
  const target = path.join(dir, "desktop-frontend");
  const marker = ".portable-frontend";
  const replacing = yield* fs.exists(target);
  if (replacing && !(yield* fs.exists(path.join(target, marker)))) {
    return yield* new FrontendBuildError({ message: "Unrecognized output folder: " + target });
  }
  const scratch = yield* fs.makeTempDirectoryScoped({ directory: dir, prefix: "portable-" });
  const stage = path.join(scratch, "dist");
  const [command, args] = vitePlusCommand(
    ["build", "--mode", "portable", "--outDir", stage],
    yield* HostProcess.Platform,
  );
  const child = yield* spawner.spawn(
    ChildProcess.make(command, args, {
      cwd: path.join(root, "apps/web"),
      env: { APP_VERSION: version, VITE_HTTP_URL: "", VITE_WS_URL: "" },
      extendEnv: true,
      stdout: "inherit",
      stderr: "inherit",
    }),
  );
  const code = yield* child.exitCode;
  if (code !== 0)
    return yield* new FrontendBuildError({ message: "Build failed with exit code " + code });
  const files = yield* fs.readDirectory(stage);
  if (
    !files.includes("index.html") ||
    files.some((name) =>
      ["gloss-config.json", "forecast-history.json", "forecast-quota.json"].includes(name),
    )
  ) {
    return yield* new FrontendBuildError({
      message: "Incomplete build or private files in portable output",
    });
  }
  yield* fs.writeFileString(path.join(stage, marker), version);
  const previous = path.join(dir, "desktop-frontend.previous");
  yield* Effect.uninterruptible(
    Effect.gen(function* () {
      if (replacing) yield* fs.rename(target, previous);
      yield* fs
        .rename(stage, target)
        .pipe(
          Effect.onError(() =>
            replacing ? fs.rename(previous, target).pipe(Effect.orDie) : Effect.void,
          ),
        );
      if (replacing) yield* fs.remove(previous, { recursive: true });
    }),
  );
  yield* Console.log("T3 Code " + version + " custom frontend: " + target);
}, Effect.scoped);

if (import.meta.main) {
  Command.run(
    Command.make("build:custom", {}, () => buildPortable()),
    { version: "1.0.0" },
  ).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
}
