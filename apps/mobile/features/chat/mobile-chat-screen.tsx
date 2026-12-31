import React, { useEffect, useState } from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import {
  getClerkUserId,
  subscribeToClerkIdentityChanges,
} from "../../shared/lib/supabase";
import {
  DiscoveryButton,
  discoveryStyles as styles,
} from "../discovery/discovery-ui";
import {
  COMMUNITY_TOPICS,
  observeChatOperation,
  type ChatConversation,
  type ChatScope,
} from "./chat-contract";
import { loadMobileChatInbox } from "./mobile-chat-service";
import { ChatThreadScreen } from "./chat-thread-screen";

export function MobileChatScreen({
  actionId,
  onClose,
}: {
  actionId?: string;
  onClose?: () => void;
}) {
  const [owner, setOwner] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    let revision = 0;
    const unsubscribe = subscribeToClerkIdentityChanges((id) => {
      revision += 1;
      if (active) {
        setOwner(id);
        setLoaded(true);
      }
    });
    const initialRevision = revision;
    const ownerRequest = getClerkUserId().then((id) => {
      if (active && revision === initialRevision) {
        setOwner(id);
        setLoaded(true);
      }
    });
    observeChatOperation(ownerRequest, () => {
      if (active && revision === initialRevision) {
        setLoaded(true);
        setOwner(null);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  if (!loaded) return <ActivityIndicator color="#34d399" />;
  if (!owner)
    return (
      <Text accessibilityRole="alert" style={styles.warning}>
        Session indisponible. Reconnectez-vous.
      </Text>
    );
  return (
    <ChatDirectory
      key={owner}
      owner={owner}
      actionId={actionId}
      onClose={onClose}
    />
  );
}
function MobileConversationCard({
  item,
  onSelect,
}: {
  item: ChatConversation;
  onSelect: (peerId: string, title: string) => void;
}) {
  const peerId = item.peerId;
  const content = (
    <>
      <Text style={styles.title}>{item.name}</Text>
      <Text style={styles.helper} numberOfLines={2}>
        {item.content}
      </Text>
    </>
  );
  if (peerId === null) {
    return (
      <View
        key={item.deletedSenderThreadId}
        accessibilityLabel="Conversation avec un utilisateur supprimé"
        style={styles.card}
      >
        {content}
      </View>
    );
  }
  return (
    <TouchableOpacity
      key={item.peerId}
      accessibilityRole="button"
      style={styles.card}
      onPress={() => onSelect(peerId, item.name)}
    >
      {content}
      <Text style={styles.helper}>{item.unread} non lu(s)</Text>
    </TouchableOpacity>
  );
}
function ChatDirectory({
  owner,
  actionId,
  onClose,
}: {
  owner: string;
  actionId?: string;
  onClose?: () => void;
}) {
  const [selected, setSelected] = useState<{
    scope: ChatScope;
    title: string;
  } | null>(null);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [busy, setBusy] = useState(!actionId);
  const [refresh, setRefresh] = useState(0);
  const [limit, setLimit] = useState(20);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    if (selected || actionId) return;
    let active = true;
    const request = Promise.resolve()
      .then(() => {
        if (active) {
          setBusy(true);
          setLoadError(null);
        }
        return loadMobileChatInbox(owner);
      })
      .then(
        (rows) => {
          if (active) setConversations(rows);
        },
        (reason) => {
          if (active) {
            setConversations([]);
            setLoadError(
              reason instanceof Error
                ? reason.message
                : "Messages privés indisponibles.",
            );
          }
        },
      )
      .finally(() => {
        if (active) setBusy(false);
      });
    observeChatOperation(request, (reason) => {
      if (active)
        setLoadError(
          reason instanceof Error
            ? reason.message
            : "Messages privés indisponibles.",
        );
    });
    return () => {
      active = false;
    };
  }, [owner, selected, refresh, actionId]);
  if (selected)
    return (
      <ChatThreadScreen
        key={JSON.stringify(selected.scope)}
        owner={owner}
        scope={selected.scope}
        title={selected.title}
        onClose={() => {
          setSelected(null);
          onClose?.();
        }}
      />
    );
  if (actionId)
    return (
      <DiscoveryButton
        label="Ouvrir la discussion de cette action"
        onPress={() =>
          setSelected({
            scope: { channel: "action", actionId },
            title: "Discussion de l’action",
          })
        }
      />
    );
  return (
    <View style={styles.root}>
      <Text style={styles.title}>Communauté</Text>
      {COMMUNITY_TOPICS.map((topic) => (
        <DiscoveryButton
          key={topic.id}
          label={topic.label}
          onPress={() =>
            setSelected({
              scope: { channel: "community", topic: topic.id },
              title: topic.label,
            })
          }
        />
      ))}
      <Text style={styles.title}>Messages privés</Text>
      {busy ? <ActivityIndicator color="#34d399" /> : null}
      {loadError ? (
        <Text accessibilityRole="alert" style={styles.warning}>
          {loadError}
        </Text>
      ) : null}
      {!busy && !loadError && conversations.length === 0 ? (
        <Text style={styles.helper}>Aucune conversation privée existante.</Text>
      ) : null}
      {conversations.slice(0, limit).map((item) => (
        <MobileConversationCard
          key={item.peerId ?? item.deletedSenderThreadId}
          item={item}
          onSelect={(peerId, title) =>
            setSelected({ scope: { channel: "dm", peerId }, title })
          }
        />
      ))}
      {conversations.length > limit ? (
        <DiscoveryButton
          label="Plus de conversations"
          onPress={() => setLimit((value) => value + 20)}
        />
      ) : null}
      {!busy ? (
        <DiscoveryButton
          label="Actualiser les messages privés"
          onPress={() => setRefresh((value) => value + 1)}
        />
      ) : null}
    </View>
  );
}
