import { createFileRoute, redirect } from "@tanstack/react-router";

import { CustomMacAppearanceSettings } from "../components/settings/CustomMacAppearanceSettings";
import { isCustomMacFrontend } from "../customMacFrontend";

export const Route = createFileRoute("/_chat/settings/custom")({
  beforeLoad: () => {
    if (!isCustomMacFrontend) throw redirect({ to: "/settings/appearance" });
  },
  component: CustomMacAppearanceSettings,
});
