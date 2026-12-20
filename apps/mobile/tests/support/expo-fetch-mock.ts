import { vi } from 'vitest'

// Expo Fetch loads native modules. Tests supply the HTTP response through global fetch.
vi.mock('expo/fetch', () => ({ fetch: (...args: Parameters<typeof fetch>) => fetch(...args) }))
