import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const shellSource = readFileSync(resolve(__dirname, '../navigation/mobile-shell.tsx'), 'utf8')
const accountSource = readFileSync(resolve(__dirname, '../features/account/account.tsx'), 'utf8')
const appSource = readFileSync(resolve(__dirname, '../mobile-app.tsx'), 'utf8') + readFileSync(resolve(__dirname, '../mobile-app-screens.tsx'), 'utf8')

describe('mobile native navigation UI contract', () => {
  it('uses one Lucide bottom bar and keeps GPS outside the shell', () => {
    expect(shellSource).toContain("from 'lucide-react-native'")
    expect(shellSource).toContain('accessibilityRole="tablist"')
    expect(shellSource).toContain('accessibilityState={{ selected }}')
    expect(shellSource).toContain("color={selected ? '#34d399' : '#cbd5e1'}")
    expect(shellSource).toContain('minHeight: 48')
    expect(shellSource).toContain("from 'react-native-safe-area-context'")
    expect(shellSource).toContain("edges={['top', 'bottom']}")
    expect(shellSource).toContain('KeyboardAvoidingView')
    expect(shellSource).not.toContain('paddingTop: 56')
    expect(shellSource).toContain('SafeAreaView')
    expect(shellSource).not.toContain('Ionicons')
    expect(appSource).toContain('MissionActiveScreen')
    expect(shellSource).toMatch(/<SurfaceFrame active=\{surface === 'act'\}/)
    expect(shellSource).toMatch(/<SurfaceFrame active=\{surface === 'account'\}/)
    expect(shellSource).toMatch(/function SurfaceFrame[\s\S]*?const visible = active && !planned/)
    expect(shellSource).toMatch(/style=\{visible \? styles\.visibleSurface : styles\.hiddenSubview\}/)
  })

  it('keeps the GPS overlays inside the native safe areas and allows large labels to wrap', () => {
    const mapSource = readFileSync(resolve(__dirname, '../features/tracking/mission-active-map.tsx'), 'utf8')
    expect(mapSource).toContain('useSafeAreaInsets')
    expect(mapSource).toContain('insets.top + 12')
    expect(mapSource).toContain('insets.bottom + 12')
    expect(mapSource).toContain('isReduceMotionEnabled')
    expect(mapSource).toContain('reduceMotionRef.current ? 0 : 500')
    expect(mapSource).not.toContain('numberOfLines={1}')
  })

  it('separates the three Agir workflows and the Account hub sections', () => {
    expect(shellSource).toContain("type ActSubview = 'home' | 'join' | 'create' | 'report'")
    expect(shellSource).toContain('Rejoindre une action')
    expect(shellSource).toContain('Créer une action')
    expect(shellSource).toContain('Signaler un déchet')
    for (const label of ['Mon profil', 'Activité et notifications', 'Légendes territoriales', 'Préférences', 'Rechercher', 'Aide et feedback', 'À propos et informations légales']) {
      expect(accountSource).toContain(label)
    }
    expect(accountSource).toContain("section === 'profile'")
    expect(accountSource).toContain("section === 'activity'")
    expect(accountSource).toContain("section === 'territorialLegends'")
    expect(accountSource).toContain('useTerritorialLegendsController')
  })
})
