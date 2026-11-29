/** Node-only network tweaks live in instrumentation-node.ts so the Edge bundle never sees node: modules. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./instrumentation-node');
  }
}
