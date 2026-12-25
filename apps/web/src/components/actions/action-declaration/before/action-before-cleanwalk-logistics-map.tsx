"use client";

import dynamic from "next/dynamic";

const CleanwalkLogisticsMap = dynamic(
  () => import("../cleanwalk-logistics-map").then((module) => module.CleanwalkLogisticsMap),
  { ssr: false },
);

export function ActionBeforeCleanwalkLogisticsMap() {
  return <CleanwalkLogisticsMap />;
}
