import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as ts from 'typescript'
import { describe, expect, it } from 'vitest'

const mobileRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const ownerFiles = {
  actions: [
    'features/actions/action-create.tsx',
    'features/actions/action-join.tsx',
    'features/actions/mobile-actions-service.ts',
    'features/actions/use-action-create-controller.ts',
  ],
  tracking: [
    'features/tracking/mission-active-map.tsx',
    'features/tracking/mission-finalization.tsx',
    'features/tracking/tracking-service.ts',
    'features/tracking/use-companion-mission-controller.ts',
    'features/tracking/mission.ts',
  ],
  signalements: [
    'features/signalements/signalement.tsx',
    'features/signalements/signalement-media-service.ts',
  ],
  account: [
    'features/account/account.tsx',
    'features/account/emergency-contact-service.ts',
    'features/account/emergency-contact.tsx',
    'features/account/mobile-account-service.ts',
    'features/account/use-account-controller.ts',
  ],
  navigation: [
    'navigation/mobile-shell.tsx',
    'navigation/mobile-shell-contract.ts',
    'navigation/planned-capabilities.tsx',
    'navigation/planned-capabilities-contract.ts',
  ],
  shared: [
    'shared/lib/mobile-api-client.ts',
    'shared/lib/mobile-environment.ts',
    'shared/lib/storage.ts',
    'shared/lib/supabase.ts',
    'shared/ui/mobile-form-field.tsx',
  ],
} as const

const movedFrom = [
  'screens/account.tsx',
  'screens/action-create.tsx',
  'screens/action-join.tsx',
  'screens/emergency-call-actions.tsx',
  'screens/emergency-contact.tsx',
  'screens/mission-active-map.tsx',
  'screens/mission-finalization.tsx',
  'screens/mobile-shell.tsx',
  'screens/signalement.tsx',
  'hooks/use-account-controller.ts',
  'hooks/use-action-create-controller.ts',
  'hooks/use-companion-mission-controller.ts',
  'lib/emergency-contact.ts',
  'lib/gps-point-identity.ts',
  'lib/linked-mission-service.ts',
  'lib/mobile-actions-service.ts',
  'lib/mobile-account-service.ts',
  'lib/mobile-api-client.ts',
  'lib/mobile-environment.ts',
  'lib/mobile-form-field.tsx',
  'lib/mission-summary.ts',
  'lib/pending-gps-point-polling.ts',
  'lib/signalement-media-service.ts',
  'lib/storage.ts',
  'lib/supabase.ts',
  'lib/track-geometry.ts',
  'lib/tracking-service.ts',
  'types/emergency-contact.ts',
  'types/mission.ts',
] as const

function codeFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = join(directory, entry.name)
    if (entry.isDirectory()) {
      if (['vendor', 'node_modules', 'design-reference', 'security'].includes(entry.name)) return []
      return codeFiles(absolutePath)
    }
    return /\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name) ? [absolutePath] : []
  })
}

function resolvesRelativeModule(sourceFile: string, specifier: string): boolean {
  const candidate = resolve(dirname(sourceFile), specifier)
  if (existsSync(candidate) && statSync(candidate).isFile()) return true
  const sourceExtension = extname(candidate)
  if (['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json'].includes(sourceExtension)) return false
  return ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json'].some((extension) =>
    existsSync(`${candidate}${extension}`),
  )
}

function relativeModuleSpecifiers(source: string, sourceFile: string): string[] {
  const parsed = ts.createSourceFile(sourceFile, source, ts.ScriptTarget.Latest, true)
  const specifiers: string[] = []
  const addRelativeSpecifier = (node: ts.Expression | undefined) => {
    if (node && ts.isStringLiteralLike(node) && /^\.{1,2}\//.test(node.text)) {
      specifiers.push(node.text)
    }
  }

  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      addRelativeSpecifier(node.moduleSpecifier)
    } else if (ts.isCallExpression(node)) {
      const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require'
      if (isDynamicImport || isRequire) addRelativeSpecifier(node.arguments[0])
    }
    ts.forEachChild(node, visit)
  }

  visit(parsed)
  return specifiers
}

function resolvesRelativeResource(sourceFile: string, specifier: string): boolean {
  return existsSync(resolve(dirname(sourceFile), specifier))
}

describe('mobile architecture boundaries', () => {
  it('keeps each moved responsibility under one concrete owner', () => {
    for (const files of Object.values(ownerFiles)) {
      for (const file of files) {
        expect(existsSync(join(mobileRoot, file)), file).toBe(true)
      }
    }

    for (const oldPath of movedFrom) {
      expect(existsSync(join(mobileRoot, oldPath)), oldPath).toBe(false)
    }
  })

  it('keeps the Expo entrypoint and documentation on the new boundaries', () => {
    const appSource = readFileSync(join(mobileRoot, 'mobile-app.tsx'), 'utf8') + readFileSync(join(mobileRoot, 'mobile-app-screens.tsx'), 'utf8')
    const readme = readFileSync(join(mobileRoot, 'README.md'), 'utf8')

    expect(appSource).toContain('./navigation/mobile-shell')
    expect(appSource).toContain('./features/tracking/mission-active-map')
    expect(appSource).toContain('./shared/lib/mobile-environment')
    expect(readme).toContain('./features/tracking/tracking-service.ts')
    expect(readme).toContain('./shared/lib/storage.ts')
    expect(readme).toContain('./navigation/mobile-shell.tsx')
  })

  it('rejects imports and static paths that still target moved legacy folders', () => {
    const legacyRelativePath = /["'`](?:\.\.\/|\.\/)(?:screens|hooks|lib|types)\//

    for (const sourceFile of codeFiles(mobileRoot)) {
      if (['vitest.config.ts', 'eslint.config.mjs', 'app.config.js'].some((name) => sourceFile.endsWith(name))) continue
      const source = readFileSync(sourceFile, 'utf8')
      expect(source, relative(mobileRoot, sourceFile)).not.toMatch(legacyRelativePath)
    }
  })

  it('resolves every relative module import in mobile code', () => {
    for (const sourceFile of codeFiles(mobileRoot)) {
      if (['vitest.config.ts', 'eslint.config.mjs', 'app.config.js'].some((name) => sourceFile.endsWith(name))) continue
      const source = readFileSync(sourceFile, 'utf8')
      if (sourceFile.endsWith('mobile-architecture-contract.test.ts')) continue
      for (const specifier of relativeModuleSpecifiers(source, sourceFile)) {
        expect(
          resolvesRelativeModule(sourceFile, specifier),
          `${relative(mobileRoot, sourceFile)} -> ${specifier}`,
        ).toBe(true)
      }
    }
  }, 10_000)

  it('resolves module imports as files and validates resource paths separately', () => {
    const architectureTestFile = fileURLToPath(import.meta.url)
    const maestroContractFile = join(mobileRoot, 'tests', 'maestro-flows-contract.test.mjs')
    const maestroSource = readFileSync(maestroContractFile, 'utf8')

    expect(resolvesRelativeModule(architectureTestFile, '../mobile-app')).toBe(true)
    expect(resolvesRelativeModule(architectureTestFile, '../.maestro')).toBe(false)
    expect(resolvesRelativeModule(architectureTestFile, '../missing-module')).toBe(false)
    expect(maestroSource).toContain("'../.maestro'")
    expect(resolvesRelativeResource(maestroContractFile, '../.maestro')).toBe(true)
    expect(resolvesRelativeResource(maestroContractFile, '../missing-resource')).toBe(false)
  })
})
