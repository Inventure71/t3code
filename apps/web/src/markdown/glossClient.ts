import { glossColors, type GlossRequestStyle } from "../glossPreferences";

const GLOSS_ORIGIN = "http://127.0.0.1:46252";
const CLIENT = "t3-ui";
const knownColors: ReadonlySet<string> = new Set(glossColors);
const knownFormats: ReadonlySet<string> = new Set([
  "bold",
  "dim",
  "italic",
  "dimItalic",
  "strike",
  "dimStrike",
]);

export type GlossSpan = {
  start: number;
  end: number;
  label: string;
  color?: string;
  format?: string;
  soft?: boolean;
};

export const glossUnavailable = Symbol("glossUnavailable");

let capability: Promise<string | null> | undefined;

async function loadCapability(): Promise<string | null> {
  try {
    const response = await fetch("/gloss-config.json", { credentials: "omit", cache: "no-store" });
    if (!response.ok) return null;
    const { token } = (await response.json()) as { token?: unknown };
    return typeof token === "string" && /^[A-Za-z0-9._~+/-]{24,512}={0,2}$/.test(token)
      ? token
      : null;
  } catch {
    return null;
  }
}

async function glossRequest(path: "/v1/status" | "/v1/format", body?: unknown) {
  const token = await (capability ??= loadCapability());
  if (token === null) return null;
  return fetch(GLOSS_ORIGIN + path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${token}`,
      "Gloss-Client": CLIENT,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? null : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
}

type GlossStatus = "ready" | "loading" | "unavailable";
export type GlossPalettes = Readonly<Record<string, Readonly<Record<string, string>>>>;

async function readGlossDetails(): Promise<{ state: GlossStatus; palettes: GlossPalettes }> {
  try {
    const response = await glossRequest("/v1/status");
    if (response?.ok) {
      const { state, styles } = (await response.json()) as {
        state?: unknown;
        styles?: Array<{
          name: string;
          builtIn: boolean;
          settings?: { colors?: Record<string, string>; symbols?: string };
        }>;
      };
      if (state === "ready" || state === "loading") {
        const palettes = Object.fromEntries(
          (Array.isArray(styles) ? styles : [])
            .filter((style) => style?.builtIn && typeof style.name === "string")
            .map(({ name, settings }) => [
              name,
              { ...settings?.colors, symbol: settings?.symbols ?? "off" },
            ]),
        );
        return { state, palettes };
      }
    }
  } catch {
    // Appearance settings remain readable without Gloss.
  }
  return { state: "unavailable", palettes: {} };
}

export function getGlossDetails() {
  // Only the settings panel needs to pick up a newly staged capability between requests.
  capability = loadCapability();
  return readGlossDetails();
}

export async function getGlossStatus(): Promise<GlossStatus> {
  return (await readGlossDetails()).state;
}

function isGlossSpan(value: unknown, length: number): value is GlossSpan {
  if (typeof value !== "object" || value === null) return false;
  const span = value as Record<string, unknown>;
  return (
    typeof span.start === "number" &&
    typeof span.end === "number" &&
    Number.isInteger(span.start) &&
    Number.isInteger(span.end) &&
    span.start >= 0 &&
    span.start < span.end &&
    span.end <= length &&
    typeof span.label === "string" &&
    (span.color === undefined || (typeof span.color === "string" && knownColors.has(span.color))) &&
    (span.format === undefined ||
      (typeof span.format === "string" && knownFormats.has(span.format))) &&
    (span.soft === undefined || typeof span.soft === "boolean")
  );
}

export async function requestGlossSpans(
  text: string,
  style: GlossRequestStyle,
): Promise<readonly GlossSpan[] | typeof glossUnavailable | null> {
  const body = {
    text,
    model: "latest",
    offsets: "utf16",
    returns: ["labels"],
    style: {
      base: style.base,
      settings: {
        ...style.settings,
        authorMarkdown: "keep",
        structure: false,
        splits: false,
        joinContinuations: false,
      },
    },
  };
  let response: Response | null;
  try {
    response = await glossRequest("/v1/format", body);
  } catch {
    return glossUnavailable;
  }
  if (response?.status === 503) return glossUnavailable;
  if (!response?.ok) return null;
  try {
    const result = (await response.json()) as { offsets?: unknown; labels?: { spans?: unknown } };
    return result.offsets === "utf16" && Array.isArray(result.labels?.spans)
      ? result.labels.spans.filter((span: unknown) => isGlossSpan(span, text.length))
      : null;
  } catch {
    return null;
  }
}
