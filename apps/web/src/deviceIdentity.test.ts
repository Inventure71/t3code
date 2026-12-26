import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";
import {
  assignDeviceIdentities,
  DEFAULT_DEVICE_IDENTITY,
  DEVICE_COLORS,
  deviceIconColor,
} from "./deviceIdentity";

it("keeps device identities through catalog changes and gives a same-model device its own code", () => {
  const laptop = { environmentId: EnvironmentId.make("laptop"), label: "Matteo’s MacBook Pro" };
  const mini = { environmentId: EnvironmentId.make("mini"), label: "Mac mini" };
  const rog = { environmentId: EnvironmentId.make("rog"), label: "ROG_Matteo" };
  const initial = assignDeviceIdentities(DEFAULT_DEVICE_IDENTITY, [laptop, mini, rog]);
  expect(initial.assignments).toEqual({
    laptop: { nickname: "MAC" },
    mini: { nickname: "MIN" },
    rog: { nickname: "ROG" },
  });

  const preferences = { ...initial, useNicknames: false, colors: { mini: "pink" as const } };
  const renamed = { ...laptop, label: "Travel laptop" };
  expect(assignDeviceIdentities(preferences, [rog, renamed])).toBe(preferences);

  const second = { ...laptop, environmentId: EnvironmentId.make("second") };
  const next = assignDeviceIdentities(preferences, [second, mini, rog, renamed]);
  expect(next.assignments).toMatchObject({
    ...initial.assignments,
    second: { nickname: "MBP" },
  });
  expect(DEVICE_COLORS[0]).toBe("neutral");
  expect(deviceIconColor(next.colors, second.environmentId)).toBe("neutral");
  expect(deviceIconColor(next.colors, laptop.environmentId)).toBe("neutral");
  expect(deviceIconColor(next.colors, mini.environmentId)).toBe("pink");
  expect(next.colors).toEqual({ mini: "pink" });
  expect(next.useNicknames).toBe(false);
});

it("produces unique ASCII codes when device names collide or have no Latin letters", () => {
  const devices = Array.from({ length: 32 }, (_, index) => ({
    environmentId: EnvironmentId.make(String(index)),
    label: index % 2 === 0 ? "Shared laptop" : "開発機",
  }));
  const result = assignDeviceIdentities(DEFAULT_DEVICE_IDENTITY, devices);
  const names = Object.values(result.assignments).map(({ nickname }) => nickname);
  expect(names).toHaveLength(devices.length);
  expect(new Set(names).size).toBe(devices.length);
  expect(names.every((name) => /^[A-Z]{1,3}$/.test(name))).toBe(true);
});
