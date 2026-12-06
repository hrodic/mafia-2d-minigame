// Optional runtime counters for performance work. Disabled by default so the
// production simulation pays only a boolean check. The long-sim harness turns
// them on to report A* calls, LOS hits, explored nodes and collision volume.

const counters = Object.create(null);
const timings = Object.create(null);
const timerStarts = Object.create(null);

function now() {
  return typeof performance !== 'undefined' && performance.now
    ? performance.now()
    : Date.now();
}

export const perf = {
  enabled: false,

  reset() {
    for (const key in counters) delete counters[key];
    for (const key in timings) delete timings[key];
    for (const key in timerStarts) delete timerStarts[key];
  },

  inc(name) {
    if (!this.enabled) return;
    counters[name] = (counters[name] || 0) + 1;
  },

  add(name, amount) {
    if (!this.enabled) return;
    counters[name] = (counters[name] || 0) + amount;
  },

  /** Start an accumulated millisecond timer. No-op when perf is disabled. */
  start(name) {
    if (!this.enabled) return;
    timerStarts[name] = now();
  },

  /** Stop a timer started with `start` and add its elapsed time. */
  end(name) {
    if (!this.enabled) return;
    const started = timerStarts[name];
    if (started === undefined) return;
    timings[name] = (timings[name] || 0) + (now() - started);
    delete timerStarts[name];
  },

  snapshot() {
    const out = { ...counters };
    for (const key in timings) {
      out[`ms_${key}`] = Math.round(timings[key] * 10) / 10;
    }
    return out;
  },
};
