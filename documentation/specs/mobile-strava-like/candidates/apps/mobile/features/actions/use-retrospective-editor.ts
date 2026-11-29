import { useCallback, useEffect, useRef, useState } from 'react'
import { emptyRetrospective, hasRetrospectiveContent, sameRetrospective, type RetrospectiveDraft, type RetrospectiveEditor, type RetrospectiveKey } from './retrospective-contract'
import { loadMobileRetrospective, saveMobileRetrospective, publishMobileRetrospective } from './mobile-retrospective-service'

type EditorState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; saved: RetrospectiveEditor | null; fields: RetrospectiveDraft }
export function useRetrospectiveEditor(ownerId: string, actionId: string) {
  const [state, setState] = useState<EditorState>({ status: 'loading' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const generation = useRef(0)
  const lock = useRef(false)
  const current = useRef(state)
  current.current = state

  const reload = useCallback(async () => {
    if (lock.current) return
    lock.current = true
    const op = ++generation.current
    setState({ status: 'loading' })
    setError(null)
    try {
      const saved = await loadMobileRetrospective(ownerId, actionId)
      if (op === generation.current) setState({ status: 'ready', saved, fields: saved?.fields ?? emptyRetrospective() })
    } catch (reason) {
      if (op === generation.current) setState({ status: 'error', message: reason instanceof Error ? reason.message : 'Bilan indisponible.' })
    } finally {
      if (op === generation.current) lock.current = false
    }
  }, [ownerId, actionId])
  useEffect(() => {
    void reload()
    return () => { generation.current++; lock.current = false }
  }, [reload])

  const dirty = state.status === 'ready' && !sameRetrospective(state.fields, state.saved?.fields ?? emptyRetrospective())
  function change(key: RetrospectiveKey, value: string) {
    if (lock.current) return
    setState(previous => previous.status === 'ready' ? { ...previous, fields: { ...previous.fields, [key]: value } } : previous)
  }
  async function mutate(intent: 'save' | 'publish') {
    const before = current.current
    if (lock.current || before.status !== 'ready') return
    const changed = !sameRetrospective(before.fields, before.saved?.fields ?? emptyRetrospective())
    if (intent === 'save' && !changed) return
    if (intent === 'publish' && (changed || !before.saved || before.saved.publishedAt || !hasRetrospectiveContent(before.saved.fields))) return
    lock.current = true
    const op = ++generation.current
    setBusy(true)
    setError(null)
    try {
      // Detect an already-observed concurrent edit before replacing the entire server draft.
      // The existing server RPC does not expose an atomic revision precondition.
      const latest = await loadMobileRetrospective(ownerId, actionId)
      if (op !== generation.current) return
      if (latest?.updatedAt !== before.saved?.updatedAt || latest?.publishedAt !== before.saved?.publishedAt) {
        throw new Error('Le bilan a changé sur le serveur. Copiez vos modifications puis rechargez le bilan.')
      }
      const saved = intent === 'save' ? await saveMobileRetrospective(ownerId, actionId, before.fields)
        : await publishMobileRetrospective(ownerId, actionId)
      if (op === generation.current) setState({ status: 'ready', saved, fields: saved.fields })
    } catch (reason) {
      if (op === generation.current) setError(reason instanceof Error ? reason.message : 'Opération non confirmée.')
    } finally {
      if (op === generation.current) { lock.current = false; setBusy(false) }
    }
  }

  return { state, dirty, busy, error, change, reload, save: () => mutate('save'), publish: () => mutate('publish') }
}
