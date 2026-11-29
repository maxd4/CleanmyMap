import { useCallback, useEffect, useRef, useState } from 'react'
import { mergeChatMessages, type ChatCursor, type ChatMessage, type ChatScope } from './chat-contract'
import { loadMobileChatPage, markMobileChatRead, sendMobileChatText } from './mobile-chat-service'

export function useMobileChatThread(owner: string, scope: ChatScope) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [cursor, setCursor] = useState<ChatCursor | null>(null)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [uncertain, setUncertain] = useState(false)
  const [authorized, setAuthorized] = useState(false)
  const generation = useRef(0)
  const locked = useRef(false)
  const draftRef = useRef('')
  const refresh = useCallback(async (before: ChatCursor | null = null) => {
    if (locked.current) return
    const op = ++generation.current
    locked.current = true
    setBusy(true)
    setError(null)
    try {
      const page = await loadMobileChatPage(owner, scope, before)
      if (op !== generation.current) return
      setMessages(rows => before ? mergeChatMessages(rows, page.messages) : page.messages)
      setCursor(page.hasMore ? page.previousCursor : null)
      setAuthorized(true)
      if (!before) setUncertain(false)
    } catch (reason) {
      if (op === generation.current) { setMessages([]); setCursor(null); setAuthorized(false); setError(reason instanceof Error ? reason.message : 'Discussion indisponible.') }
    } finally {
      if (op === generation.current) { locked.current = false; setBusy(false) }
    }
  }, [owner, scope])
  useEffect(() => {
    void refresh()
    return () => { generation.current++; locked.current = false }
  }, [refresh])
  function changeDraft(text: string) {
    if (locked.current) return
    draftRef.current = text
    setDraft(text)
  }
  async function send() {
    if (locked.current || !authorized || uncertain || !draftRef.current.trim()) return
    const op = ++generation.current
    locked.current = true
    setBusy(true)
    setError(null)
    try {
      const message = await sendMobileChatText(owner, scope, draftRef.current)
      if (op !== generation.current) return
      setMessages(rows => mergeChatMessages(rows, [message]))
      draftRef.current = ''
      setDraft('')
    } catch (reason) {
      if (op === generation.current) {
        setUncertain(true)
        setAuthorized(false)
        setMessages([])
        setCursor(null)
        setError((reason instanceof Error ? reason.message : 'Envoi non confirmé.') + ' Actualisez avant de décider de renvoyer.')
      }
    } finally {
      if (op === generation.current) { locked.current = false; setBusy(false) }
    }
  }
  async function markRead() {
    if (scope.channel !== 'dm' || locked.current || !authorized) return
    const op = ++generation.current
    locked.current = true
    setBusy(true)
    setError(null)
    try { await markMobileChatRead(owner, scope.peerId) }
    catch (reason) { if (op === generation.current) { setAuthorized(false); setMessages([]); setCursor(null); setError(reason instanceof Error ? reason.message : 'Lecture non confirmée.') } }
    finally { if (op === generation.current) { locked.current = false; setBusy(false) } }
  }
  return { messages, cursor, draft, busy, error, uncertain, authorized, changeDraft, refresh, send, markRead }
}
