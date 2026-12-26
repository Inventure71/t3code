// The original sprite sheet is indexed in this order.
export const SHEET_SCENES = [
  "aurora",
  "clouds",
  "sea",
  "shore",
  "breakwater",
  "line",
  "embers",
  "rain",
  "magnetic-dust",
  "bioluminescent-tide",
  "lava-lamp",
  "koi-pond",
  "dunes",
  "night-garden",
  "meteor-shower",
  "circuit-board",
  "moon-jellies",
  "event-horizon",
  "snowfall",
  "fireworks",
] as const;

const PAINTED_SCENES = [
  "starry-night",
  "great-wave",
  "rhone",
  "orbital-loom",
  "paper-gates",
  "silk-peaks",
  "golden-eclipse",
] as const;
export type PaintedScene = (typeof PAINTED_SCENES)[number];
export const ART_SCENES = [
  ...PAINTED_SCENES,
  "the-scream",
  "composition-viii",
  "midnight-express",
] as const;
const WATER_SCENES = ["leviathan", "caustics", "hanging-falls"] as const;
const NATURE_SCENES = ["murmuration", "frost"] as const;
const ABSTRACT_SCENES = [
  "chladni-plate",
  "echo-mapping",
  "tesseract",
  "infinite-city",
  "elastic-universe",
] as const;
export const RIPPLE_SCENES = [
  ...SHEET_SCENES,
  ...WATER_SCENES,
  ...NATURE_SCENES,
  ...ABSTRACT_SCENES,
  ...ART_SCENES,
] as const;
export const LIBRARIES = ["all", "water", "nature", "abstract", "art"] as const;
export type RippleLibrary = (typeof LIBRARIES)[number];
export const LIBRARY_SCENES: Record<RippleLibrary, readonly RippleSceneId[]> = {
  all: RIPPLE_SCENES,
  water: [
    "sea",
    "shore",
    "breakwater",
    "rain",
    "bioluminescent-tide",
    "koi-pond",
    "moon-jellies",
    ...WATER_SCENES,
  ],
  nature: [
    "aurora",
    "clouds",
    "embers",
    "dunes",
    "night-garden",
    "meteor-shower",
    "snowfall",
    "fireworks",
    ...NATURE_SCENES,
  ],
  abstract: [
    "line",
    "magnetic-dust",
    "lava-lamp",
    "circuit-board",
    "event-horizon",
    ...ABSTRACT_SCENES,
  ],
  art: ART_SCENES,
};

export type RippleSceneId = (typeof RIPPLE_SCENES)[number];

function shuffledScenes(seed: number, scenes: readonly RippleSceneId[]) {
  // macOS awk uses BSD random(), initialized with 31 Park–Miller values.
  const state = new Uint32Array(31);
  state[0] = seed;
  for (let index = 1; index < state.length; index++) {
    state[index] = (16_807 * state[index - 1]!) % 2_147_483_647;
  }
  let front = 3;
  let rear = 0;
  const random = () => {
    const value = (state[front]! + state[rear]!) >>> 0;
    state[front] = value;
    front = (front + 1) % state.length;
    rear = (rear + 1) % state.length;
    return (value >>> 1) / 2_147_483_648;
  };
  for (let index = 0; index < 310; index++) random();
  const order = [...scenes];
  for (let index = order.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    [order[index], order[swap]] = [order[swap]!, order[index]!];
  }
  return order;
}

const DAILY_SCENE_SLOTS = 8;
const DAY_MS = 86_400_000;

export function rippleDailyOrder(
  day: number,
  scenes: readonly RippleSceneId[] = RIPPLE_SCENES,
): RippleSceneId[] {
  const year = Math.floor(day / 10_000);
  const month = Math.floor(day / 100) % 100;
  const dayNumber = Date.UTC(year, month - 1, day % 100) / DAY_MS;
  const start = dayNumber * DAILY_SCENE_SLOTS;
  const length = scenes.length;
  if (length === 0) return rippleDailyOrder(day, RIPPLE_SCENES);
  if (length <= 2)
    return Array.from({ length: DAILY_SCENE_SLOTS }, (_, slot) => scenes[slot % length]!);
  let block = Math.floor(start / length);
  let order = rotationBlock(block, scenes);

  return Array.from({ length: DAILY_SCENE_SLOTS }, (_, slot) => {
    const nextBlock = Math.floor((start + slot) / length);
    if (nextBlock !== block) {
      block = nextBlock;
      order = rotationBlock(block, scenes);
    }
    return order[(start + slot) % length]!;
  });
}

function rotationBlock(block: number, scenes: readonly RippleSceneId[]) {
  const order = shuffledScenes(block + 1, scenes);
  // Swapping the first two leaves the previous block's final scene predictable.
  if (order[0] === shuffledScenes(block, scenes).at(-1))
    [order[0], order[1]] = [order[1]!, order[0]!];
  return order;
}

export function rippleSlot(now: Date, switchMinutes: readonly number[]) {
  const minute = now.getHours() * 60 + now.getMinutes();
  const slot = switchMinutes.findLastIndex((start) => minute >= start);
  const sceneDay = new Date(now);
  if (slot < 0) sceneDay.setDate(sceneDay.getDate() - 1);
  const day =
    sceneDay.getFullYear() * 10_000 + (sceneDay.getMonth() + 1) * 100 + sceneDay.getDate();
  const next = new Date(now);
  const upcoming = switchMinutes[slot + 1] ?? switchMinutes[0]! + 1440;
  next.setHours(Math.floor(upcoming / 60), upcoming % 60, 0, 0);
  const activeSlot = slot < 0 ? switchMinutes.length - 1 : slot;
  return {
    day,
    slot: activeSlot,
    key: day * 1440 + switchMinutes[activeSlot]!,
    refreshInMs: next.getTime() - now.getTime(),
  };
}
