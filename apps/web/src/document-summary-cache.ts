// Bump the recipe version when the summary instructions or output format change.
const recipeVersion = 1;
const maxEntries = 64;

export async function cachedDocumentSummary(
  runId: string | undefined,
  file: string,
  text: string,
  signal: AbortSignal,
  generate: () => Promise<string>,
) {
  if (!runId || !globalThis.crypto?.subtle || !('caches' in window))
    return generate();

  let cache: Cache;
  try {
    cache = await caches.open('workplot-document-summaries');
  } catch {
    return generate();
  }

  // A run pins its workflow version; the body can still change during review.
  const bytes = new TextEncoder().encode(JSON.stringify([runId, file, text]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const key = new URL(
    '/workplot-cache/summary/' + recipeVersion + '/' + hash,
    location.origin,
  ).href;

  async function readOrGenerate() {
    signal.throwIfAborted();
    try {
      const response = await cache.match(key);
      if (response) {
        const saved = await response.text();
        if (saved.trim()) return saved;
      }
    } catch {
      // Storage can become unavailable while the document is open.
    }
    signal.throwIfAborted();
    const summary = await generate();
    signal.throwIfAborted();
    try {
      await cache.put(key, new Response(summary));
      const keys = await cache.keys();
      for (const old of keys.slice(0, Math.max(0, keys.length - maxEntries)))
        await cache.delete(old);
    } catch {
      // The current reader can still display the summary if persistence fails.
    }
    return summary;
  }

  return navigator.locks
    ? navigator.locks.request(key, { signal }, readOrGenerate)
    : readOrGenerate();
}
