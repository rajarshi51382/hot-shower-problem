// Shared state: { lossPct, tempC, kBlockPct, mechanism }
export function createStore(initial) {
  let state = Object.freeze({ ...initial });
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      const next = { ...state, ...patch };
      if (Object.keys(next).every((k) => Object.is(next[k], state[k]))) return;
      state = Object.freeze(next);
      // One component failing to redraw must not stop the others from hearing the change.
      for (const fn of [...subs]) { try { fn(state); } catch (err) { console.error(err); } }
    },
    // Calls fn on every change (not immediately). Returns an unsubscribe function.
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
