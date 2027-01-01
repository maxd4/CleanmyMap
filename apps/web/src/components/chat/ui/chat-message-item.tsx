"use client";

import { motion, useReducedMotion } from "framer-motion";
import {
  BarChart3,
  Calendar,
  MapPin,
  Megaphone,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { fr } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { ChatAvatar } from "@/components/chat/chat-avatar";
import { IdentityName } from "@/components/profile/identity-name";
import { ChatActionReferenceCard } from "./chat-action-reference-card";
import { ChatMessageContent } from "./chat-message-content";

import type { ChatMessage } from "../chat-types";
import { getDiscussionTopic } from "../discussion-guidance-selectors";
import { ChatAttachment, ChatPoll, getChatAttachmentLabel, getChatMessageMotion, getSafeChatAttachmentUrl, isVisualAttachment } from "./chat-message-parts";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";

export type ChatMessageItemProps = {
  message: ChatMessage;
  userId?: string;
  tone?: "light" | "dark";
  onPollVote?: (messageId: string, optionId: string | null) => void;
  onPollVoteRetry?: (messageId: string) => void;
  pollVotePending?: boolean;
  pollVoteError?: string | null;
  isHighlighted?: boolean;
};

type ChatMessageBodyProps = Pick<
  ChatMessageItemProps,
  "message" | "tone" | "pollVotePending" | "pollVoteError" | "onPollVote" | "onPollVoteRetry"
> & {
  tone: "light" | "dark";
  isLight: boolean;
  isPrivateChannel: boolean;
  safeAttachmentUrl: string | null;
  attachmentLabel: string;
  hasVisualAttachment: boolean;
  topic: ReturnType<typeof getDiscussionTopic>;
  isAnnouncement: boolean;
  isPoll: boolean;
  hasActionReference: boolean;
  hasStructuredMetadata: boolean;
};

function ChatMessageBody({
  message,
  tone,
  pollVotePending,
  pollVoteError,
  onPollVote,
  onPollVoteRetry,
  isLight,
  isPrivateChannel,
  safeAttachmentUrl,
  attachmentLabel,
  hasVisualAttachment,
  topic,
  isAnnouncement,
  isPoll,
  hasActionReference,
  hasStructuredMetadata,
}: ChatMessageBodyProps) {
  return (
    <div className="pl-[52px]">
      <ChatMessageContent content={message.content} tone={tone} />

      {message.action_id ? (
        <ChatActionReferenceCard actionId={message.action_id} tone={tone} />
      ) : null}

      {hasStructuredMetadata ? (
        <div className="mb-3 flex flex-wrap gap-2">
          {isAnnouncement ? (
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 cmm-text-caption font-semibold ${isLight ? "bg-rose-100 text-rose-700" : "bg-rose-500/20 text-rose-300"}`}
            >
              <Megaphone size={10} aria-hidden="true" /> Annonce / Relai
            </span>
          ) : null}
          {isPoll ? (
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 cmm-text-caption font-semibold ${isLight ? "bg-pink-100 text-pink-700" : "bg-pink-500/20 text-pink-300"}`}
            >
              <BarChart3 size={10} aria-hidden="true" /> Sondage
            </span>
          ) : null}
          {topic ? (
            <span
              className={`inline-flex items-center rounded-md px-2 py-1 cmm-text-caption font-bold ${isPrivateChannel ? (isLight ? "bg-indigo-50 text-indigo-600" : "bg-indigo-500/20 text-indigo-300") : (isLight ? "bg-pink-50 text-pink-700" : "bg-pink-500/20 text-pink-300")}`}
            >
              {topic.label}
            </span>
          ) : null}
          {hasActionReference ? (
            <span
              className={`inline-flex items-center rounded-md px-2 py-1 cmm-text-caption font-bold ${isLight ? "bg-pink-50 text-pink-700" : "bg-pink-500/20 text-pink-300"}`}
            >
              Action
            </span>
          ) : null}
        </div>
      ) : null}

      {isAnnouncement && message.related_event ? (
        <div
          className={`mb-3 rounded-xl border p-3 ${isLight ? "border-rose-100 bg-rose-50/60" : "border-rose-400/20 bg-rose-500/10"}`}
        >
          <p className="cmm-text-caption font-semibold text-rose-500">Cleanup associé</p>
          <p className={`mt-1 text-xs font-black ${isLight ? "text-slate-800" : "text-white"}`}>{message.related_event.title}</p>
          <div className="mt-2 flex flex-wrap gap-3 cmm-text-caption font-bold text-slate-500">
            <span className="inline-flex items-center gap-1">
              <Calendar size={12} /> {message.related_event.event_date}
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin size={12} /> {message.related_event.location_label}
            </span>
          </div>
        </div>
      ) : null}

      {isPoll ? (
        <ChatPoll
          message={message}
          isLight={isLight}
          pollVotePending={pollVotePending}
          pollVoteError={pollVoteError}
          onPollVote={onPollVote}
          onPollVoteRetry={onPollVoteRetry}
        />
      ) : null}
      {safeAttachmentUrl ? (
        <ChatAttachment
          url={safeAttachmentUrl}
          label={attachmentLabel}
          isVisual={hasVisualAttachment}
          isLight={isLight}
          isPrivateChannel={isPrivateChannel}
        />
      ) : null}
    </div>
  );
}

