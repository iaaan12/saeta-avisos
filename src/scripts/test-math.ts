import assert from 'node:assert/strict';
import {
  detectStopCrossing,
  determineFreshness,
  getDynamicStopToleranceKm,
  hasAlreadyPassedStop,
  predictCurrentProgressKm
} from '../eta/route-progress.js';

const tolerance = getDynamicStopToleranceKm(20, 30);
assert.ok(tolerance >= 0.08 && tolerance <= 0.25);
assert.equal(detectStopCrossing(5.0, 5.3, 5.2, tolerance), true);
assert.equal(detectStopCrossing(5.1, 5.3, 5.2, tolerance), false);
assert.ok(Math.abs(predictCurrentProgressKm(10, 15, 45) - 10.1875) < 0.0001);
assert.equal(determineFreshness(15, 30), 'fresh');
assert.equal(determineFreshness(45, 30), 'slightly_stale');
assert.equal(determineFreshness(80, 30), 'stale');
assert.equal(determineFreshness(120, 30), 'very_stale');
assert.equal(hasAlreadyPassedStop(8.4, 8.5, 0.15), false);
assert.equal(hasAlreadyPassedStop(8.8, 8.5, 0.15), true);
console.log(JSON.stringify({ ok: true, assertions: 10 }));
