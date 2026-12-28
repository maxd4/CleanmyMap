import { ArrowLeft, Info, MessageSquare, Search, Share2, Sparkles, User } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ChatChannelType } from "@/lib/chat/channels";
import type { ChatSearchResult } from "@/lib/chat/chat-search";
import type { ChatUser } from "./chat-types";
import { ChatSearchPanel } from "./chat-search-panel";

type HeaderTone = "light" | "dark";

export type ChatHeaderProps = {
  activeChannelType: ChatChannelType;
  activeChannelLabel: string;
  activeChannelDescription: string;
  activeChannelIcon: LucideIcon;
  metaItems: Array<{ label: string; value: string }>;
  viewMode: "messages" | "graph";
  isBugReportChannel: boolean;
  selectedRecipient: ChatUser | null;
  isEditingHandle: boolean;
  newHandle: string;
  onViewModeChange: (viewMode: "messages" | "graph") => void;
  onToggleHandleEditor: () => void;
  onHandleChange: (value: string) => void;
  onConfirmHandle: () => Promise<void>;
  tone?: HeaderTone;
  showControls?: boolean;
  isLive?: boolean;
  onBackToDmInbox?: () => void;
  onBackToContextList?: () => void;
  showSearch?: boolean;
  isSearchOpen?: boolean;
  searchQuery?: string;
  searchResults?: ChatSearchResult[];
  searchIsLoading?: boolean;
  searchError?: Error | null;
  searchHasMore?: boolean;
  searchIsLoadingMore?: boolean;
  searchLoadMoreError?: string | null;
  onToggleSearch?: () => void;
  onSearchQueryChange?: (value: string) => void;
  onCloseSearch?: () => void;
  onSelectSearchResult?: (result: ChatSearchResult) => void;
  onLoadMoreSearch?: () => void;
};

type ChatHeaderChannelIdentityProps = Pick<ChatHeaderProps,
  "activeChannelType" | "activeChannelLabel" | "activeChannelDescription" | "activeChannelIcon"
  | "selectedRecipient" | "isLive" | "tone" | "onBackToDmInbox" | "onBackToContextList"
>;

