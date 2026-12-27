"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { useChatShellContext } from "./hooks/use-chat-shell-context";
import { useChatShellController } from "./hooks/use-chat-shell-controller";
import type { ChatShellProps } from "./chat-shell.types";
import {
  ChatShellOutput,
  useChatShellNavigationEffects,
  useChatShellTone,
  usePublicThreadVisibility,
} from "./chat-shell-runtime-helpers";

function ChatShellRuntime({
  initialChannelType = "community",
  initialArrondissement,
  initialZoneName,
  initialRecipient,
  initialFeedbackId = null,
  initialMessageId = null,
  initialActionId = null,
  initialTopicId,
  initialComposerMode = "message",
  initialAnnouncementTemplate = null,
  initialEventId = null,
  initialContactRequestId = null,
  initialBuddyRequestId = null,
  initialRelatedEvent = null,
  announcementEventRequested = false,
  announcementEventLoading = false,
  announcementEventError = null,
  initialMessage,
  tone = "dark",
  fullHeight = false,
  messagerieMode = false,
  navigationState = null,
  onNavigationChange,
}: ChatShellProps) {
  const { locale } = useSitePreferences();
  const pathname = usePathname();
  const [activeFeedbackId, setActiveFeedbackId] = useState(initialFeedbackId);
  const [isPublicThreadOpen, setIsPublicThreadOpen] = usePublicThreadVisibility({ messagerieMode, initialChannelType, initialTopicId, initialActionId, initialMessageId });

  const chatContext = useChatShellContext({
    initialChannelType,
    initialArrondissement,
    initialZoneName,
    initialRecipient,
    initialTopicId,
    initialMessage,
    initialActionId,
    initialMessageId,
    initialBuddyRequestId,
    messagerieMode,
    activeFeedbackId,
    setActiveFeedbackId,
  });
  const controller = useChatShellController({
    context: chatContext,
    initialComposerMode,
    initialAnnouncementTemplate,
    initialRelatedEvent,
    announcementEventRequested,
    announcementEventLoading,
    announcementEventError,
  });
  useChatShellNavigationEffects({
    navigationState,
    onNavigationChange,
    initialRecipient,
    initialContactRequestId,
    initialAnnouncementTemplate,
    initialEventId,
    controller,
    context: chatContext,
    activeFeedbackId,
    setActiveFeedbackId,
  });

  return <ChatShellOutput
    context={chatContext}
    composer={controller.composer}
    submit={controller.submit}
    pollVoting={controller.pollVoting}
    pathname={pathname}
    locale={locale}
    isLight={useChatShellTone(tone)}
    fullHeight={fullHeight}
    messagerieMode={messagerieMode}
    initialRecipient={initialRecipient}
    announcementEventRequested={announcementEventRequested}
    announcementEventLoading={announcementEventLoading}
    announcementEventError={announcementEventError}
    isPublicThreadOpen={isPublicThreadOpen}
    setIsPublicThreadOpen={setIsPublicThreadOpen}
  />;
}

export function ChatShell(props: ChatShellProps) {
  return <ChatShellRuntime {...props} />;
}
export type { ChatShellProps } from "./chat-shell.types";
