// floors.js: one view fills the container, the overview fits them all, and a click picks a view
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {element} from './_dom.mjs';

const src = readFileSync(new URL('../../ui_base/assets/floors.js', import.meta.url), 'utf8');
let observed = 0;
globalThis.ResizeObserver = class { observe() { observed++; } disconnect() { observed--; } };
const {placeFloors, makeFloors} = new Function(`${src}; return {placeFloors, makeFloors};`)();

const plain = placeFloors({count: 3, current: 1, width: 1000, height: 600, overview: false});
assert.deepEqual(plain.items.map(i => i.y), [-600, 0, 600]);

for (const count of [1, 3, 12]) {
  const {scale, items} = placeFloors({count, current: 0, width: 1280, height: 665, overview: true});
  assert.ok(scale > 0 && scale <= 0.3);
  assert.ok(items[0].y >= 0, 'the first view starts inside');
  assert.ok(items.at(-1).y + 665 * scale <= 665, 'the last view ends inside');
  items.slice(1).forEach((item, i) => assert.ok(item.y >= items[i].y + 665 * scale, 'no overlap'));
}

const box = element();
box.clientWidth = 1000; box.clientHeight = 600;
const views = [element(), element()];
views.forEach(view => { view.style.setProperty = (k, v) => { view.style[k] = v; }; box.appendChild(view); });
const picks = [];
const floors = makeFloors(box, {onPick: i => picks.push(i)});
floors.show(1);
assert.deepEqual(views.map(v => v.inert), [true, false]);
box.fire('click', {target: views[0]});
assert.deepEqual(picks, [], 'a click means nothing to it outside the overview');
floors.setOverview(true);
assert.deepEqual(views.map(v => v.inert), [false, false]);
box.fire('click', {target: views[0]});
assert.deepEqual(picks, [0]);
floors.show(9);
assert.ok(views[1].classList.contains('floor-current'), 'an index past the end is the last view');
floors.destroy();
assert.equal(observed, 0);
assert.equal(box.listenerCount('click'), 0);
