// a column of rows that never shrinks its rows: spread while they fit, overlapping when they do
// not, and between two piles once even that is too tall. pile.js holds the geometry and the frames,
// this file draws them. load pile.js first
//
// OWNS NO DATA AND NO FOCUS. the host builds each row, says which one is focused and how much room
// there is, and focuses the element itself after a draw, since a draw replaces the rows

// ---- the shadow: a pixel field, because a css box-shadow cannot be darker at a corner than along
// a side. it is a child of its row, so it follows every slide, lift and resize ------------------
const SHADE = {strength: 0.83, core: 1.5, side: 10.5, sideStrength: 0.58, corner: 21, creep: 87, soft: 1.6};

// pure: a point relative to a w x h box -> 0..255. a corner reaches further and stays darker
function shadeAlpha(x, y, w, h) {
  const dx = x < 0 ? -x : Math.max(x - w, 0), dy = y < 0 ? -y : Math.max(y - h, 0);
  if (!dx && !dy) return 0;
  const fall = (d, span) => d <= SHADE.core ? 1 : Math.max(0, 1 - (d - SHADE.core) / span) ** SHADE.soft;
  if (dx && dy) return Math.round(255 * SHADE.strength * fall(Math.hypot(dx, dy), SHADE.corner));
  const along = dx ? Math.min(y, h - y) : Math.min(x, w - x);
  const near = Math.max(0, 1 - along / SHADE.creep); // 1 at a corner, 0 once past its creep
  const span = SHADE.side + (SHADE.corner - SHADE.side) * near;
  const strength = SHADE.sideStrength + (1 - SHADE.sideStrength) * near;
  return Math.round(255 * SHADE.strength * strength * fall(dx || dy, span));
}

// the pixels of the last few sizes. a resize passes through many, so old ones are let go
const shades = new Map();
function shadeImage(ctx, w, h, pad) {
  const key = `${w}x${h}`;
  if (shades.has(key)) return shades.get(key);
  const image = ctx.createImageData(w + 2 * pad, h + 2 * pad);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      image.data[(y * image.width + x) * 4 + 3] = shadeAlpha(x - pad, y - pad, w, h);
    }
  }
  if (shades.size >= 12) shades.delete(shades.keys().next().value);
  shades.set(key, image);
  return image;
}

function addShade(row) {
  const w = Math.round(row.offsetWidth), h = Math.round(row.offsetHeight);
  const pad = Math.ceil(SHADE.corner + SHADE.core) + 3;
  const canvas = document.createElement('canvas');
  const ctx = w && h && canvas.getContext?.('2d');
  if (!ctx) return;
  canvas.className = 'stack-shade';
  canvas.width = w + 2 * pad;
  canvas.height = h + 2 * pad;
  ctx.putImageData(shadeImage(ctx, w, h, pad), 0, 0);
  // an absolute child sits against the padding box, so the border is stepped back out
  canvas.style.top = `${-pad - (row.clientTop || 0)}px`;
  canvas.style.left = `${-pad - (row.clientLeft || 0)}px`;
  row.appendChild(canvas);
}

