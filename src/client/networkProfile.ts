/**
 * Low-bandwidth network profiler and resilient fetch with progress, AbortController,
 * and exponential backoff + jitter (§6.3 – §6.4).
 */
export interface NetworkProfile {
  saveData: boolean;
  effectiveType: string;
  mbps: number; // estimated downstream Mbps
  isSlow: boolean;
}

export function getNetworkProfile(nav: any = typeof navigator !== 'undefined' ? navigator : undefined): NetworkProfile {
  const conn = nav?.connection ?? nav?.mozConnection ?? nav?.webkitConnection;
  const saveData = Boolean(conn?.saveData);
  const effectiveType: string = conn?.effectiveType ?? 'unknown';
  let mbps = typeof conn?.downlink === 'number' && conn.downlink > 0 ? conn.downlink : 0;

  if (!mbps && typeof performance !== 'undefined' && performance.getEntriesByType) {
    const navEntry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (navEntry && navEntry.transferSize > 0 && navEntry.responseEnd > navEntry.responseStart) {
      const durSec = (navEntry.responseEnd - navEntry.responseStart) / 1000;
      if (durSec > 0.005) mbps = (navEntry.transferSize * 8) / (durSec * 1_000_000);
    }
  }
  if (!mbps) mbps = 2.0; // conservative default when browser hides Network Information API

  const isSlow = saveData || effectiveType === 'slow-2g' || effectiveType === '2g' || mbps < 1.5;
  return { saveData, effectiveType, mbps, isSlow };
}

export function shouldIdlePrefetch(profile: NetworkProfile): boolean {
  return !profile.saveData && !profile.isSlow && profile.mbps >= 1.5;
}

/** Offer "Quick AR" lite model when estimated full-model download exceeds 15 seconds (§6.3). */
export function shouldOfferQuickAR(fullBytes: number, profile: NetworkProfile): boolean {
  if (profile.saveData) return true;
  const estSeconds = (fullBytes * 8) / (Math.max(0.1, profile.mbps) * 1_000_000);
  return estSeconds > 15;
}

export interface FetchRetryOptions {
  retries?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onProgress?: (loaded: number, total: number) => void;
  fetchImpl?: typeof fetch;
}

export async function fetchBytesWithRetry(url: string, opts: FetchRetryOptions = {}): Promise<Uint8Array> {
  const retries = opts.retries ?? 3;
  const baseDelayMs = opts.baseDelayMs ?? 1000;
  const timeoutMs = opts.timeoutMs ?? 25_000;
  const fetchFn = opts.fetchImpl ?? fetch;
  let lastErr: unknown;

  for (let attempt = 0; attempt < retries; attempt++) {
    if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);

    try {
      const res = await fetchFn(url, { signal: ctrl.signal, credentials: 'same-origin' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const total = Number(res.headers.get('content-length') ?? 0);
      if (!res.body || !opts.onProgress) {
        const buf = new Uint8Array(await res.arrayBuffer());
        opts.onProgress?.(buf.byteLength, total || buf.byteLength);
        return buf;
      }
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          opts.onProgress(loaded, total || loaded);
        }
      }
      const out = new Uint8Array(loaded);
      let p = 0;
      for (const c of chunks) { out.set(c, p); p += c.byteLength; }
      return out;
    } catch (err) {
      lastErr = err;
      if (opts.signal?.aborted) throw err;
      if (attempt < retries - 1) {
        const delay = baseDelayMs * Math.pow(3, attempt) * (0.85 + Math.random() * 0.3);
        await new Promise((r) => setTimeout(r, delay));
      }
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Network request failed');
}
