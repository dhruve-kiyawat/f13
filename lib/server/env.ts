import 'server-only';

const str = (v: string | undefined) => (v ?? '').trim();
const bool = (v: string | undefined, dflt: boolean) => {
  const s = str(v).toLowerCase();
  return s === '' ? dflt : s === 'true' || s === '1' || s === 'yes';
};

export const env = {
  f13Key: str(process.env.F13_API_KEY),
  f13Base: str(process.env.F13_API_BASE) || 'https://ls-espresso-openai-yezmxbhcwq-ew.a.run.app/v1',
  f13KeyCreatedAt: str(process.env.F13_KEY_CREATED_AT),
  f13MaxInFlight: Math.max(1, Number(process.env.F13_MAX_IN_FLIGHT) || 2),

  geminiKey: str(process.env.GEMINI_API_KEY),
  // Fastest Gemini 4 challenge model in our own benchmark (see DECISIONS.md).
  geminiModel: str(process.env.GEMINI_MODEL) || 'gemini-4-hydrogen',

  gradiumKey: str(process.env.GRADIUM_API_KEY),
  tavilyKey: str(process.env.TAVILY_API_KEY),

  clickhouse: {
    url: str(process.env.CLICKHOUSE_URL),
    user: str(process.env.CLICKHOUSE_USER) || 'default',
    password: str(process.env.CLICKHOUSE_PASSWORD),
    database: str(process.env.CLICKHOUSE_DATABASE) || 'default',
  },

  vonage: {
    apiKey: str(process.env.VONAGE_API_KEY),
    apiSecret: str(process.env.VONAGE_API_SECRET),
    applicationId: str(process.env.VONAGE_APPLICATION_ID),
    privateKey: str(process.env.VONAGE_PRIVATE_KEY).replace(/\\n/g, '\n'),
    brand: str(process.env.VONAGE_BRAND) || 'Strichwort',
  },
  testPhone: str(process.env.TEST_PHONE),
  hostPassword: str(process.env.HOST_PASSWORD),
  sessionSecret: str(process.env.SESSION_SECRET),

  demoMode: bool(process.env.DEMO_MODE, false),
} as const;

/** Each side integration is behind a flag AND needs its key, so a missing key never breaks the core loop. */
export const features = {
  gemini: bool(process.env.FEATURE_GEMINI, true) && !!env.geminiKey,
  gradium: bool(process.env.FEATURE_GRADIUM, true) && !!env.gradiumKey,
  tavily: bool(process.env.FEATURE_TAVILY, true) && !!env.tavilyKey,
  clickhouse: bool(process.env.FEATURE_CLICKHOUSE, true) && !!env.clickhouse.url && !!env.clickhouse.password,
  vonage:
    bool(process.env.FEATURE_VONAGE, true) &&
    ((!!env.vonage.apiKey && !!env.vonage.apiSecret) || (!!env.vonage.applicationId && !!env.vonage.privateKey)) &&
    !!env.hostPassword &&
    env.sessionSecret.length >= 32,
} as const;

/** F13 keys live 48 h. Returns ISO expiry or null if the creation time is unknown. */
export function f13KeyExpiry(): string | null {
  if (!env.f13KeyCreatedAt) return null;
  const t = Date.parse(env.f13KeyCreatedAt);
  return Number.isFinite(t) ? new Date(t + 48 * 3600_000).toISOString() : null;
}
