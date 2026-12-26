import * as NodeFSP from "node:fs/promises";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

const socketPath = NodePath.join(
  NodeOS.homedir(),
  "Library",
  "Application Support",
  "Gloss",
  "gloss.sock",
);
const isCapability = (token) =>
  typeof token === "string" && /^[A-Za-z0-9._~+/-]{24,512}={0,2}$/.test(token);

function readGlossCapability() {
  return new Promise((resolve) => {
    const request = NodeHttp.get(
      {
        socketPath,
        path: "/v1/browser-access",
        headers: { "Gloss-Client": "t3-ui" },
        timeout: 1_500,
      },
      (reply) => {
        if (reply.statusCode !== 200) {
          reply.resume();
          resolve(null);
          return;
        }

        let body = "";
        reply.setEncoding("utf8");
        reply.on("data", (chunk) => {
          body += chunk;
          if (body.length > 1024) request.destroy();
        });
        reply.on("error", () => resolve(null));
        reply.on("aborted", () => resolve(null));
        reply.on("end", () => {
          try {
            const { token } = JSON.parse(body);
            resolve(isCapability(token) ? token : null);
          } catch {
            resolve(null);
          }
        });
      },
    );
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve(null));
    request.on("close", () => resolve(null));
  });
}

const [mode, folder] = process.argv.slice(2);
const configPath = NodePath.join(folder, "gloss-config.json");
const token = await readGlossCapability();
if (mode === "check") {
  let existing = null;
  try {
    existing = JSON.parse(await NodeFSP.readFile(configPath, "utf8")).token;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  // An unavailable service should not replace a previously authorized build.
  process.exitCode = token === null || token === existing ? 0 : 1;
} else if (mode === "stage") {
  if (token !== null) {
    await NodeFSP.writeFile(configPath, JSON.stringify({ token }), { mode: 0o600, flag: "wx" });
  } else {
    console.log("Gloss browser access is unavailable. The frontend will use standard rendering.");
  }
} else {
  throw new Error("Usage: gloss-config.mjs check|stage <dist>");
}
