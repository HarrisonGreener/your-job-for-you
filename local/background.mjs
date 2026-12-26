// Lets the agents work with no window open. It uses the same code as the window, and only ever writes drafts:
// approving and sending are never called from here.
/** `claim` asks the server for its turn, and gives back a lease, or null if a screen is open. */
export function background({ port, claim, ready, every = 60_000 }) {
  let busy = null, stopped = false;
  async function work() {
    let leaving = false, wake;
    const left = new Promise(r => { wake = r; });
    let api, runner, loaded = false; // until this turn has read what's saved, memory may hold an older turn's copy, which must never be written
    const lease = await claim(async () => { leaving = true; if (loaded) { runner.putBack(); await api.flush().catch(() => {}); } wake(); });
    if (!lease) return;
    try {
      const { connect } = await import('../js/local.js'); runner = await import('../js/runner.js'); api = await import('../js/api.js');
      connect(`http://127.0.0.1:${port()}`, lease.id);
      await api.start({ failed: () => {} }); if (leaving) return; loaded = true;
      while (!leaving && !stopped && await ready()) { await runner.tick(); if (!leaving) await Promise.race([left, new Promise(r => setTimeout(r, every).unref())]); }
      if (!leaving) await api.flush();
    } finally { lease.done(); }
  }
  return {
    /** Starts if nothing else is using the app. Never two at once, even if the last one is still finishing a draft. */
    async start() { if (busy || stopped || !await ready()) return; busy = work().catch(e => console.error('Background:', e.message)).finally(() => { busy = null; }); return busy; },
    stop() { stopped = true; },
  };
}
