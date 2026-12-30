import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const appSource = readFileSync(resolve(__dirname, '../mobile-app.tsx'), 'utf8') + readFileSync(resolve(__dirname, '../mobile-app-screens.tsx'), 'utf8')
const controllerSource = readFileSync(resolve(__dirname, '../features/tracking/use-companion-mission-controller.ts'), 'utf8')
const screenSource = readFileSync(resolve(__dirname, '../features/tracking/mission-finalization.tsx'), 'utf8')
const serviceSource = readFileSync(resolve(__dirname, '../features/tracking/tracking-service.ts'), 'utf8')
const serviceDataSource = readFileSync(resolve(__dirname, '../features/tracking/tracking-service-data.ts'), 'utf8')

describe('mobile mission finalization UI contract', () => {
  it('confirms before stopping and exposes the ordered finalization states', () => {
    expect(controllerSource).toContain("Alert.alert(")
    expect(controllerSource).toContain("'Terminer la mission ?'")
    expect(controllerSource).toContain("setFinalizationStage(owned(ownerId, 'synchronizing'))")
    expect(appSource).toContain('MissionFinalizationScreen')
    expect(screenSource).toContain('ENVOI DES POINTS...')
    expect(screenSource).toContain('ENREGISTREMENT...')
  })

  it('shows server metrics and a home CTA without client metric writes', () => {
    expect(screenSource).toContain('mission.duration_s')
    expect(screenSource).toContain('mission.distance_m')
    expect(screenSource).not.toContain('Synchronisée avec le serveur')
    expect(screenSource).toContain('<HarvestReportPanel actionId={mission.action_id} />')
    expect(screenSource).toContain("mission.status === 'completed' && mission.action_id")
    expect(screenSource).toContain('REVENIR À L’ACCUEIL')
    expect(serviceSource).toContain('updateMissionTerminalStatus(')
    expect(serviceSource).toContain('    "completed",')
    expect(serviceDataSource).toContain('.update({ status, ended_at: new Date().toISOString() })')
    expect(serviceDataSource).not.toContain('distance_m:')
    expect(serviceDataSource).not.toContain('duration_s:')
  })
})
