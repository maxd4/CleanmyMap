import type { ReactNode } from "react";

type DashboardEntranceProps = {
  children: ReactNode;
  className?: string;
};

export function DashboardEntrance({
  children,
  className,
}: DashboardEntranceProps) {
  return (
    <div className={className}>
      {children}
    </div>
  );
}
