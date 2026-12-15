export async function boundedRetry(operation: () => Promise<void>) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await operation();
      return;
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
}
