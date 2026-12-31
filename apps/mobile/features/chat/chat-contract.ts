export const COMMUNITY_TOPICS = [
  { id: "appel_aux_benevoles", label: "Appels aux bénévoles" },
  { id: "coordination_secteur", label: "Coordination" },
  { id: "besoin_ressources", label: "Ressources" },
  { id: "relais_associatif", label: "Relais associatifs" },
  { id: "demande_diffusion", label: "Diffusion" },
  { id: "evenements_associatifs", label: "Événements associatifs" },
] as const;
export type ChatScope =
  | { channel: "community"; topic: (typeof COMMUNITY_TOPICS)[number]["id"] }
  | { channel: "dm"; peerId: string }
  | { channel: "action"; actionId: string };
export type ChatCursor = { createdAt: string; id: string };
type ChatPage = {
  messages: ChatMessage[];
  previousCursor: ChatCursor | null;
  hasMore: boolean;
};
export type ChatMessage = {
  id: string;
  createdAt: string;
  content: string;
  author: string;
  senderId: string | null;
  isDeletedSender: boolean;
  deletedSenderLabel: string | null;
  mine: boolean;
  extra: boolean;
};
export type ChatConversation = {
  peerId: string | null;
  deletedSenderThreadId: string | null;
  isDeletedPeer: boolean;
  name: string;
  content: string;
  createdAt: string;
  unread: number;
};
export function clearPrivateThreadAfterError() {
  return {
    messages: [] as ChatMessage[],
    cursor: null as ChatCursor | null,
    draft: "",
    authorized: false,
  };
}
export function observeChatOperation(
  operation: Promise<unknown>,
  onError: (reason: unknown) => void,
): void {
  operation.then(undefined, onError);
}
export const MESSAGE_LIMIT = 2000;
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function record(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Error("Réponse de messagerie invalide.");
  return v as Record<string, unknown>;
}
function required(v: unknown): string {
  if (typeof v !== "string" || !v.trim())
    throw new Error("Champ de messagerie invalide.");
  return v;
}
function date(v: unknown): string {
  const s = required(v);
  if (!Number.isFinite(Date.parse(s)))
    throw new Error("Date de message invalide.");
  return s;
}
function uuid(v: unknown): string {
  const id = required(v);
  if (!UUID.test(id)) throw new Error("Identifiant de message invalide.");
  return id;
}
function resolveMessageSender(
  row: Record<string, unknown>,
  owner: string,
  scope: ChatScope,
): { sender: string | null; isDeletedSender: boolean; deletedSenderLabel: string | null } {
  if (row.sender_id !== null) {
    return { sender: required(row.sender_id), isDeletedSender: false, deletedSenderLabel: null };
  }
  if (
    scope.channel !== "dm" ||
    row.recipient_id !== owner ||
    typeof row.sender_deleted_at !== "string" ||
    !Number.isFinite(Date.parse(row.sender_deleted_at)) ||
    typeof row.deleted_sender_thread_id !== "string" ||
    !UUID.test(row.deleted_sender_thread_id)
  ) {
    throw new Error("Message hors de la conversation.");
  }
  const label = row.deleted_sender_label;
  const deletedSenderLabel =
    typeof label === "string" && label.trim().length > 0 && label.trim().length <= 128
      ? label.trim()
      : "Utilisateur supprimé";
  return { sender: null, isDeletedSender: true, deletedSenderLabel };
}
export function scopeQuery(scope: ChatScope): Record<string, string> {
  if (scope.channel === "community")
    return { channelType: "community", topicId: scope.topic };
  if (scope.channel === "dm")
    return { channelType: "dm", recipientId: required(scope.peerId) };
  return { channelType: "action", actionId: uuid(scope.actionId) };
}
export function encodeChatText(scope: ChatScope, value: string) {
  const content = value.trim();
  if (!content || content.length > MESSAGE_LIMIT)
    throw new Error("Message vide ou trop long.");
  return { ...scopeQuery(scope), content, messageKind: "message" };
}
export function decodeChatMessage(
  value: unknown,
  owner: string,
  scope: ChatScope,
): ChatMessage {
  const row = record(value);
  const { sender, isDeletedSender, deletedSenderLabel } = resolveMessageSender(row, owner, scope);
  if (
    row.channel_type !== scope.channel ||
    (scope.channel === "community" && row.topic_id !== scope.topic) ||
    (scope.channel === "dm" &&
      !isDeletedSender &&
      !((sender === owner && row.recipient_id === scope.peerId) ||
        (sender === scope.peerId && row.recipient_id === owner)))
  ) {
    throw new Error("Message hors de la conversation.");
  }
  const profile =
    row.sender && typeof row.sender === "object" ? record(row.sender) : {};
  if (typeof row.content !== "string")
    throw new Error("Contenu de message invalide.");
  return {
    id: uuid(row.id),
    createdAt: date(row.created_at),
    content: row.content,
    author: deletedSenderLabel ?? (
      typeof profile.display_name === "string" && profile.display_name.trim()
        ? profile.display_name
        : "Membre"
    ),
    senderId: sender,
    isDeletedSender,
    deletedSenderLabel,
    mine: sender !== null && sender === owner,
    extra: Boolean(
      row.attachment_url ||
      row.attachment_path ||
      row.action_id ||
      row.message_kind !== "message",
    ),
  };
}
export function decodeChatPage(
  value: unknown,
  owner: string,
  scope: ChatScope,
): ChatPage {
  const body = record(value);
  if (
    !Array.isArray(body.messages) ||
    body.messages.length > 50 ||
    typeof body.hasMore !== "boolean"
  )
    throw new Error("Page de messages invalide.");
  const messages = body.messages.map((row) =>
    decodeChatMessage(row, owner, scope),
  );
  if (new Set(messages.map((row) => row.id)).size !== messages.length)
    throw new Error("Messages dupliqués.");
  const raw = body.previousCursor === null ? null : record(body.previousCursor);
  const previousCursor = raw
    ? { createdAt: date(raw.createdAt), id: uuid(raw.id) }
    : null;
  if (body.hasMore && (!previousCursor || !messages.length))
    throw new Error("Pagination de messages invalide.");
  if (
    previousCursor &&
    (previousCursor.id !== messages[0]?.id ||
      previousCursor.createdAt !== messages[0]?.createdAt)
  )
    throw new Error("Curseur incohérent.");
  return { messages, previousCursor, hasMore: body.hasMore };
}
export function decodeChatInbox(value: unknown): ChatConversation[] {
  const body = record(value);
  if (!Array.isArray(body.conversations))
    throw new Error("Boîte de réception invalide.");
  const rows = body.conversations.map((raw) => {
    const row = record(raw),
      peer = row.peer === null ? null : record(row.peer),
      last = record(row.lastMessage);
    const deletedSenderThreadId = row.deletedSenderThreadId === null
      ? null
      : uuid(row.deletedSenderThreadId);
    const deletedSenderLabel = typeof row.deletedSenderLabel === "string"
      ? row.deletedSenderLabel.trim()
      : null;
    if (
      !Number.isSafeInteger(row.unreadCount) ||
      Number(row.unreadCount) < 0 ||
      typeof last.content !== "string" ||
      (peer === null && (!deletedSenderThreadId || !deletedSenderLabel)) ||
      (peer !== null && deletedSenderThreadId !== null)
    )
      throw new Error("Conversation invalide.");
    return {
      peerId: peer === null ? null : required(peer.id),
      deletedSenderThreadId,
      isDeletedPeer: peer === null,
      name: peer === null ? deletedSenderLabel ?? "Utilisateur supprimé" : required(peer.display_name),
      content: last.content,
      createdAt: date(last.createdAt),
      unread: Number(row.unreadCount),
    };
  });
  if (
    new Set(rows.map((row) => row.peerId ?? `deleted:${row.deletedSenderThreadId}`)).size !==
    rows.length
  )
    throw new Error("Conversations dupliquées.");
  return rows;
}
export function mergeChatMessages(
  existing: ChatMessage[],
  incoming: ChatMessage[],
) {
  const rows = new Map(existing.map((row) => [row.id, row]));
  incoming.forEach((row) => rows.set(row.id, row));
  return [...rows.values()].sort(
    (a, b) =>
      Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      a.id.localeCompare(b.id),
  );
}
