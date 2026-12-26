import { expect, it } from "vite-plus/test";
import { mergeCatalog } from "./catalogs.ts";

const first = '  "0000000000000001": "one"';
const second = '  "0000000000000002": [\n    "two",\n    ["number"]\n  ]';
const third = '  "0000000000000003": "three"';
const catalog = (...entries: string[]) =>
  entries.length ? "{\n" + entries.join(",\n") + "\n}\n" : "{}\n";

it("keeps upstream order and multiline formatting through independent edits and deletions", () => {
  const changed = first.replace("one", "uno");
  expect(mergeCatalog(catalog(first), catalog(second, first), catalog(changed, third))).toBe(
    catalog(second, changed, third),
  );
  expect(mergeCatalog(catalog(first, third), catalog(second, first), catalog(third))).toBe(
    catalog(second),
  );
  expect(mergeCatalog(catalog(first), catalog(changed), catalog(changed))).toBe(catalog(changed));
});

it("refuses conflicting edits, edits against deletions, and ambiguous input", () => {
  const changed = first.replace("one", "uno");
  expect(() =>
    mergeCatalog(catalog(first), catalog(changed), catalog(first.replace("one", "un"))),
  ).toThrow("0000000000000001");
  expect(() => mergeCatalog(catalog(first), catalog(changed), catalog())).toThrow(
    "0000000000000001",
  );
  expect(() => mergeCatalog(catalog(first), catalog(), catalog(changed))).toThrow(
    "0000000000000001",
  );
  expect(() => mergeCatalog(catalog(), catalog(first, first), catalog())).toThrow("Duplicate");
  expect(() => mergeCatalog(catalog(), catalog(first), catalog(changed))).toThrow(
    "0000000000000001",
  );
});
