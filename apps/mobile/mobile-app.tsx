import React from 'react'
import { ClerkProvider } from '@clerk/expo'
import { tokenCache } from '@clerk/expo/token-cache'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { useCompanionMissionController } from './features/tracking/use-companion-mission-controller'
import { MobileShell } from './navigation/mobile-shell'
import { MissionActiveScreen, MissionInterruptedScreen, MissionLoadingScreen, MissingClerkConfiguration, SignedOutScreen } from './mobile-app-screens'
import { MissionCompletionScreen, MissionFinalizationScreen } from './features/tracking/mission-finalization'
import { getMobilePublicEnv } from './shared/lib/mobile-environment'

const clerkPublishableKey = getMobilePublicEnv('EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY') ?? ''

function CompanionApp() {
  const missionState = useCompanionMissionController()

  return <CompanionAppContent {...missionState} />
}

function CompanionAppContent({
    isLoaded, isSignedIn, userId, phase, mission, errorMsg, duration,
    pendingGpsPointCount, finalizationStage, completionSummary,
    handleStartMobileMission, handleSessionExpired, handleStop, handleReturnHome, handleRetryMission, signOut,
  }: ReturnType<typeof useCompanionMissionController>) {

  if (!isLoaded) {
    return (
      <MissionLoadingScreen label="CHARGEMENT..." />
    )
  }

  if (!isSignedIn) {
    return <SignedOutScreen initialError={errorMsg} />
  }

  if (phase === 'stopping' && finalizationStage) {
    return <MissionFinalizationScreen stage={finalizationStage} />
  }

  if (completionSummary) {
    return <MissionCompletionScreen mission={completionSummary} ownerId={userId ?? null} onReturnHome={handleReturnHome} />
  }

  if (phase === 'requesting') {
    return (
      <MissionLoadingScreen label="PRÉPARATION DU SUIVI..." />
    )
  }

  if (phase === 'error' && errorMsg) {
    return <MissionInterruptedScreen error={errorMsg} onRetry={handleRetryMission} />
  }

  if (phase === 'tracking' && mission) {
    return <MissionActiveScreen
      mission={mission}
      ownerId={userId ?? null}
      duration={duration}
      pendingGpsPointCount={pendingGpsPointCount}
      errorMsg={errorMsg}
      onStop={handleStop}
    />
  }

  return (
    <MobileShell
      key={userId ?? 'unverified'}
      onSignOut={() => void signOut().catch(() => undefined)}
      onSessionExpired={() => void handleSessionExpired().catch(() => undefined)}
      onStartActivity={handleStartMobileMission}
    />
  )
}

export default function App() {
  return <SafeAreaProvider>
    {!clerkPublishableKey ? (
      <MissingClerkConfiguration />
    ) : (
      <ClerkProvider publishableKey={clerkPublishableKey} tokenCache={tokenCache}>
        <CompanionApp />
      </ClerkProvider>
    )}
  </SafeAreaProvider>
}
