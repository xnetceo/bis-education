import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampZoom,
  stepZoom,
  computePanScrollTarget,
  computePinchZoom,
  hitTestStroke,
  eraseStrokesAtPoint,
  type ReaderStroke,
} from './readerInteractionUtils';

test('clampZoom and stepZoom snap cleanly from 100% to 175% and respect 50%-250% bounds', () => {
  assert.equal(clampZoom(10), 50);
  assert.equal(clampZoom(400), 250);
  assert.equal(clampZoom(175), 175);
  assert.equal(clampZoom(Number.NaN), 100);

  let z = 100;
  z = stepZoom(z, 1);
  assert.equal(z, 125);
  z = stepZoom(z, 1);
  assert.equal(z, 150);
  z = stepZoom(z, 1);
  assert.equal(z, 175);
  assert.equal(stepZoom(250, 1), 250);
  assert.equal(stepZoom(50, -1), 50);
  assert.equal(stepZoom(112, -1), 100);
});

test('computePanScrollTarget moves scroll opposite to pointer drag direction and clamps at 0', () => {
  // Dragging pointer left (-120px) and up (-80px) scrolls viewport right (+120px) and down (+80px)
  const moved = computePanScrollTarget({
    startScrollLeft: 200,
    startScrollTop: 150,
    startX: 500,
    startY: 400,
    currentX: 380,
    currentY: 320,
  });
  assert.deepEqual(moved, { scrollLeft: 320, scrollTop: 230 });

  // Dragging right/down beyond origin clamps cleanly at 0
  const clamped = computePanScrollTarget({
    startScrollLeft: 40,
    startScrollTop: 30,
    startX: 100,
    startY: 100,
    currentX: 300,
    currentY: 250,
  });
  assert.deepEqual(clamped, { scrollLeft: 0, scrollTop: 0 });
});

test('computePinchZoom scales smoothly and clamps within bounds', () => {
  assert.equal(computePinchZoom(100, 100, 175), 175);
  assert.equal(computePinchZoom(100, 100, 30), 50);
  assert.equal(computePinchZoom(200, 100, 200), 250);
  assert.equal(computePinchZoom(125, 0, 100), 125);
});

test('hitTestStroke and eraseStrokesAtPoint accurately erase intersected strokes only', () => {
  const strokeA: ReaderStroke = {
    tool: 'pen',
    color: '#EF4444',
    width: 4,
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.4, y: 0.2 },
    ],
  };
  const strokeB: ReaderStroke = {
    tool: 'highlighter',
    color: '#FACC15',
    width: 24,
    points: [
      { x: 0.6, y: 0.8 },
      { x: 0.9, y: 0.8 },
    ],
  };

  assert.equal(hitTestStroke(strokeA, 0.25, 0.21, 0.025), true);
  assert.equal(hitTestStroke(strokeA, 0.25, 0.4, 0.025), false);

  const res = eraseStrokesAtPoint([strokeA, strokeB], 0.25, 0.2, 0.025);
  assert.equal(res.removedCount, 1);
  assert.equal(res.nextStrokes.length, 1);
  assert.equal(res.nextStrokes[0].tool, 'highlighter');
});
