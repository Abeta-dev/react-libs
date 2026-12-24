export function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

export function catchIfThenable(
  value: unknown,
  onError: (error: unknown) => void
): void {
  if (isThenable(value)) {
    Promise.resolve(value).catch(onError);
  }
}
