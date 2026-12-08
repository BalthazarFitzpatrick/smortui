// tiles that halve: each new tile splits the focused one, side by side then stacked, alternating
// with depth. one split tree, keyboard driven, no drag handles
//
// OWNS NO PERSISTENCE. the host decides what goes in each tile and whether a layout is saved;
// `snapshot()` and `restore()` hand the tree over as plain data

// the layout math, apart from the dom so it can be tested and reused
// a node is {id} for a tile or {split: 'row'|'column', ratio, a, b} for a split
function makeTileTree({minRatio = 0.15} = {}) {
  let root = null;
  let focused = null;
  let zoomed = null;

  function leaves(node = root, out = []) {
    if (!node) return out;
    if (node.id !== undefined) out.push(node.id);
    else { leaves(node.a, out); leaves(node.b, out); }
    return out;
  }

  // the chain of splits from the root down to a tile, each with the side the tile is on
  function path(id, node = root, trail = []) {
    if (!node) return null;
    if (node.id !== undefined) return node.id === id ? trail : null;
    return path(id, node.a, [...trail, {node, side: 'a'}])
      || path(id, node.b, [...trail, {node, side: 'b'}]);
  }

  function replace(target, next) {
    if (root === target) { root = next; return; }
    const walk = (node) => {
      if (!node || node.id !== undefined) return false;
      if (node.a === target) { node.a = next; return true; }
      if (node.b === target) { node.b = next; return true; }
      return walk(node.a) || walk(node.b);
    };
    walk(root);
  }

  function leafNode(id) {
    const trail = path(id);
    if (!trail) return null;
    if (!trail.length) return root;
    const last = trail[trail.length - 1];
    return last.node[last.side];
  }

  function add(id) {
    if (leaves().includes(id)) throw new Error(`tile ${id} already exists`);
    if (!root) { root = {id}; focused = id; return; }
    const host = leafNode(focused) || leafNode(leaves().at(-1));
    const depth = path(host.id).length;
    // even depth splits side by side, odd depth stacks: the "next one takes half" spiral
    replace(host, {split: depth % 2 === 0 ? 'row' : 'column', ratio: 0.5, a: host, b: {id}});
    focused = id;
    zoomed = null;
  }

  function remove(id) {
    const trail = path(id);
    if (!trail) return;
    if (!trail.length) { root = null; focused = null; zoomed = null; return; }
    const {node, side} = trail[trail.length - 1];
    const sibling = side === 'a' ? node.b : node.a;
    replace(node, sibling);
    if (zoomed === id) zoomed = null;
    if (focused === id) focused = leaves(sibling)[0];
  }

  // fractions of the area, 0..1, so the host can place tiles in any unit
  function rects() {
    const out = new Map();
    if (zoomed !== null) { out.set(zoomed, {x: 0, y: 0, w: 1, h: 1}); return out; }
    const place = (node, x, y, w, h) => {
      if (!node) return;
      if (node.id !== undefined) { out.set(node.id, {x, y, w, h}); return; }
      if (node.split === 'row') {
        place(node.a, x, y, w * node.ratio, h);
        place(node.b, x + w * node.ratio, y, w * (1 - node.ratio), h);
      } else {
        place(node.a, x, y, w, h * node.ratio);
        place(node.b, x, y + h * node.ratio, w, h * (1 - node.ratio));
      }
    };
    place(root, 0, 0, 1, 1);
    return out;
  }

  // the nearest tile whose edge faces the focused one in that direction and overlaps it across
  function neighbour(dir) {
    if (zoomed !== null) return null;
    const all = rects();
    const from = all.get(focused);
    if (!from) return null;
    const eps = 1e-6;
    let best = null, bestGap = Infinity;
    for (const [id, r] of all) {
      if (id === focused) continue;
      const across = dir === 'left' || dir === 'right'
        ? Math.min(from.y + from.h, r.y + r.h) - Math.max(from.y, r.y)
        : Math.min(from.x + from.w, r.x + r.w) - Math.max(from.x, r.x);
      if (across <= eps) continue;
      const gap = {
        left: from.x - (r.x + r.w), right: r.x - (from.x + from.w),
        up: from.y - (r.y + r.h), down: r.y - (from.y + from.h),
      }[dir];
      if (gap < -eps || gap >= bestGap) continue;
      best = id; bestGap = gap;
    }
    return best;
  }

  function focus(dirOrId) {
    const next = ['left', 'right', 'up', 'down'].includes(dirOrId) ? neighbour(dirOrId) : dirOrId;
    if (next === null || next === undefined || !leaves().includes(next)) return false;
    focused = next;
    return true;
  }

  // swaps the focused tile with its neighbour; focus travels with the tile
  function move(dir) {
    const other = neighbour(dir);
    if (other === null) return false;
    const a = leafNode(focused), b = leafNode(other);
    [a.id, b.id] = [b.id, a.id];
    return true;
  }

  // grows the focused tile against its nearest split; a negative step shrinks it
  function resize(step) {
    const trail = path(focused);
    if (!trail || !trail.length) return false;
    const {node, side} = trail[trail.length - 1];
    const ratio = node.ratio + (side === 'a' ? step : -step);
    node.ratio = Math.min(1 - minRatio, Math.max(minRatio, ratio));
    return true;
  }

  function even(node = root) {
    if (!node || node.id !== undefined) return;
    node.ratio = 0.5;
    even(node.a); even(node.b);
  }

  function zoom() {
    zoomed = zoomed === null ? focused : null;
    return zoomed !== null;
  }

  // the nth tile in reading order, 1-based like the keys that call it
  function jump(n) { return focus(leaves()[n - 1]); }

  const snapshot = () => ({root: structuredClone(root), focused, zoomed});
  function restore(state) {
    root = state && state.root ? structuredClone(state.root) : null;
    focused = state ? state.focused : null;
    zoomed = state ? state.zoomed : null;
  }

  return {
    add, remove, rects, focus, move, resize, even, zoom, jump, snapshot, restore,
    leaves: () => leaves(),
    focused: () => focused,
    zoomed: () => zoomed,
  };
}

