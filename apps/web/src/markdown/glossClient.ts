import { useSyncExternalStore } from "react";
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

let model: string | undefined;
let revision = 0;
const listeners = new Set<() => void>();

export function subscribeGlossModel(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const glossModelRevision = () => revision;
const inactive = () => 0;
const skip = () => () => {};

export function useGlossModelRevision(active: boolean) {
  return useSyncExternalStore(
    active ? subscribeGlossModel : skip,
    active ? glossModelRevision : inactive,
    inactive,
  );
}

// Format replies and status checks can cross while Gloss reloads. An older
// request must never switch the cache back to the previous model.
function observeModel(started: number, name: unknown, digest: unknown) {
  if (started !== revision || typeof name !== "string" || typeof digest !== "string") return;
  const next = JSON.stringify([name, digest]);
  const changed = model !== undefined && model !== next;
  model = next;
  if (!changed) return;
  revision++;
  for (const listener of listeners) listener();
}

let capability: Promise<string | null> | undefined;

async function loadCapability(): Promise<string | null> {
  try {
    const response = await fetch("/gloss-config.json", {
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return null;
    const { token } = (await response.json()) as { token?: unknown };
    return typeof token === "string" && /^[A-Za-z0-9._~+/-]{24,512}={0,2}$/.test(token)
      ? token
      : null;
  } catch {
    return null;
  }
}

async function glossRequest(
  path: "/v1/status" | "/v1/format" | "/v1/feedback" | "/v1/feedback/withdraw",
  body?: unknown,
) {
  const pending = (capability ??= loadCapability());
  const token = await pending;
  if (token === null) {
    if (capability === pending) capability = undefined;
    return null;
  }
  const send = (current: string) =>
    fetch(GLOSS_ORIGIN + path, {
      method: body === undefined ? "GET" : "POST",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${current}`,
        "Gloss-Client": CLIENT,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? null : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  const response = await send(token);
  if (response.status !== 401 && response.status !== 403) return response;
  // A refresh can rotate the local capability while messages are in flight.
  if (capability === pending) capability = undefined;
  const refreshed = (capability ??= loadCapability());
  const next = await refreshed;
  if (next === null && capability === refreshed) capability = undefined;
  return next && next !== token ? send(next) : response;
}

type GlossStatus = "ready" | "loading" | "unavailable";
export type GlossPalettes = Readonly<Record<string, Readonly<Record<string, string>>>>;

async function readGlossDetails(): Promise<{ state: GlossStatus; palettes: GlossPalettes }> {
  try {
    const started = revision;
    const response = await glossRequest("/v1/status");
    if (response?.ok) {
      const { state, styles, latest, models, feedback } = (await response.json()) as {
        feedback?: Partial<FeedbackCapabilities> & { version?: unknown };
        latest?: unknown;
        models?: Array<{ name: string; digest: string }>;
        state?: unknown;
        styles?: Array<{
          name: string;
          builtIn: boolean;
          settings?: { colors?: Record<string, string>; symbols?: string };
        }>;
      };
      publishFeedback(
        feedback?.version === 1
          ? {
              formats: Array.isArray(feedback.formats)
                ? feedback.formats.filter((f) => knownFormats.has(f))
                : [],
              soft: feedback.soft === true,
              lineRoles: Array.isArray(feedback.lineRoles) ? feedback.lineRoles : [],
              maxDepth:
                typeof feedback.maxDepth === "number" && Number.isInteger(feedback.maxDepth)
                  ? Math.min(2, Math.max(0, feedback.maxDepth))
                  : 0,
            }
          : null,
      );
      if (state === "ready" || state === "loading") {
        if (Array.isArray(models))
          observeModel(started, latest, models.find((entry) => entry?.name === latest)?.digest);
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
  publishFeedback(null);
  return { state: "unavailable", palettes: {} };
}

let pendingDetails: ReturnType<typeof readGlossDetails> | undefined;
function sharedDetails() {
  pendingDetails ??= readGlossDetails().finally(() => {
    pendingDetails = undefined;
  });
  return pendingDetails;
}

export function getGlossDetails() {
  // Only the settings panel needs to pick up a newly staged capability between requests.
  capability = loadCapability();
  return sharedDetails();
}

export async function getGlossStatus(): Promise<GlossStatus> {
  return (await sharedDetails()).state;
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
): Promise<GlossResult | typeof glossUnavailable | null> {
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
  const started = revision;
  let response: Response | null;
  try {
    response = await glossRequest("/v1/format", body);
  } catch {
    return glossUnavailable;
  }
  if (response?.status === 503) return glossUnavailable;
  if (!response?.ok) return null;
  try {
    const result = (await response.json()) as {
      resultId?: unknown;
      model?: unknown;
      modelDigest?: unknown;
      offsets?: unknown;
      labels?: { spans?: unknown };
    };
    observeModel(started, result.model, result.modelDigest);
    if (started !== revision) return null;
    return result.offsets === "utf16" && Array.isArray(result.labels?.spans)
      ? {
          text,
          resultId:
            typeof result.resultId === "string" && result.resultId ? result.resultId : undefined,
          spans: result.labels.spans.filter((span: unknown) => isGlossSpan(span, text.length)),
        }
      : null;
  } catch {
    return null;
  }
}

export type GlossResult = {
  text: string;
  resultId: string | undefined;
  spans: readonly GlossSpan[];
};

export type FeedbackCapabilities = {
  formats: string[];
  soft: boolean;
  lineRoles: string[];
  maxDepth: number;
};
let canCorrect: FeedbackCapabilities | null = null;
let checkedAt = 0;
const feedbackListeners = new Set<() => void>();
function publishFeedback(enabled: FeedbackCapabilities | null) {
  checkedAt = Date.now();
  if (JSON.stringify(canCorrect) === JSON.stringify(enabled)) return;
  canCorrect = enabled;
  for (const listener of feedbackListeners) listener();
}
function subscribeFeedback(listener: () => void) {
  feedbackListeners.add(listener);
  if (Date.now() - checkedAt > 60_000) void sharedDetails();
  return () => {
    feedbackListeners.delete(listener);
  };
}
const unsupported = () => null;
export function useGlossFeedback(active: boolean) {
  return useSyncExternalStore(
    active ? subscribeFeedback : skip,
    active ? () => canCorrect : unsupported,
    unsupported,
  );
}

export async function submitGlossFeedback(
  payload: { feedbackId: string; resultId?: string },
  withdraw = false,
) {
  try {
    if (!canCorrect) await sharedDetails();
    if (!canCorrect) return "unavailable";
    const response = await glossRequest(
      withdraw ? "/v1/feedback/withdraw" : "/v1/feedback",
      payload,
    );
    if (!response) return "unavailable";
    const receipt = (await response.json()) as {
      feedbackId?: unknown;
      status?: unknown;
      linked?: unknown;
      error?: { code?: unknown };
    };
    if (response.status === 409) {
      if (receipt.error?.code === "result_mismatch") return "mismatch";
      if (receipt.error?.code === "feedback_conflict") return "conflict";
    }
    if (
      response.status === 200 &&
      receipt.feedbackId === payload.feedbackId &&
      typeof receipt.linked === "boolean"
    ) {
      if (receipt.status === "withdrawn") return "withdrawn";
      if (!withdraw && receipt.status === "pending" && receipt.linked === Boolean(payload.resultId))
        return "pending";
    }
    return response.status >= 400 && response.status < 500 ? "rejected" : "uncertain";
  } catch {
    return "uncertain";
  }
}
