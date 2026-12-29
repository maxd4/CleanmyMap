import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import {
  clearPrivateThreadAfterError,
  mergeChatMessages,
  observeChatOperation,
  type ChatCursor,
  type ChatMessage,
  type ChatScope,
} from "./chat-contract";
import {
  loadMobileChatPage,
  markMobileChatRead,
  sendMobileChatText,
} from "./mobile-chat-service";

function invalidateGeneration(generation: { current: number }) {
  generation.current += 1;
}

type ThreadControls = {
  generation: { current: number };
  locked: { current: boolean };
  draftRef: { current: string };
  setMessages: Dispatch<SetStateAction<ChatMessage[]>>;
  setCursor: Dispatch<SetStateAction<ChatCursor | null>>;
  setDraft: Dispatch<SetStateAction<string>>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setUncertain: Dispatch<SetStateAction<boolean>>;
  setAuthorized: Dispatch<SetStateAction<boolean>>;
};

async function sendThreadText(
  owner: string,
  scope: ChatScope,
  authorized: boolean,
  uncertain: boolean,
  state: ThreadControls,
) {
  if (
    state.locked.current ||
    !authorized ||
    uncertain ||
    !state.draftRef.current.trim()
  )
    return;
  const op = ++state.generation.current;
  state.locked.current = true;
  state.setBusy(true);
  state.setError(null);
  try {
    const message = await sendMobileChatText(
      owner,
      scope,
      state.draftRef.current,
    );
    if (op !== state.generation.current) return;
    state.setMessages((rows) => mergeChatMessages(rows, [message]));
    state.draftRef.current = "";
    state.setDraft("");
  } catch (reason) {
    if (op === state.generation.current) {
      state.setUncertain(true);
      const cleared = clearPrivateThreadAfterError();
      state.setAuthorized(cleared.authorized);
      state.setMessages(cleared.messages);
      state.setCursor(cleared.cursor);
      state.draftRef.current = cleared.draft;
      state.setDraft(cleared.draft);
      state.setError(
        (reason instanceof Error ? reason.message : "Envoi non confirmé.") +
          " Actualisez avant de décider de renvoyer.",
      );
    }
  } finally {
    if (op === state.generation.current) {
      state.locked.current = false;
      state.setBusy(false);
    }
  }
}

async function markThreadRead(
  owner: string,
  scope: ChatScope,
  authorized: boolean,
  state: ThreadControls,
) {
  if (scope.channel !== "dm" || state.locked.current || !authorized) return;
  const op = ++state.generation.current;
  state.locked.current = true;
  state.setBusy(true);
  state.setError(null);
  try {
    await markMobileChatRead(owner, scope.peerId);
  } catch (reason) {
    if (op === state.generation.current) {
      const cleared = clearPrivateThreadAfterError();
      state.setAuthorized(cleared.authorized);
      state.setMessages(cleared.messages);
      state.setCursor(cleared.cursor);
      state.draftRef.current = cleared.draft;
      state.setDraft(cleared.draft);
      state.setError(
        reason instanceof Error ? reason.message : "Lecture non confirmée.",
      );
    }
  } finally {
    if (op === state.generation.current) {
      state.locked.current = false;
      state.setBusy(false);
    }
  }
}

export function useMobileChatThread(owner: string, scope: ChatScope) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [cursor, setCursor] = useState<ChatCursor | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [authorized, setAuthorized] = useState(false);
  const generation = useRef(0);
  const locked = useRef(false);
  const draftRef = useRef("");
  const controls = {
    generation,
    locked,
    draftRef,
    setMessages,
    setCursor,
    setDraft,
    setBusy,
    setError,
    setUncertain,
    setAuthorized,
  };
  const refresh = useCallback(
    async (before: ChatCursor | null = null) => {
      if (locked.current) return;
      const op = ++generation.current;
      locked.current = true;
      setBusy(true);
      setError(null);
      try {
        const page = await loadMobileChatPage(owner, scope, before);
        if (op !== generation.current) return;
        setMessages((rows) =>
          before ? mergeChatMessages(rows, page.messages) : page.messages,
        );
        setCursor(page.hasMore ? page.previousCursor : null);
        setAuthorized(true);
        if (!before) setUncertain(false);
      } catch (reason) {
        if (op === generation.current) {
          const cleared = clearPrivateThreadAfterError();
          setMessages(cleared.messages);
          setCursor(cleared.cursor);
          setAuthorized(cleared.authorized);
          draftRef.current = cleared.draft;
          setDraft(cleared.draft);
          setError(
            reason instanceof Error
              ? reason.message
              : "Discussion indisponible.",
          );
        }
      } finally {
        if (op === generation.current) {
          locked.current = false;
          setBusy(false);
        }
      }
    },
    [owner, scope],
  );
  useEffect(() => {
    let active = true;
    const startup = Promise.resolve().then(() =>
      active ? refresh() : undefined,
    );
    observeChatOperation(startup, (reason) => {
      if (active)
        setError(
          reason instanceof Error ? reason.message : "Discussion indisponible.",
        );
    });
    return () => {
      active = false;
      invalidateGeneration(generation);
      locked.current = false;
    };
  }, [refresh]);
  function changeDraft(text: string) {
    if (locked.current) return;
    draftRef.current = text;
    setDraft(text);
  }
  const send = () =>
    sendThreadText(owner, scope, authorized, uncertain, controls);
  const markRead = () => markThreadRead(owner, scope, authorized, controls);
  function reportUnexpectedError(reason: unknown) {
    setError(
      reason instanceof Error ? reason.message : "Discussion indisponible.",
    );
  }
  return {
    messages,
    cursor,
    draft,
    busy,
    error,
    uncertain,
    authorized,
    changeDraft,
    refresh,
    send,
    markRead,
    reportUnexpectedError,
  };
}
