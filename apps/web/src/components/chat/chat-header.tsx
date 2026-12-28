"use client";

import { memo, useState } from "react";
import type { ChatHeaderProps } from "./chat-header-sections";
import {
  ChatHeaderChannelIdentity,
  ChatHeaderControls,
  ChatHeaderHandleEditor,
  ChatHeaderMeta,
  ChatHeaderSearch,
} from "./chat-header-sections";

export const ChatHeader = memo(function ChatHeader(props: ChatHeaderProps) {
  const headerProps = {
    ...props,
    tone: props.tone ?? "dark",
    showControls: props.showControls ?? true,
    isLive: props.isLive ?? false,
    showSearch: props.showSearch ?? false,
    isSearchOpen: props.isSearchOpen ?? false,
    searchQuery: props.searchQuery ?? "",
    searchResults: props.searchResults ?? [],
    searchIsLoading: props.searchIsLoading ?? false,
    searchError: props.searchError ?? null,
    searchHasMore: props.searchHasMore ?? false,
    searchIsLoadingMore: props.searchIsLoadingMore ?? false,
    searchLoadMoreError: props.searchLoadMoreError ?? null,
  };
  const { tone } = headerProps;
  const [showMeta, setShowMeta] = useState(false);

  return (
    <>
      <div className={`relative z-30 flex items-center justify-between gap-3 border-b px-3 py-3 backdrop-blur-xl sm:px-5 sm:py-4
        ${tone === "light" ? "border-rose-100/60 bg-white/70" : "border-pink-100/70 bg-[rgba(255,248,251,0.9)] dark:border-slate-800 dark:bg-slate-900/50"}`}>
        <ChatHeaderChannelIdentity {...headerProps} />
        <ChatHeaderControls
          {...headerProps}
          showMeta={showMeta}
          onToggleMeta={() => setShowMeta((current) => !current)}
        />
      </div>

      <ChatHeaderSearch
        {...headerProps}
      />

      {showMeta ? <ChatHeaderMeta {...headerProps} /> : null}
      <ChatHeaderHandleEditor {...headerProps} />
    </>
  );
});
