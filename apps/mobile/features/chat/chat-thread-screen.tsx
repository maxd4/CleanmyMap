import React from "react";
import { ActivityIndicator, Text, TextInput, View } from "react-native";
import {
  DiscoveryButton,
  discoveryStyles as styles,
} from "../discovery/discovery-ui";
import {
  MESSAGE_LIMIT,
  observeChatOperation,
  type ChatScope,
} from "./chat-contract";
import { useMobileChatThread } from "./use-mobile-chat-thread";

export function ChatThreadScreen({
  owner,
  scope,
  title,
  onClose,
}: {
  owner: string;
  scope: ChatScope;
  title: string;
  onClose: () => void;
}) {
  const thread = useMobileChatThread(owner, scope);
  return (
    <View style={styles.root}>
      <DiscoveryButton label="Retour aux discussions" onPress={onClose} />
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      {thread.error ? (
        <Text accessibilityRole="alert" style={styles.warning}>
          {thread.error}
        </Text>
      ) : null}
      {thread.busy ? (
        <ActivityIndicator
          color="#34d399"
          accessibilityLabel="Synchronisation de la discussion"
        />
      ) : null}
      {!thread.busy ? (
        <DiscoveryButton
          label="Actualiser la discussion"
          onPress={() =>
            observeChatOperation(thread.refresh(), thread.reportUnexpectedError)
          }
        />
      ) : null}
      {!thread.busy && thread.cursor ? (
        <DiscoveryButton
          label="Messages précédents"
          onPress={() =>
            observeChatOperation(
              thread.refresh(thread.cursor),
              thread.reportUnexpectedError,
            )
          }
        />
      ) : null}
      {!thread.busy && !thread.error && !thread.messages.length ? (
        <Text style={styles.helper}>Aucun message reçu.</Text>
      ) : null}
      {thread.messages.map((message) => (
        <View
          key={message.id}
          style={[
            styles.card,
            {
              marginLeft: message.mine ? 24 : 0,
              marginRight: message.mine ? 0 : 24,
            },
          ]}
        >
          <Text style={styles.eyebrow}>
            {message.mine ? "Vous" : message.author}
          </Text>
          <Text style={styles.text}>{message.content}</Text>
          {message.extra ? (
            <Text style={styles.helper}>
              Contenu complémentaire disponible sur le Web.
            </Text>
          ) : null}
          <Text style={styles.helper}>
            {new Date(message.createdAt).toLocaleString("fr-FR")}
          </Text>
        </View>
      ))}
      {scope.channel === "dm" &&
      !thread.busy &&
      !thread.error &&
      thread.messages.length > 0 ? (
        <DiscoveryButton
          label="Marquer la conversation comme lue"
          onPress={() =>
            observeChatOperation(
              thread.markRead(),
              thread.reportUnexpectedError,
            )
          }
        />
      ) : null}
      <TextInput
        accessibilityLabel="Votre message"
        multiline
        maxLength={MESSAGE_LIMIT}
        editable={!thread.busy && thread.authorized}
        value={thread.draft}
        onChangeText={thread.changeDraft}
        style={[styles.input, { minHeight: 88, textAlignVertical: "top" }]}
        placeholder="Écrire un message"
        placeholderTextColor="#94a3b8"
      />
      <Text style={styles.helper}>
        {thread.draft.length}/{MESSAGE_LIMIT}
      </Text>
      {!thread.busy &&
      thread.authorized &&
      !thread.uncertain &&
      thread.draft.trim() ? (
        <DiscoveryButton
          label="Envoyer"
          primary
          onPress={() =>
            observeChatOperation(thread.send(), thread.reportUnexpectedError)
          }
        />
      ) : null}
    </View>
  );
}
