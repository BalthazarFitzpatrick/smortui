// the halve layout: the second tile splits the first side by side, the third stacks inside the
// focused half; focus, move, resize, zoom and even through the prefix chord, against the dom stub
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

import {installDom, element} from './_dom.mjs';

const {document} = installDom();

const target = process.argv[2] || new URL('../../ui_base/assets/tile.js', import.meta.url);
const src = readFileSync(target, 'utf8');
const {makeTileTree, makeTiles} = new Function(`${src}; return {makeTileTree, makeTiles};`)();

const near = (a, b) => Math.abs(a - b) < 1e-9;
const rect = (tree, id) => tree.rects().get(id);

// ---- halve: 1 fills, 2 takes the right half, 3 takes the bottom of 2
const tree = makeTileTree();
tree.add(1);
assert.deepEqual(rect(tree, 1), {x: 0, y: 0, w: 1, h: 1});
tree.add(2);
assert.deepEqual(rect(tree, 1), {x: 0, y: 0, w: 0.5, h: 1});
assert.deepEqual(rect(tree, 2), {x: 0.5, y: 0, w: 0.5, h: 1});
tree.add(3);
assert.deepEqual(rect(tree, 2), {x: 0.5, y: 0, w: 0.5, h: 0.5});
assert.deepEqual(rect(tree, 3), {x: 0.5, y: 0.5, w: 0.5, h: 0.5});
assert.equal(tree.focused(), 3, 'a new tile takes focus');
assert.throws(() => tree.add(3), /already exists/);

// ---- direction focus picks the facing neighbour
assert.ok(tree.focus('up'));
assert.equal(tree.focused(), 2);
assert.ok(tree.focus('left'));
assert.equal(tree.focused(), 1);
assert.ok(!tree.focus('left'), 'nothing to the left of the leftmost tile');
assert.ok(tree.jump(3));
assert.equal(tree.focused(), 3);

// ---- move swaps the tile with its neighbour, focus travels with it
assert.ok(tree.move('left'));
assert.equal(tree.focused(), 3);
assert.deepEqual(rect(tree, 3), {x: 0, y: 0, w: 0.5, h: 1});
assert.deepEqual(rect(tree, 1), {x: 0.5, y: 0.5, w: 0.5, h: 0.5});

// ---- resize grows the focused side and clamps; even resets every split
tree.resize(0.1);
assert.ok(near(rect(tree, 3).w, 0.6));
for (let i = 0; i < 20; i++) tree.resize(0.1);
assert.ok(near(rect(tree, 3).w, 0.85), 'a tile never squeezes its neighbour below the minimum');
tree.even();
assert.ok(near(rect(tree, 3).w, 0.5));

// ---- zoom shows only the focused tile, and toggles back
assert.ok(tree.zoom());
assert.deepEqual([...tree.rects().keys()], [3]);
assert.ok(!tree.zoom());
assert.equal(tree.rects().size, 3);

// ---- remove hands the space to the sibling and focus to it
tree.focus(2);
tree.remove(2);
assert.deepEqual(rect(tree, 1), {x: 0.5, y: 0, w: 0.5, h: 1});
assert.equal(tree.focused(), 1);
tree.remove(3);
tree.remove(1);
assert.equal(tree.rects().size, 0);
assert.equal(tree.focused(), null);

// ---- snapshot and restore round-trip
const saved = makeTileTree();
['a', 'b', 'c'].forEach((id) => saved.add(id));
const copy = makeTileTree();
copy.restore(saved.snapshot());
assert.deepEqual([...copy.rects()], [...saved.rects()]);

// ---- makeTiles: keys only act after the prefix chord, and typing elsewhere passes through
const area = element('div');
const focusedIds = [];
let added = 0, closed = null;
const tiles = makeTiles(area, {
  onFocus: (id) => focusedIds.push(id),
  onAdd: () => { added++; },
  onClose: (id) => { closed = id; },
});
['s1', 's2', 's3'].forEach((id) => tiles.add(id, element('div')));
assert.equal(area.children.length, 3);
assert.equal(area.children[1].style.left, '50%');

// the stub copies the event, so what the handler did is recorded through closures
const key = (code, mods = {}) => {
  const seen = {prevented: false, stopped: false};
  document.fire('keydown', {code, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false,
    ...mods, stopPropagation() { seen.stopped = true; }, preventDefault() { seen.prevented = true; }});
  return seen;
};

const plain = key('KeyZ');
assert.ok(!plain.prevented, 'without the prefix a key belongs to the tile');
assert.equal(tiles.tree.zoomed(), null);

const chord = key('Semicolon', {ctrlKey: true});
assert.ok(chord.prevented && tiles.armed());
key('ControlLeft', {ctrlKey: true});
assert.ok(tiles.armed(), 'a bare modifier keeps the prefix armed');
const zoomKey = key('KeyZ');
assert.ok(zoomKey.prevented && !tiles.armed());
assert.equal(tiles.tree.zoomed(), 's3');
assert.ok(area.children[0].hidden, 'tiles outside the zoom are hidden');

key('Semicolon', {ctrlKey: true}); key('KeyZ');
key('Semicolon', {ctrlKey: true}); key('ArrowUp');
assert.equal(focusedIds.at(-1), 's2');
key('Semicolon', {ctrlKey: true}); key('Equal', {shiftKey: true});
assert.ok(near(tiles.tree.rects().get('s2').h, 0.55));
key('Semicolon', {ctrlKey: true}); key('Equal');
assert.ok(near(tiles.tree.rects().get('s2').h, 0.5));
key('Semicolon', {ctrlKey: true}); key('KeyN');
assert.equal(added, 1);
key('Semicolon', {ctrlKey: true}); key('KeyX');
assert.equal(closed, 's2', 'close asks the host; the host removes');
tiles.remove('s2');
assert.equal(area.children.length, 2);

tiles.destroy();
key('Semicolon', {ctrlKey: true});
assert.ok(!tiles.armed(), 'destroy removes the key listener');

console.log('tile: ok');