export function ChatHeaderChannelIdentity({
  activeChannelType,
  activeChannelLabel,
  activeChannelDescription,
  activeChannelIcon: ActiveChannelIcon,
  selectedRecipient,
  isLive,
  tone,
  onBackToDmInbox,
  onBackToContextList,
}: ChatHeaderChannelIdentityProps) {
  const isLight = tone === "light";
  const isPrivateChannel = activeChannelType === "dm";

  return (
    <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
      {onBackToDmInbox || onBackToContextList ? (
        <button
          type="button"
          onClick={onBackToContextList ?? onBackToDmInbox}
          aria-label={onBackToContextList ? "Retour aux contextes" : "Retour aux conversations"}
          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl md:hidden
            ${isLight ? "bg-white text-slate-500 shadow-sm hover:text-rose-600" : "bg-white/10 text-slate-300 hover:bg-white/15 hover:text-white"}`}
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
      ) : null}
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl shadow-inner sm:h-12 sm:w-12 ${isPrivateChannel ? "bg-indigo-50 text-indigo-600" : "bg-pink-50 text-pink-600"}`}>
        <ActiveChannelIcon size={22} />
      </div>
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={`break-words text-base font-bold sm:text-lg ${isLight ? "text-slate-900" : "cmm-text-primary"}`}>
            {activeChannelLabel}
          </h2>
          {isLive ? (
            <div className={`rounded-full px-2 py-0.5 cmm-text-caption font-semibold ${isLight ? "bg-pink-50 text-pink-700" : "bg-pink-950/40 text-pink-300"}`}>
              Direct
            </div>
          ) : null}
        </div>
        <p className={`flex items-center gap-1 cmm-text-caption font-medium ${isPrivateChannel ? "text-indigo-600" : "text-pink-700"}`}>
          <Sparkles size={10} className={isPrivateChannel ? "text-indigo-500" : "text-pink-500"} aria-hidden="true" />
          {activeChannelDescription}
        </p>
        {isPrivateChannel && selectedRecipient ? (
          <p className="cmm-text-caption font-semibold text-indigo-500 dark:text-slate-400">
            Conversation avec {selectedRecipient.display_name} @{selectedRecipient.handle}
          </p>
        ) : null}
      </div>
    </div>
  );
}

type ChatHeaderControlsProps = Pick<ChatHeaderProps,
  "tone" | "showControls" | "isBugReportChannel" | "viewMode" | "isEditingHandle" | "showSearch" | "isSearchOpen" | "onViewModeChange" | "onToggleHandleEditor" | "onToggleSearch"
> & {
  showMeta: boolean;
  onToggleMeta: () => void;
};

export function ChatHeaderControls({
  tone,
  showControls,
  isBugReportChannel,
  viewMode,
  isEditingHandle,
  showMeta,
  showSearch,
  isSearchOpen,
  onViewModeChange,
  onToggleHandleEditor,
  onToggleMeta,
  onToggleSearch,
}: ChatHeaderControlsProps) {
  const isLight = tone === "light";

  return (
    <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
      {showControls ? (
        <>
          <div className={`flex gap-1 rounded-xl p-1 ${isLight ? "border border-rose-100/70 bg-white/80" : "bg-pink-100/70 dark:bg-slate-800/80"}`}>
            {(["messages", "graph"] as const).map((mode) => {
              const isSelected = viewMode === mode;
              const label = mode === "messages" ? "Afficher les messages" : "Afficher le graphe";
              const Icon = mode === "messages" ? MessageSquare : Share2;
              const selectedClass = isLight
                ? "bg-rose-50 shadow-sm text-rose-600"
                : "bg-white dark:bg-slate-700 shadow-sm text-pink-600";
              const idleClass = isLight
                ? "text-slate-400 hover:text-rose-500"
                : "text-slate-400 hover:text-pink-500";

              return (
                <button
                  key={mode}
                  disabled={isBugReportChannel}
                  onClick={() => onViewModeChange(mode)}
                  aria-label={label}
                  aria-pressed={isSelected}
                  type="button"
                  className={`rounded-lg p-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400
                    ${isBugReportChannel ? "cursor-not-allowed opacity-40" : isSelected ? selectedClass : idleClass}`}
                >
                  <Icon size={18} aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onToggleHandleEditor}
            aria-label={isEditingHandle ? "Fermer la modification du pseudo" : "Modifier le pseudo"}
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400
              ${isLight ? "bg-white/80 text-slate-500 shadow-sm hover:text-rose-500" : "cmm-surface-muted cmm-text-muted hover:text-pink-500 hover:shadow-lg"}`}
          >
            <User size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onToggleMeta}
            aria-label={showMeta ? "Masquer les métadonnées" : "Afficher les métadonnées"}
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400
              ${isLight ? "bg-white/80 text-slate-500 shadow-sm hover:text-indigo-500" : "cmm-surface-muted cmm-text-muted hover:text-indigo-500 hover:shadow-lg"}`}
          >
            <Info size={18} aria-hidden="true" />
          </button>
        </>
      ) : null}

      {showSearch && onToggleSearch ? (
        <button
          type="button"
          onClick={onToggleSearch}
          aria-label={isSearchOpen ? "Fermer la recherche" : "Rechercher dans les messages"}
          aria-expanded={isSearchOpen}
          className={`inline-flex h-10 w-10 items-center justify-center rounded-xl transition-all focus-visible:outline-none focus-visible:ring-2
            ${isLight ? "bg-white/80 text-slate-500 shadow-sm hover:text-rose-600 focus-visible:ring-rose-400" : "cmm-surface-muted cmm-text-muted hover:text-pink-500 focus-visible:ring-pink-400"}`}
        >
          <Search size={18} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

export function ChatHeaderMeta({ metaItems, tone }: Pick<ChatHeaderProps, "metaItems" | "tone">) {
  const isLight = tone === "light";
  if (metaItems.length === 0) return null;

  return (
    <div className={`flex flex-wrap gap-2 border-b px-5 py-3 ${isLight ? "border-rose-100/60 bg-white/50" : "border-pink-100/70 bg-slate-950/30 dark:border-slate-800"}`}>
      {metaItems.map((item) => (
        <span
          key={item.label}
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1 cmm-text-caption font-semibold ${isLight ? "bg-slate-100 text-slate-600" : "bg-slate-800 text-slate-300"}`}
        >
          <span className="opacity-70">{item.label}</span>
          <span className={isLight ? "text-slate-900" : "text-white"}>{item.value}</span>
        </span>
      ))}
    </div>
  );
}

type ChatHeaderSearchProps = Required<Pick<ChatHeaderProps,
  "showSearch" | "isSearchOpen" | "searchQuery" | "searchResults" | "searchIsLoading" | "searchError"
  | "searchHasMore" | "searchIsLoadingMore" | "searchLoadMoreError" | "tone"
>> & Pick<ChatHeaderProps, "onSearchQueryChange" | "onCloseSearch" | "onSelectSearchResult" | "onLoadMoreSearch">;

export function ChatHeaderSearch({
  showSearch,
  isSearchOpen,
  searchQuery,
  searchResults,
  searchIsLoading,
  searchError,
  searchHasMore,
  searchIsLoadingMore,
  searchLoadMoreError,
  tone,
  onSearchQueryChange,
  onCloseSearch,
  onSelectSearchResult,
  onLoadMoreSearch,
}: ChatHeaderSearchProps) {
  if (!showSearch || !isSearchOpen || !onSearchQueryChange || !onCloseSearch || !onSelectSearchResult || !onLoadMoreSearch) {
    return null;
  }

  return (
    <ChatSearchPanel
      query={searchQuery}
      results={searchResults}
      isLoading={searchIsLoading}
      error={searchError}
      hasMore={searchHasMore}
      isLoadingMore={searchIsLoadingMore}
      loadMoreError={searchLoadMoreError}
      onQueryChange={onSearchQueryChange}
      onClose={onCloseSearch}
      onSelectResult={onSelectSearchResult}
      onLoadMore={onLoadMoreSearch}
      tone={tone}
    />
  );
}

export function ChatHeaderHandleEditor({
  isEditingHandle,
  newHandle,
  tone,
  onHandleChange,
  onConfirmHandle,
}: Pick<ChatHeaderProps, "isEditingHandle" | "newHandle" | "tone" | "onHandleChange" | "onConfirmHandle">) {
  if (!isEditingHandle) return null;
  const isLight = tone === "light";

  return (
    <div className={`relative z-20 flex items-center gap-4 border-b p-5 animate-in slide-in-from-top-4 ${isLight ? "border-rose-100 bg-rose-50/80" : "border-pink-900/50 bg-pink-50 dark:bg-pink-950/20"}`}>
      <div className="flex-1">
        <p className={`mb-2 cmm-text-caption font-semibold ${isLight ? "text-rose-700" : "text-pink-700 dark:text-pink-400"}`}>
          Identité numérique
        </p>
        <input
          aria-label="Votre pseudo unique"
          value={newHandle}
          onChange={(event) => onHandleChange(event.target.value)}
          placeholder="votre_pseudo_unique"
          className={`w-full rounded-xl px-4 py-2 cmm-text-small font-bold outline-none focus:ring-4
            ${isLight ? "border border-rose-200 bg-white text-slate-900 focus:ring-rose-500/10" : "border border-pink-800 bg-white dark:bg-slate-900 focus:ring-pink-500/10"}`}
        />
      </div>
      <button
        type="button"
        onClick={onConfirmHandle}
        className={`mt-6 rounded-xl px-6 py-2 cmm-text-caption font-semibold text-white shadow-lg transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400
          ${isLight ? "bg-rose-500 shadow-rose-500/20" : "bg-pink-600 shadow-pink-500/20"}`}
      >
        Confirmer
      </button>
    </div>
  );
}