function getChatMessageSurfaceClass(params: {
  isLight: boolean;
  isPoll: boolean;
  hasActionReference: boolean;
  hasStructuredCard: boolean;
  isHighlighted: boolean;
}) {
  const cardClass = params.hasStructuredCard
    ? "rounded-[1.5rem] border p-4 shadow-sm"
    : "border-b pb-4";
  const toneClass = !params.hasStructuredCard
    ? params.isLight
      ? "border-slate-200/80"
      : "border-slate-700/80"
    : params.isLight
      ? params.isPoll
        ? "border-pink-200 bg-pink-50/30 shadow-sm"
        : params.hasActionReference
          ? "border-pink-200 bg-pink-50/40"
          : "border-rose-200 bg-rose-50/30"
      : params.isPoll
        ? "border-pink-400/20 bg-pink-500/5 shadow-sm"
        : params.hasActionReference
          ? "border-pink-400/20 bg-pink-500/5"
          : "border-rose-400/20 bg-rose-500/5";
  return cn(
    "w-full transition-all duration-300",
    cardClass,
    params.isHighlighted ? "ring-2 ring-pink-400 ring-offset-2 ring-offset-rose-50" : "",
    toneClass,
  );
}

function ChatMessageHeader({
  message,
  isLight,
  isPrivateChannel,
  isMe,
}: {
  message: ChatMessage;
  isLight: boolean;
  isPrivateChannel: boolean;
  isMe: boolean;
}) {
  const avatarTone = isPrivateChannel
    ? isLight
      ? "bg-indigo-50 text-indigo-700"
      : "bg-indigo-500/20 text-indigo-300"
    : isLight
      ? "bg-pink-50 text-pink-700"
      : "bg-pink-500/20 text-pink-300";
  const badgeTone = isPrivateChannel
    ? isLight
      ? "bg-indigo-50 text-indigo-600"
      : "bg-indigo-500/20 text-indigo-300"
    : avatarTone;
  return (
    <div className="flex items-center justify-between mb-3">
      <div className="flex items-center gap-3">
        <ChatAvatar
          src={message.sender.avatar_url}
          name={message.sender.display_name}
          size="md"
          tone={isLight ? "light" : "dark"}
          className={avatarTone}
        />
        <div>
          <div className="flex items-center gap-2">
            <span className={`text-sm font-bold ${isLight ? "text-slate-800" : "text-slate-200"}`}>
              <IdentityName label={message.sender.display_name} previousHandle={message.sender.previous_handle} suffixClassName="font-normal text-slate-500" />
            </span>
            {isMe ? (
              <span className={`rounded px-1.5 py-0.5 cmm-text-caption font-semibold ${badgeTone}`}>
                Moi
              </span>
            ) : null}
          </div>
          <span className={`cmm-text-caption ${isLight ? "text-slate-500" : "text-slate-400"}`}>
            {formatDistanceToNow(new Date(message.created_at), { locale: fr, addSuffix: true })}
          </span>
        </div>
      </div>
    </div>
  );
}

