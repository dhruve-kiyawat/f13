import 'server-only';

/**
 * Event sink. ClickHouse implementation is wired in lib/server/clickhouse.ts;
 * until then (or if the flag/key is missing) events are dropped so the core loop never breaks.
 */
export type EventName = 'f13_call' | 'round_start' | 'answer' | 'answer_tap' | 'round_end' | 'help_language' | 'snap' | 'gemini_call' | 'tts_call';

type Sink = (name: EventName, props: Record<string, string | number | boolean | null>) => Promise<void>;
let sink: Sink | null = null;

export function setAnalyticsSink(s: Sink) {
  sink = s;
}

export async function track(name: EventName, props: Record<string, string | number | boolean | null>): Promise<void> {
  if (!sink) return;
  try {
    await sink(name, props);
  } catch (e) {
    console.warn('[analytics] dropped', name, (e as Error).message);
  }
}
