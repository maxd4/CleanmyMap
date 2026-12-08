type NavigationGridIconName =
  | "BarChart3"
  | "Compass"
  | "DownloadCloud"
  | "FileText"
  | "Info"
  | "Layers"
  | "LockKeyhole"
  | "ShieldCheck"
  | "Search"
  | "Settings"
  | "UserPlus"
  | "LayoutDashboard"
  | "ArrowRight"
  | "Handshake"
  | "Users";

export interface NavigationGridItem {
  icon: NavigationGridIconName;
  title: string;
  desc: string;
  iconBg: string;
  iconColor: string;
  accent: string;
  ring: string;
  dot: string;
  href: string;
}