type ChatMessageSurfaceProps = ChatMessageBodyProps & {
  hasStructuredCard: boolean;
  isMe: boolean;
  isHighlighted: boolean;
  motionProps: ReturnType<typeof getChatMessageMotion>;
};

function ChatMessageSurface({
  message,
  tone,
  pollVotePending,
  pollVoteError,
  onPollVote,
  onPollVoteRetry,
  isLight,
  isPrivateChannel,
  safeAttachmentUrl,
  attachmentLabel,
  hasVisualAttachment,
  topic,
  isAnnouncement,
  isPoll,
  hasActionReference,
  hasStructuredMetadata,
  hasStructuredCard,
  isMe,
  isHighlighted,
  motionProps,
}: ChatMessageSurfaceProps) {
  return (
    <motion.div
      id={`chat-message-${message.id}`}
      tabIndex={isHighlighted ? -1 : undefined}
      data-chat-message-id={message.id}
      initial={motionProps.initial}
      animate={motionProps.animate}
      transition={motionProps.transition}
      className="flex w-full group mb-4"
    >
      <div
        className={getChatMessageSurfaceClass({
          isLight,
          isPoll,
          hasActionReference,
          hasStructuredCard,
          isHighlighted,
        })}
      >
        <ChatMessageHeader
          message={message}
          isLight={isLight}
          isPrivateChannel={isPrivateChannel}
          isMe={isMe}
        />

        <ChatMessageBody
          message={message}
          tone={tone}
          pollVotePending={pollVotePending}
          pollVoteError={pollVoteError}
          onPollVote={onPollVote}
          onPollVoteRetry={onPollVoteRetry}
          isLight={isLight}
          isPrivateChannel={isPrivateChannel}
          safeAttachmentUrl={safeAttachmentUrl}
          attachmentLabel={attachmentLabel}
          hasVisualAttachment={hasVisualAttachment}
          topic={topic}
          isAnnouncement={isAnnouncement}
          isPoll={isPoll}
          hasActionReference={hasActionReference}
          hasStructuredMetadata={hasStructuredMetadata}
        />
      </div>
    </motion.div>
  );
}

export function ChatMessageItem({
  message,
  userId,
  tone = "dark",
  onPollVote,
  onPollVoteRetry,
  pollVotePending = false,
  pollVoteError = null,
  isHighlighted = false,
}: ChatMessageItemProps) {
  const isLight = tone === "light";
  const { displayMode } = useSitePreferences();
  const reducedMotion = useReducedMotion();
  const isMe = message.sender_id === userId;
  const isPrivateChannel = message.channel_type === "dm";
  const motionProps = getChatMessageMotion(displayMode, reducedMotion);
  const safeAttachmentUrl = getSafeChatAttachmentUrl(message.attachment_url);
  const hasAttachment = Boolean(safeAttachmentUrl);
  const hasVisualAttachment = hasAttachment && isVisualAttachment(message);

  const attachmentLabel = getChatAttachmentLabel(message.attachment_type);

  const topic = getDiscussionTopic(message.channel_type, message.topic_id);
  const isAnnouncement = message.message_kind === "announcement";
  const isPoll = message.message_kind === "poll";
  const hasActionReference = Boolean(message.action_id);
  const hasStructuredCard = isAnnouncement || isPoll || hasActionReference;
  const hasStructuredMetadata = Boolean(
    topic || isAnnouncement || isPoll || hasActionReference,
  );

  return (
    <ChatMessageSurface
      message={message}
      tone={tone}
      pollVotePending={pollVotePending}
      pollVoteError={pollVoteError}
      onPollVote={onPollVote}
      onPollVoteRetry={onPollVoteRetry}
      isLight={isLight}
      isPrivateChannel={isPrivateChannel}
      safeAttachmentUrl={safeAttachmentUrl}
      attachmentLabel={attachmentLabel}
      hasVisualAttachment={hasVisualAttachment}
      topic={topic}
      isAnnouncement={isAnnouncement}
      isPoll={isPoll}
      hasActionReference={hasActionReference}
      hasStructuredMetadata={hasStructuredMetadata}
      hasStructuredCard={hasStructuredCard}
      isMe={isMe}
      isHighlighted={isHighlighted}
      motionProps={motionProps}
    />
  );
}
