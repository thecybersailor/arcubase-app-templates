export async function runExclusive(
  lock: { current: boolean },
  action: () => Promise<void>,
) {
  if (lock.current) return;
  lock.current = true;
  try {
    await action();
  } finally {
    lock.current = false;
  }
}
