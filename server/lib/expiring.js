/** A small cache whose entries expire: TMDB's answers change slowly, and a page opened twice shouldn't ask twice. */
export function expiringCache(max) {
  const map = new Map();
  return {
    get(key) {
      const hit = map.get(key);
      if (hit && hit.until < Date.now()) map.delete(key);
      return hit && hit.until >= Date.now() ? hit.value : undefined;
    },
    set(key, value, ms) {
      map.delete(key);
      map.set(key, { value, until: Date.now() + ms });
      if (map.size > max) map.delete(map.keys().next().value);
    },
    clear: () => map.clear(),
  };
}
