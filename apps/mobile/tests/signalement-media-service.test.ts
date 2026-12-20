import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('expo/fetch', () => ({ fetch: (...args: Parameters<typeof fetch>) => fetch(...args) }))

type StorageClient = {
  storage: {
    from: (bucket: string) => {
      uploadToSignedUrl: (path: string, token: string, file: Blob, options: { upsert: boolean; contentType: string }) => Promise<{ error: Error | null }>
    }
  }
}

type PickerAsset = {
  uri: string
  fileName?: string | null
  mimeType?: string | null
  fileSize?: number
  width?: number
  height?: number
}

const state = vi.hoisted(() => ({
  token: 'clerk-session-token' as string | null,
  storage: null as StorageClient | null,
  permissionGranted: true,
  pickerResult: { canceled: false, assets: [] as PickerAsset[] },
}))

vi.mock('expo-image-picker', () => ({
  MediaTypeOptions: { Images: 'images' },
  requestMediaLibraryPermissionsAsync: vi.fn(async () => ({ granted: state.permissionGranted })),
  launchImageLibraryAsync: vi.fn(async () => state.pickerResult),
}))
vi.mock('../shared/lib/supabase', () => ({
  getClerkSupabaseAccessToken: vi.fn(async () => state.token),
  getAuthenticatedSupabaseClient: vi.fn(async (): Promise<StorageClient | null> => state.storage),
}))

import { pickSignalementPhotos, loadSignalementMedia, uploadSignalementPhotos, type MobilePickedPhoto } from '../features/signalements/signalement-media-service'

const photo = { uri: 'file:///tmp/photo.jpg', fileName: 'photo.jpg', mimeType: 'image/jpeg', fileSize: 12, width: 100, height: 80 } as MobilePickedPhoto

describe('signalement media transport', () => {
  beforeEach(() => {
    state.token = 'clerk-session-token'
    state.storage = null
    state.permissionGranted = true
    state.pickerResult = { canceled: false, assets: [photo] }
    process.env.EXPO_PUBLIC_WEB_APP_URL = 'https://cleanmymap.test/'
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('enforces the photo permission and bounds the native selection', async () => {
    state.permissionGranted = false
    await expect(pickSignalementPhotos()).rejects.toThrow('permission photo')

    state.permissionGranted = true
    state.pickerResult = { canceled: false, assets: [photo, photo, photo, photo] }
    await expect(pickSignalementPhotos()).resolves.toHaveLength(3)

    state.pickerResult = { canceled: true, assets: [photo] }
    await expect(pickSignalementPhotos()).resolves.toEqual([])
  })

  it('finalizes a pending upload with the Clerk bearer and signed storage upload', async () => {
    const uploadToSignedUrl = vi.fn(async () => ({ error: null }))
    state.storage = { storage: { from: () => ({ uploadToSignedUrl }) } }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('photo-bytes'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ intent: { mediaId: 'media-1', bucket: 'signalements', path: 'path', token: 'signed', uploadState: 'pending' } }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'finalized' }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(uploadSignalementPhotos('signalement/1', [photo])).resolves.toMatchObject({ uploadedCount: 1, failed: [] })
    expect(uploadToSignedUrl).toHaveBeenCalledWith('path', 'signed', expect.any(Blob), { upsert: true, contentType: 'image/jpeg' })
    const intentRequest = fetchMock.mock.calls[1] as unknown as [string, RequestInit] | undefined
    expect(intentRequest?.[0]).toBe('https://cleanmymap.test/api/signalements/signalement%2F1/media/intents')
    expect(intentRequest?.[1].method).toBe('POST')
    const intentHeaders = intentRequest?.[1].headers
    const authorization = intentHeaders instanceof Headers
      ? intentHeaders.get('Authorization')
      : (intentHeaders as Record<string, string> | undefined)?.Authorization
    expect(authorization).toBe('Bearer clerk-session-token')
  })

  it('accepts an already-ready intent without a second storage upload', async () => {
    const uploadToSignedUrl = vi.fn()
    state.storage = { storage: { from: () => ({ uploadToSignedUrl }) } }
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('photo-bytes'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ intent: { mediaId: 'media-1', bucket: 'signalements', path: 'path', token: 'signed', uploadState: 'ready' } }), { status: 200 })))

    await expect(uploadSignalementPhotos('signalement-1', [photo])).resolves.toMatchObject({ uploadedCount: 1, failed: [] })
    expect(uploadToSignedUrl).not.toHaveBeenCalled()
  })

  it('reports partial media failure and does not fabricate success', async () => {
    state.storage = null
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response('photo-bytes'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ intent: { mediaId: 'media-1', bucket: 'signalements', path: 'path', token: 'signed', uploadState: 'pending' } }), { status: 201 })))

    await expect(uploadSignalementPhotos('signalement-1', [photo])).resolves.toMatchObject({ uploadedCount: 0, failed: [{ photo, message: 'Session Clerk expirée avant la transmission photo.' }] })
  })

  it('loads only the server-provided photo evidence and preserves API errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: [{ id: 'media-1', originalName: 'photo.jpg', signedUrl: 'https://signed', uploadState: 'ready' }] }), { status: 200 })))
    await expect(loadSignalementMedia('signalement-1')).resolves.toHaveLength(1)

    state.token = null
    await expect(loadSignalementMedia('signalement-1')).rejects.toMatchObject({ status: 401 })
  })

  it('preserves server refusals and refuses insecure API origins before sending the bearer', async () => {
    const fetchMock = vi.fn(async () => new Response('{"error":"Accès refusé"}', { status: 403 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(loadSignalementMedia('signalement-1')).rejects.toMatchObject({ message: 'Accès refusé', status: 403 })
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ redirect: 'error' }))
    vi.stubEnv('EXPO_PUBLIC_WEB_APP_URL', 'http://external.example')
    vi.stubGlobal('__DEV__', false)
    await expect(loadSignalementMedia('signalement-1')).rejects.toThrow('URL du site web invalide.')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('reports a rejected storage upload and never finalizes it', async () => {
    const uploadToSignedUrl = vi.fn(async () => ({ error: new Error('upload failed') }))
    state.storage = { storage: { from: () => ({ uploadToSignedUrl }) } }
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('photo-bytes'))
      .mockResolvedValueOnce(new Response('{"intent":{"mediaId":"media-1","bucket":"signalements","path":"path","token":"signed","uploadState":"pending"}}'))
    vi.stubGlobal('fetch', fetchMock)
    await expect(uploadSignalementPhotos('signalement-1', [{ ...photo, mimeType: 'image/gif' }]))
      .resolves.toMatchObject({ uploadedCount: 0, failed: [{ message: 'La transmission de la photo a échoué.' }] })
    expect(uploadToSignedUrl).toHaveBeenCalledWith('path', 'signed', expect.any(Blob), { upsert: true, contentType: 'image/jpeg' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
