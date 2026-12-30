// the column stack.js draws from pile.js: which rows are whole, which are in a pile, that a draw
// with nothing new is skipped, and that the shade is darkest at a corner
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

import {installDom, element} from './_dom.mjs';

installDom();
const read = name => readFileSync(new URL(`../../ui_base/assets/${name}`, import.meta.url), 'utf8');
const {makeStack, shadeAlpha} = new Function(`${read('pile.js')}\n${read('stack.js')}; return {makeStack, shadeAlpha};`)();

const items = n => Array.from({length: n}, (_, i) => ({id: `i${i}`, text: `row ${i}`}));
let faces = 0, clicked = null;
const rows = element('div', {clientWidth: 200});
const stack = makeStack(rows, {
  face: item => { faces++; return element('button', {textContent: item.text}); },
  sign: item => item.text, label: item => item.text, onPile: (side, held) => { clicked = [side, held.length]; },
});
const shown = () => rows.children.map(el => el.dataset.side ? `${el.dataset.side} ${el._items.length}` : el.dataset.id);

// ---- spread: two rows of 230 and one gap fit in 470
assert.ok(stack.draw({items: items(2), height: 470}));
assert.equal(stack.regime(), 1);
assert.deepEqual(shown(), ['i0', 'i1']);
assert.equal(rows.children[1].style.marginTop, '');
assert.equal(rows.children[1].style.height, '230px');

// ---- the same again is skipped, a changed face is not
faces = 0;
assert.ok(!stack.draw({items: items(2), height: 470}));
assert.equal(faces, 0);
assert.ok(stack.draw({items: [{id: 'i0', text: 'new'}, items(2)[1]], height: 470}));

// ---- overlapping: the covered row keeps its height and shows 60 of itself
stack.draw({items: items(3), height: 530});
assert.equal(stack.regime(), 2);
assert.equal(rows.children[1].style.height, '230px');
assert.equal(rows.children[1].style.marginTop, '-180px');

// ---- piles: every item is somewhere, and the focused one is always a whole row
for (const focus of [0, 7, 19, 3]) {
  stack.draw({items: items(20), focus, height: 800});
  assert.equal(stack.regime(), 3);
  assert.ok(shown().includes(`i${focus}`), `row ${focus} is drawn`);
  const held = rows.children.reduce((n, el) => n + (el._items ? el._items.length : 1), 0);
  assert.equal(held, 20);
}
const pile = rows.children.find(el => el._items);
pile.fire('click');
assert.deepEqual(clicked, [pile.dataset.side, pile._items.length]);

// ---- open: all of them, whole, scrolling
stack.draw({items: items(20), height: 800, open: true});
assert.equal(shown().length, 20);
assert.ok(rows.classList.contains('stack-scrolls'));
assert.equal(stack.regime(), 3, 'it still says what the room asks for');

// ---- no room yet, nothing drawn
assert.ok(!stack.draw({items: items(1), height: 0}));

// ---- the shade: nothing inside, darkest at a corner, gone further out
assert.equal(shadeAlpha(10, 10, 200, 230), 0);
assert.ok(shadeAlpha(-4, 0, 200, 230) > shadeAlpha(-4, 115, 200, 230));
assert.equal(shadeAlpha(-40, 115, 200, 230), 0);

console.log('stack: ok');
