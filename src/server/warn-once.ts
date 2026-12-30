/**
 * Tells whether a failure is news, so a lasting one is logged once: true for a
 * text that differs from the key's last one. Null, a success, clears the key.
 */
export function newsByKey(): (key: string, text: string | null) => boolean {
  const last = new Map<string, string>();
  return (key, text) => {
    if (text === null) {
      last.delete(key);
      return false;
    }
    if (last.get(key) === text) return false;
    last.set(key, text);
    return true;
  };
}
