"use client";

import { useState } from "react";
import { useChatShellNavigation } from "./hooks/use-chat-shell-navigation";
import { ChatShellView } from "./chat-shell-view";
import { shouldOpenPublicThreadOnMobile } from "./chat-shell.behavior";
import type { ChatChannelType } from "@/lib/chat/channels";
import type { ChatUser } from "./chat-types";
import type { CommunityAnnouncementTemplateKey } from "@/lib/chat/announcements";
import type { ChatTopicId } from "@/lib/chat/topics";
import type { ChatShellNavigationState } from "./chat-navigation";
import { useChatShellContext } from "./hooks/use-chat-shell-context";
import { useChatShellController } from "./hooks/use-chat-shell-controller";

export function useChatShellNavigationEffects({
  navigationState,
  onNavigationChange,
  initialRecipient,
  initialContactRequestId,
  initialAnnouncementTemplate,
  initialEventId,
  controller,
  context,
  activeFeedbackId,
  setActiveFeedbackId,
}: {
  navigationState: ChatShellNavigationState | null;
  onNavigationChange?: (state: ChatShellNavigationState) => void;
  initialRecipient?: ChatUser | null;
  initialContactRequestId?: string | null;
  initialAnnouncementTemplate?: CommunityAnnouncementTemplateKey | null;
  initialEventId?: string | null;
  controller: ReturnType<typeof useChatShellController>;
  context: ReturnType<typeof useChatShellContext>;
  activeFeedbackId: string | null;
  setActiveFeedbackId: React.Dispatch<React.SetStateAction<string | null>>;
}) {
  useChatShellNavigation({
    navigationState,
    onNavigationChange,
    initialRecipient,
    initialContactRequestId: initialContactRequestId ?? null,
    initialAnnouncementTemplate: initialAnnouncementTemplate ?? null,
    initialEventId: initialEventId ?? null,
    announcementTemplate: controller.composer.announcementTemplate,
    handleAnnouncementTemplateChange: controller.composer.handleAnnouncementTemplateChange,
    handleComposerModeChange: controller.composer.handleComposerModeChange,
    activeChannelType: context.activeChannelType,
    activeTopicId: context.activeTopicId,
    selectedActionId: context.selectedActionId,
    selectedRecipient: context.selectedRecipient,
    selectedZone: context.selectedZone,
    territoryFocus: context.territoryFocus,
    targetMessageIdForScope: context.targetMessageIdForScope,
    activeFeedbackId,
    setActiveChannelType: context.setActiveChannelType,
    setSelectedActionId: context.setSelectedActionId,
    setActiveTopicId: context.setActiveTopicId,
    setSelectedRecipient: context.setSelectedRecipient,
    setSelectedZone: context.setSelectedZone,
    setActiveFeedbackId,
  });
}

export function ChatShellOutput(props: React.ComponentProps<typeof ChatShellView>) {
  return <ChatShellView {...props} />;
}

export function usePublicThreadVisibility(params: {
  messagerieMode: boolean;
  initialChannelType: ChatChannelType;
  initialTopicId?: ChatTopicId | null;
  initialActionId?: string | null;
  initialMessageId?: string | null;
}) {
  return useState(() => shouldOpenPublicThreadOnMobile(params));
}

export function useChatShellTone(tone: "light" | "dark"): boolean {
  return tone === "light";
}
