// Poll responses are JSON values. Preserve the previous reference when the response is unchanged.
export function keepUnchanged<T>(previous: T, next: T): T {
  return previous === next || JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
}
