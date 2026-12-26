import { createFileRoute, redirect } from "@tanstack/react-router";

import { CustomAppearanceSettings } from "../components/settings/CustomAppearanceSettings";
import { isCustomDesktopFrontend } from "../customDesktopFrontend";

export const Route = createFileRoute("/_chat/settings/custom")({
  beforeLoad: () => {
    if (!isCustomDesktopFrontend) throw redirect({ to: "/settings/appearance" });
  },
  component: CustomAppearanceSettings,
});
