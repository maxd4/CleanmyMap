import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'

type TestProps = Record<string, unknown>
type TestHandler = (...args: unknown[]) => unknown

export function testProps(instance: ReactTestInstance): TestProps {
  return instance.props as TestProps
}

export function testTextContent(instance: ReactTestInstance): string {
  return instance.children
    .map((child) => typeof child === "string" ? child : testTextContent(child))
    .join(" ")
}

export function findButtonByLabel(renderer: ReactTestRenderer, label: string): ReactTestInstance | undefined {
  return renderer.root
    .findAll((node) => String(node.type) === 'TouchableOpacity')
    .find((node) => testTextContent(node).includes(label))
}

export function enableTestRendererActEnvironment(): void {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
}

export function testProp<T>(instance: ReactTestInstance | undefined, name: string): T | undefined {
  return instance ? testProps(instance)[name] as T | undefined : undefined
}

export function callTestHandler(
  instance: ReactTestInstance | undefined,
  name: string,
  ...args: unknown[]
): unknown {
  const handler = testProp<TestHandler>(instance, name)
  if (!handler) return undefined
  return handler(...args)
}