// rows     the element that holds the rows; it gets `.stack-rows`
// face     item -> a new element for its row. items carry a unique string `id`
// sign     item -> a string that changes whenever its face would. a draw with nothing new is skipped
// edge     item -> the css colour of its edge inside a pile
// label    item -> the text on top of a pile
// count    items -> the text of a pile's count
// onPile   (side, items) after a click on a pile
// onRest   () once the motion of a draw is over, for a host that anchors something to a row
function makeStack(rows, {
  face, sign = item => item.id, edge = () => 'var(--pile-edge)', label = () => '',
  count = items => String(items.length), onPile = () => {}, onRest = () => {},
}) {
  rows.classList.add('stack-rows');
  let start = 0, anchor = 'top', drawn = null, regime = 1, roles = new Map(), run = 0;

  const isPile = el => el.classList.contains('card-pile');
  const isGhost = el => el.classList.contains('row-ghost');
  const keyOf = el => isPile(el) ? `pile-${el.dataset.side}` : `row-${el.dataset.id}`;
  const measure = () => new Map([...rows.children].filter(el => !isGhost(el))
    .map(el => [keyOf(el), {el, rect: el.getBoundingClientRect()}]));

  function pileLayer(item, top) {
    const {dx, dy, rot} = pileLayerJitter(item.id);
    const layer = document.createElement('div');
    layer.className = top ? 'card-pile-layer card-pile-top' : 'card-pile-layer';
    layer.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) rotate(${rot.toFixed(2)}deg)`;
    layer.style.borderColor = edge(item);
    if (!top) return layer;
    const title = document.createElement('div');
    title.className = 'card-title';
    title.textContent = label(item);
    layer.appendChild(title);
    return layer;
  }

  function setCount(pile, items, pop) {
    const box = pile.querySelector('.card-pile-count');
    [...box.children].forEach(old => old.remove());
    if (!items.length) return; // a pile that is forming has no count until its first row is in
    const text = document.createElement('span');
    text.textContent = count(items);
    box.appendChild(text);
    if (pop) text.animate?.([{scale: '1.35'}, {scale: '1'}], {duration: 2 * PILE_SETTLE_MS, easing: 'ease-out'});
  }

  function pileRow(items, side) {
    const el = document.createElement('div');
    el.className = 'card-pile';
    el.dataset.side = side;
    el.style.height = `${PILE}px`;
    // back to front, so what went on last is the one on top
    pileByRecency(items, side).slice(0, MAX_PILE_LAYERS).reverse()
      .forEach((item, i, all) => el.appendChild(pileLayer(item, i === all.length - 1)));
    const box = document.createElement('div');
    box.className = 'card-pile-count';
    el.appendChild(box);
    el._items = items;
    setCount(el, items);
    el.addEventListener('click', () => onPile(side, items));
    return el;
  }

  // ---- motion: every row is replayed from where it was drawn last to where it is drawn now

  // a row on its way out, lifted out of the flow and left where it was. it can take no focus
  function ghostOf({el, rect}) {
    const base = rows.getBoundingClientRect();
    el.classList.remove('row-enter');
    el.classList.add('row-ghost');
    el.setAttribute('aria-hidden', 'true');
    el.tabIndex = -1;
    // a host that looks its rows up by a data attribute must not find the one that is leaving
    Object.keys(el.dataset).forEach(name => { if (name !== 'side') delete el.dataset[name]; });
    Object.assign(el.style, {
      position: 'absolute', margin: '0',
      left: `${rect.left - base.left}px`, top: `${rect.top - base.top + (rows.scrollTop || 0)}px`,
      width: `${rect.width}px`, height: `${rect.height}px`,
    });
    return el;
  }

  const over = (anim, then) => { anim.onfinish = anim.oncancel = then; };

  function replay(before, prior) {
    const plan = planPileMotion(prior, roles), now = measure(), drawnOff = new Map();
    const timing = {duration: plan.duration, easing: plan.easing};
    const above = el => el.dataset.side === 'above';
    now.forEach(({el, rect}, key) => {
      const was = before.get(key), pile = isPile(el);
      if (was && movesAtAll(flipDelta(was.rect, rect))) {
        el.animate(pile ? [flipFrame(flipDelta(was.rect, rect)), REST_FRAME] : cardFlipFrames(was.rect, rect), timing);
      }
      if (pile) {
        const landing = plan.piles.get(key)?.landing.length;
        if (!was) el.animate(landing ? PILE_HANDOVER_IN : [GROW_FRAME, REST_FRAME], timing);
        if (landing) {
          // the count only changes once the row is all the way in
          setCount(el, was?.el._items || []);
          setTimeout(() => setCount(el, el._items, true), PILE_MOTION_MS);
        }
        return;
      }
      if (was) return;
      const from = before.get(prior.get(el.dataset.id));
      if (!from) { el.classList.add('row-enter'); return; }
      // drawn off a pile: it grows out of the edge that faces it, under that pile
      const {open, folded} = foldFrames(rect, above(from.el));
      const source = now.get(keyOf(from.el))?.el;
      el.style.zIndex = '1';
      if (source) source.style.zIndex = '2';
      over(el.animate([folded, open], timing), () => { el.style.zIndex = ''; if (source) source.style.zIndex = ''; });
      drawnOff.set(keyOf(from.el), el);
    });
    before.forEach((was, key) => {
      if (now.has(key)) return;
      if (isPile(was.el)) {
        const row = drawnOff.get(key), ghost = ghostOf(was);
        ghost.style.zIndex = row ? '2' : '-1';
        rows.appendChild(ghost);
        over(ghost.animate(row ? PILE_HANDOVER_OUT : [REST_FRAME, GROW_FRAME], {...timing, fill: 'forwards'}), () => ghost.remove());
        return;
      }
      const pile = now.get(roles.get(was.el.dataset.id))?.el;
      if (!pile) return;
      // eaten at the pile's own edge: over the rows that move into its room, under the pile
      const {open, folded} = foldFrames(was.rect, above(pile)), ghost = ghostOf(was);
      ghost.style.zIndex = '1';
      pile.style.zIndex = '2';
      rows.appendChild(ghost);
      over(ghost.animate([open, folded], {...timing, fill: 'forwards'}), () => { pile.style.zIndex = ''; ghost.remove(); });
    });
    const mine = ++run;
    setTimeout(() => { if (mine === run) onRest(); }, timing.duration + 20);
  }

  // focus is an index or null, height the room in px. open shows every row spread out and scrolls.
  // returns whether anything was redrawn
  function draw({items, focus = null, height, open = false, animate = true}) {
    const width = rows.clientWidth;
    if (!width || !(height > 0)) return false;
    const next = JSON.stringify([items.map(item => [item.id, sign(item)]), focus, width, height, open]);
    if (next === drawn) return false;
    drawn = next;
    const before = measure(), prior = roles;
    const moves = animate && before.size > 0 && typeof rows.animate === 'function'
      && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const scrolled = rows.scrollTop;
    const natural = computeColumnFit(items.length, height, CARD_GAP, width);
    regime = natural.regime;
    const spread = open || regime === 1;
    const fit = spread ? {...natural, regime: 1, n: items.length, piles: false} : natural;
    const layout = computeColumnLayout(items, focus, start, anchor, fit);
    ({start, anchor} = layout);
    roles = new Map();
    const made = layout.rows.map(row => {
      if (row.type === 'pile') {
        row.cards.forEach(item => roles.set(item.id, `pile-${row.side}`));
        return pileRow(row.cards, row.side);
      }
      const el = face(row.card);
      el.classList.add('stack-row');
      el.dataset.id = row.card.id;
      roles.set(row.card.id, 'row');
      el.style.height = `${fit.card}px`;
      // the flex gap still applies under a margin, so each margin takes it back as well
      el.style.marginTop = row.join === 'peek' ? `${-(fit.card - PEEK + CARD_GAP)}px` : row.join === 'flush' ? `${-CARD_GAP}px` : '';
      return el;
    });
    [...rows.children].forEach(el => el.remove());
    rows.append(...made);
    const scrolls = open ? regime > 1 : fit.scrolls;
    rows.classList.toggle('stack-tight', !spread && !scrolls);
    rows.classList.toggle('stack-bottom', !spread && !scrolls && fit.piles && anchor === 'bottom');
    rows.classList.toggle('stack-scrolls', scrolls);
    rows.style.height = spread && !scrolls ? '' : `${height}px`;
    rows.scrollTop = scrolled;
    made.filter(el => !isPile(el)).forEach(addShade);
    if (moves) replay(before, prior);
    return true;
  }

  // regime: 1 it all fits, 2 it overlaps, 3 it needs piles - what the room asks for, open or not
  return {draw, regime: () => regime};
}
