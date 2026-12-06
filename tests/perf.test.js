// Perf counter tests: counters and timing are opt-in and reset cleanly.
import { test, assert, assertEqual } from './harness.js';
import { perf } from '../src/core/perf.js';

test('perf: timing counters accumulate only while enabled', () => {
  const wasEnabled = perf.enabled;
  try {
    perf.enabled = true;
    perf.reset();
    perf.start('unit');
    perf.end('unit');
    const snap = perf.snapshot();
    assert(
      Number.isFinite(snap.ms_unit) && snap.ms_unit >= 0,
      `timing should be recorded, got ${snap.ms_unit}`
    );

    perf.reset();
    assertEqual(perf.snapshot().ms_unit, undefined, 'reset clears timings');

    perf.enabled = false;
    perf.start('off');
    perf.end('off');
    assertEqual(perf.snapshot().ms_off, undefined, 'disabled timing stays off');
  } finally {
    perf.enabled = wasEnabled;
    perf.reset();
  }
});