// the tree mounted on a container. tiles are host elements placed by percent; the keys sit behind
// one prefix chord so a tile's own content keeps every other key
//
// prefix     {code, ctrl, alt, meta, shift} - the chord that arms the next key
// step       how much one grow or shrink moves a split
// onFocus    (id) after focus moves; the host puts keyboard focus inside the tile
// onClose    (id) when the close key asks for a tile; the host calls remove() once it agrees
// onAdd      () when the new key asks for a tile; the host builds one and calls add()
function makeTiles(container, {
  prefix = {code: 'Semicolon', ctrl: true},
  step = 0.05,
  onFocus = () => {},
  onClose = () => {},
  onAdd = () => {},
  onChange = () => {},
} = {}) {
  const tree = makeTileTree();
  const elements = new Map();
  let armed = false;
  container.classList.add('tiles');

  function render() {
    const rects = tree.rects();
    for (const [id, el] of elements) {
      const r = rects.get(id);
      el.hidden = !r;
      el.classList.toggle('tile-focused', id === tree.focused());
      if (!r) continue;
      el.style.left = `${r.x * 100}%`;
      el.style.top = `${r.y * 100}%`;
      el.style.width = `${r.w * 100}%`;
      el.style.height = `${r.h * 100}%`;
    }
    onChange(tree.snapshot());
  }

  function add(id, el) {
    tree.add(id);
    el.classList.add('tile');
    el.dataset.tile = String(id);
    elements.set(id, el);
    container.appendChild(el);
    render();
    onFocus(id);
  }

  function remove(id) {
    const el = elements.get(id);
    if (el) el.remove();
    elements.delete(id);
    tree.remove(id);
    render();
    if (tree.focused() !== null) onFocus(tree.focused());
  }

  function focus(dirOrId) {
    if (tree.focus(dirOrId)) { render(); onFocus(tree.focused()); }
  }

  const DIRS = {ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down'};

  const isPrefix = (e) => e.code === prefix.code && !!e.ctrlKey === !!prefix.ctrl
    && !!e.altKey === !!prefix.alt && !!e.metaKey === !!prefix.meta
    && !!e.shiftKey === !!prefix.shift;

  // one key after the prefix; codes, never key, so a keyboard layout cannot move them
  function command(e) {
    const dir = DIRS[e.code];
    if (dir && e.shiftKey) { if (tree.move(dir)) render(); return true; }
    if (dir) { focus(dir); return true; }
    if (/^Digit[1-9]$/.test(e.code)) { focus(tree.leaves()[Number(e.code.slice(5)) - 1]); return true; }
    switch (e.code) {
      case 'KeyN': onAdd(); return true;
      case 'KeyX': if (tree.focused() !== null) onClose(tree.focused()); return true;
      case 'KeyZ': tree.zoom(); render(); return true;
      case 'Equal': if (e.shiftKey) { tree.resize(step); } else { tree.even(); } render(); return true;
      case 'NumpadAdd': tree.resize(step); render(); return true;
      case 'Minus': case 'NumpadSubtract': tree.resize(-step); render(); return true;
      default: return false;
    }
  }

  // capture phase, so the chord is seen before a tile's own content swallows it
  function onKey(e) {
    if (!armed) {
      if (!isPrefix(e)) return;
      armed = true;
      container.classList.add('tiles-armed');
    } else if (['Control', 'Alt', 'Meta', 'Shift'].some((k) => e.code.startsWith(k))) {
      return;
    } else {
      armed = false;
      container.classList.remove('tiles-armed');
      command(e);
    }
    e.preventDefault();
    e.stopPropagation();
  }
  document.addEventListener('keydown', onKey, true);

  return {
    el: container,
    tree,
    add,
    remove,
    focus,
    render,
    armed: () => armed,
    restore(state) { tree.restore(state); render(); },
    destroy() { document.removeEventListener('keydown', onKey, true); },
  };
}
