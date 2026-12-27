"use client";

import { memo } from "react";
import {
  ArrowRight,
  BarChart,
  CheckCircle2,
  Download,
  Info,
  Pin,
  Sparkles,
  UserPlus,
  Users,
  Zap,
} from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";

type ChatContextSidebarProps = {
  tone?: "light" | "dark";
};

const theme = {
  light: {
    root: "border-rose-100/80 bg-rose-50/30",
    card: "bg-white border-rose-100 shadow-sm",
    featureIcon: "bg-rose-50 text-rose-500",
    channelIcon: "bg-slate-50 text-slate-500",
    heading: "text-slate-800",
    caption: "text-slate-500",
    ruleIcon: "text-emerald-500 mt-0.5 shrink-0",
    ruleText: "text-slate-600",
    link: "text-rose-600",
    template: "border-rose-100 bg-rose-50/50 text-rose-700 hover:bg-rose-50",
    channelLabel: "text-slate-500",
    channelValue: "text-slate-800 font-bold",
    inviteTone: "secondary",
    inviteClass: "text-rose-600 bg-rose-50 border-rose-100 hover:bg-rose-100",
    action: "text-rose-700 hover:bg-rose-50",
    actionIcon: "text-rose-400",
  },
  dark: {
    root: "border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50",
    card: "bg-slate-800/50 border-slate-700",
    featureIcon: "bg-indigo-500/20 text-indigo-400",
    channelIcon: "bg-slate-700 text-slate-300",
    heading: "text-slate-200",
    caption: "text-slate-400",
    ruleIcon: "text-emerald-400 mt-0.5 shrink-0",
    ruleText: "text-slate-300",
    link: "text-indigo-400",
    template: "border-slate-700 bg-slate-800/50 text-slate-300 hover:bg-slate-800",
    channelLabel: "text-slate-400",
    channelValue: "text-slate-200 font-bold",
    inviteTone: "tertiary",
    inviteClass: "",
    action: "text-slate-300 hover:bg-slate-800",
    actionIcon: "text-indigo-400",
  },
} as const;

const goodPractices = [
  "Restez bienveillant·e et courtois·e",
  "Partagez des infos fiables et utiles",
  "Évitez le spam et les hors-sujets",
];

const templates = [
  { label: "Recherche de bénévoles", icon: Users },
  { label: "Demande de relai", icon: Zap },
  { label: "Annonce locale", icon: Pin },
];

const usefulActions = [
  { label: "Épingler un message", icon: Pin },
  { label: "Créer un sondage", icon: BarChart },
  { label: "Exporter les infos du canal", icon: Download },
];

export const ChatContextSidebar = memo(function ChatContextSidebar({
  tone = "dark",
}: ChatContextSidebarProps) {
  const styles = theme[tone];

  return (
    <aside className={`w-80 flex-shrink-0 flex flex-col p-4 space-y-4 overflow-y-auto border-l custom-scrollbar ${styles.root}`}>
      <div className={`p-4 rounded-3xl border ${styles.card}`}>
        <div className="flex gap-3 mb-4">
          <div className={`p-2 rounded-xl h-fit ${styles.featureIcon}`}><CheckCircle2 size={18} /></div>
          <div>
            <h3 className={`text-sm font-black ${styles.heading}`}>Bonnes pratiques</h3>
            <p className={`cmm-text-caption ${styles.caption}`}>Pour des échanges utiles et respectueux</p>
          </div>
        </div>
        <ul className="space-y-2 mb-4">
          {goodPractices.map(rule => <li key={rule} className="flex gap-2 items-start text-xs">
            <CheckCircle2 size={14} className={styles.ruleIcon} /><span className={styles.ruleText}>{rule}</span>
          </li>)}
        </ul>
        <button className={`text-xs font-bold hover:underline ${styles.link}`}>Voir toutes les règles →</button>
      </div>

      <div className={`p-4 rounded-3xl border ${styles.card}`}>
        <div className="flex gap-3 mb-4">
          <div className={`p-2 rounded-xl h-fit ${styles.featureIcon}`}><Sparkles size={18} /></div>
          <div>
            <h3 className={`text-sm font-black ${styles.heading}`}>Modèles rapides</h3>
            <p className={`cmm-text-caption ${styles.caption}`}>Gagnez du temps avec nos modèles</p>
          </div>
        </div>
        <div className="space-y-2">
          {templates.map(({ label, icon: Icon }) => <button key={label} className={`w-full flex items-center justify-between p-3 rounded-2xl border transition-colors ${styles.template}`}>
            <span className="flex items-center gap-2"><Icon size={14} /><span className="text-xs font-bold">{label}</span></span>
            <ArrowRight size={14} />
          </button>)}
        </div>
        <button className={`text-xs font-bold mt-4 hover:underline ${styles.link}`}>Voir tous les modèles →</button>
      </div>

      <div className={`p-4 rounded-3xl border ${styles.card}`}>
        <div className="flex gap-3 mb-4">
          <div className={`p-2 rounded-xl h-fit ${styles.channelIcon}`}><Info size={18} /></div>
          <div><h3 className={`text-sm font-black ${styles.heading}`}>Infos du canal</h3></div>
        </div>
        <div className="space-y-2 mb-4 text-xs font-medium">
          <ChannelInfoRow label="Membres" value="1 246" styles={styles} />
          <ChannelInfoRow label="Messages aujourd’hui" value="86" styles={styles} />
          <ChannelInfoRow label="Dernier message" value="il y a 2 min" styles={styles} />
        </div>
        <CmmButton variant="pill" tone={styles.inviteTone} className={`w-full py-2 flex items-center justify-center gap-2 ${styles.inviteClass}`}>
          <UserPlus size={14} /> Inviter des membres
        </CmmButton>
      </div>

      <div className={`p-4 rounded-3xl border ${styles.card}`}>
        <div className="flex gap-3 mb-4">
          <div className={`p-2 rounded-xl h-fit ${styles.featureIcon}`}><Zap size={18} /></div>
          <div><h3 className={`text-sm font-black ${styles.heading}`}>Actions utiles</h3></div>
        </div>
        <div className="space-y-1">
          {usefulActions.map(({ label, icon: Icon }) => <button key={label} className={`w-full flex items-center gap-3 p-2 rounded-xl transition-colors text-xs font-bold ${styles.action}`}>
            <Icon size={16} className={styles.actionIcon} />{label}
          </button>)}
        </div>
      </div>
    </aside>
  );
});

function ChannelInfoRow({ label, value, styles }: {
  label: string;
  value: string;
  styles: (typeof theme)["light"] | (typeof theme)["dark"];
}) {
  return <div className="flex justify-between">
    <span className={styles.channelLabel}>{label}</span>
    <span className={styles.channelValue}>{value}</span>
  </div>;
}
