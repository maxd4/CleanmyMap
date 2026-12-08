"use client";

import { usePathname } from "next/navigation";
import { DisplayModeInitializer } from "@/components/ui/display-mode-initializer";

export function RootLayoutHead() {
  const pathname = usePathname();
  if (pathname === "/preview/actions/new") return null;
  return <DisplayModeInitializer />;
}
