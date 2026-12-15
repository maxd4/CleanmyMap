export async function unboundedRetry(operation: () => Promise<void>) {
  while (true) {
    try {
      await operation();
      return;
    } catch {
      continue;
    }
  }
}
