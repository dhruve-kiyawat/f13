import 'server-only';
import { after } from 'next/server';
import { features } from './env';
import { insertEvent } from './clickhouse';

/**
 * Event sink → ClickHouse (when FEATURE_CLICKHOUSE and credentials are set; otherwise a no-op).
 * Writes run after the response is sent (next/server `after`), so telemetry never slows the game
 * and a ClickHouse outage never breaks it.
 */
export type EventName = 'f13_call' | 'round_start' | 'answer' | 'answer_tap' | 'round_end' | 'help_language' | 'snap' | 'gemini_call' | 'tts_call';
type Props = Record<string, string | number | boolean | null>;

async function write(name: EventName, props: Props) {
  try {
    await insertEvent(name, props);
  } catch (e) {
    console.warn('[analytics] dropped', name, (e as Error).message);
  }
}

export async function track(name: EventName, props: Props): Promise<void> {
  if (!features.clickhouse) return;
  try {
    after(() => write(name, props));
  } catch {
    // Outside a request scope (scripts): write inline.
    await write(name, props);
  }
}
