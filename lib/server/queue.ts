import 'server-only';

/**
 * Process-wide limiter for F13: at most `maxInFlight` concurrent requests and
 * at most 2 starts per second (F13 counts all keys of one email together).
 * FIFO, so a prefetch queued after a user's snap never jumps ahead of it,
 * unless the caller asks for priority.
 */
type Job<T> = { run: () => Promise<T>; resolve: (v: T) => void; reject: (e: unknown) => void };

const MIN_GAP_MS = 520;

class Limiter {
  private queue: Job<unknown>[] = [];
  private inFlight = 0;
  private lastStart = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(private maxInFlight: number) {}

  schedule<T>(run: () => Promise<T>, priority = false): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const job = { run, resolve, reject } as Job<unknown>;
      if (priority) this.queue.unshift(job);
      else this.queue.push(job);
      this.pump();
    });
  }

  /** Push the next start out, e.g. after a 429 with Retry-After. */
  backoff(ms: number) {
    this.lastStart = Math.max(this.lastStart, Date.now() + ms - MIN_GAP_MS);
    this.pump();
  }

  get depth() {
    return this.queue.length + this.inFlight;
  }

  private pump() {
    if (this.timer) return;
    if (this.queue.length === 0 || this.inFlight >= this.maxInFlight) return;
    const wait = this.lastStart + MIN_GAP_MS - Date.now();
    if (wait > 0) {
      this.timer = setTimeout(() => {
        this.timer = null;
        this.pump();
      }, wait);
      return;
    }
    const job = this.queue.shift()!;
    this.inFlight++;
    this.lastStart = Date.now();
    job
      .run()
      .then(job.resolve, job.reject)
      .finally(() => {
        this.inFlight--;
        this.pump();
      });
    this.pump();
  }
}

const g = globalThis as unknown as { __f13Limiter?: Limiter };
export function f13Limiter(maxInFlight: number): Limiter {
  if (!g.__f13Limiter) g.__f13Limiter = new Limiter(maxInFlight);
  return g.__f13Limiter;
}
