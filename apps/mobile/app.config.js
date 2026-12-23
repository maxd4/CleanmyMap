// Expo reads this synchronous CommonJS config before native builds.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { resolveMaestroVariant } = require('./scripts/maestro-runtime-config.cjs')

module.exports = ({ config }) => {
  const maestroVariant = resolveMaestroVariant(config, process.env)

  return {
    ...config,
    ...(maestroVariant
      ? {
          name: maestroVariant.name,
          android: { ...(config.android ?? {}), package: maestroVariant.androidPackage },
          ios: { ...(config.ios ?? {}), bundleIdentifier: maestroVariant.iosBundleIdentifier },
          extra: { ...(config.extra ?? {}), maestro: { target: maestroVariant.target } },
        }
      : {}),
    updates: {
      ...(config.updates ?? {}),
      enabled: false,
    },
    plugins: [
      ...(config.plugins ?? []),
      [
        'expo-build-properties',
        {
          android: {
            compileSdkVersion: 36,
            targetSdkVersion: 36,
          },
        },
      ],
      ...(process.env.GOOGLE_MAPS_API_KEY?.trim()
        ? [['react-native-maps', { androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY }]]
        : []),
    ],
  }
}
