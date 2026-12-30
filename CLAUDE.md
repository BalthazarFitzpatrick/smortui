# ui_base — reference for an agent

read this before writing any interface code against this package. it is the precise contract; the
`README.md` beside it is prose for a human.

**what this is.** one stylesheet and a dozen plain scripts that a local python tool serves, giving
menus, dropdowns, a tab shell, sliders, pan/zoom, crop alignment, selection, an edge drawer, a floating help box, an
expanding strip, help tips, and the card/fan/pile board layout. no build step, no framework, no npm.
`README.md`'s components table is the one-line-per-file index; this file is the contract per api.

**what this is not.** it has no application logic, no persistence, and no opinion about your data.
every component owns interaction and rendering only. where a component could plausibly save
something, it deliberately does not — the host decides.

---

## serving it

```python
from ui_base import ASSETS, asset_names, content_type, read_asset, UiBaseError

read_asset(name)   -> bytes     # one asset; raises UiBaseError for anything outside ASSETS
asset_names()      -> list[str] # every file you may serve
content_type(name) -> str       # "text/css" / "application/javascript" / octet-stream
ASSETS             -> Path      # the directory itself
```

`read_asset` resolves the path then checks containment, rather than string-matching on `..`. do not
reimplement this check in your handler; call `read_asset` and map `UiBaseError` to a 404.

**serve your own files first, fall back to this package.** that lets a tool override a shared file by
dropping one of the same name beside its own, without editing the package other tools read.

```python
target = (YOUR_UI_DIR / name).resolve()
if YOUR_UI_DIR.resolve() in target.parents and target.is_file():
    data = target.read_bytes()
else:
    data = read_asset(name)  # UiBaseError -> 404
```

set `Content-Type` from `content_type(name)` rather than `mimetypes`, which answers
`text/javascript` on one python and `application/javascript` on another, and send
`Cache-Control: no-store` while developing, or an edit looks like it did nothing.

## loading it in the page

order is load-bearing.

```html
<link rel="stylesheet" href="/ui/base.css">     <!-- first: yours must be able to override it -->
<link rel="stylesheet" href="/ui/your-layout.css">
<script src="/ui/menu.js"></script>
<script src="/ui/shell.js"></script>            <!-- before the script that calls initShell -->
<!-- each of the rest only if you use it: align.js select.js buckets.js expand.js drawer.js
     indicate.js help.js entrytext.js pile.js chart.js segments.js disclosure.js aside.js floors.js stack.js (after pile.js)
     richtext.js -->
```

scripts define globals; there are no modules and no imports. every script is independent of the
others except that `menu.js` must come before anything that opens a `Menu`.

**teardown.** a component that listens on `window` or `document` returns `destroy()`:
`makeAligner`, `makePanZoom`, `makeSelection`, `makeDrawer`, `makeExpander`. a host that rebuilds
the element it mounted on must call it, or every rebuild leaves one more listener behind. a host that
mounts once for the page's life can ignore it. `Menu` cleans up on `close()` and `helpTip`,
`indicateFocus` and `initShell` are page-lifetime singletons by design.

---

## `shell.js`

```js
initShell({onEnter = () => {}, fallback = ''})
activateTab(name)
```

**markup contract.** `initShell` finds elements by class and reads `data-` attributes. get these
wrong and it silently does nothing.

- the bar: `class="nav-bar"` (the `#nav-bar` id still works, from before the class existed)
- every tab button: `class="nav-tab" data-tab="<name>"`
- every panel: `class="tab-panel" data-panel="<name>"`
- a hidden panel gets `class="hidden"`, which `base.css` defines as `display: none !important`

the bar's outer height is `--row-height`, including its frame. tabs subtract twice
`--row-border-width` (default 2px); their 3px underline stays inside that height, active or inactive.
`.strip` and its cells use the same outer-row contract; a wrapping strip grows to contain its rows.

**behaviour.** click and arrow-key navigation (left/right wrap), enter/space activate, `aria-selected`
maintained, and only the active tab sits in the tab order. the active tab is remembered in
`localStorage` under `ui-base:tab`. a remembered tab whose button no longer exists falls through to
`fallback`, which is what makes deleting a tab safe for whoever was last on it.

`onEnter(name)` fires on every activation including the initial one. put per-tab loading there.

## `menu.js`

### `Menu`

```js
new Menu({title = '', sections = [], onDismiss = null, adopt = null, columns = false,
          persistent = false, onConfirm = null})
  .openAt(triggerElement)     // anchored below it
  .openAt({x, y})             // for a right-click
  .close()
```

the panel keeps itself inside the viewport while open, including content growth and window resize.
inner lists scroll while the title and footer stay visible.

one class for every popup: dropdowns, context menus, pickers. `columns: true` lays sections side by
side split by a vertical rule.

**`onDismiss` always fires**, on pick and on cancel alike. this is not optional politeness — a popup
that reports nothing on cancel leaves a stale selection alive, which the next interaction picks up
and applies to the wrong thing.

the class owns anchoring, viewport clamping, one-menu-at-a-time, dismissal on outside click and
escape, and arrow/enter/space keyboard navigation, left/right across columns (see `### menu columns`). **never reimplement any of that at a call site**, and
never add a global dismiss handler that names trigger ids — a shared selector string means every new
menu must be added to it or it closes on its own opening click.

**section kinds.** each section is an object with a `kind`:

| kind | for |
|---|---|
| `list` | rows, with optional `stats`, `on`, `disabled`, and a trailing `action` control |
| `columns` | two or more axes side by side, split by dividers; single or multi per column, chainable |
| `add` | a "+ new" row: a text field plus a button |
| `field` | a single text input |
| `buttons` | a footer row of actions |
| `node` | escape hatch — content you built, placed and styled by the panel |

reach for `node` last. if you find yourself building a list by hand inside a `node`, use `list`.

### menu columns

a `columns` section is a chain of columns, e.g. group > item > level. each column is `{label, items,
multi = true, empty, onPick(item, on, menu), onFocus(item, menu)}`. the host owns every pick and
tells the menu what to show through `menu.refresh(sections)`; the menu owns the cursor and the keys.

**item fields.** `{id, label, on, stats, disabled, state, path, count, unavailable, hint, action}`.

- states of a row: idle; cursor (the one focus look: real dom focus, or hover); picked (`on`, the
  flat cream fill); cursor and picked (both); unavailable. nothing is dimmed by opacity, ever: not
  a child, a pick or a parent.
- `path: true` draws a `>` at the right edge of the row whose children currently show in the next
  column. the host sets it from its own state. at most one per column (the first wins); never drawn
  in the last column. a non-last column keeps an empty one-character slot on every row, so counts
  line up.
- `count: n` draws `n` after the name when `n > 0`: how many chosen complete paths (down to the last
  column) sit below the row. **the host computes it and passes it only when the row's child column is
  multi-select**; under a single-select child column the tally is at most one and says nothing.
  a row reads `name  stats  count  >`, the name taking the free room.
- `unavailable: true` with `hint: 'text'` is "not allowed now, here is why", the look of
  `.segment.unavailable`: dashed border, dim text only, `hint` as the `title`, `aria-disabled="true"`.
  it stays focusable and in the arrow order, and a click or space does nothing. `disabled` is a
  different thing and stays as it was: faded, out of the arrow order.

**keys** (on a column row; a plain `list` row keeps enter and space as a click).

| key | does |
|---|---|
| up / down | move the cursor inside the focused column; down past the last row reaches the footer buttons |
| right | enter the child column on its picked row, else its first row. **picks nothing** |
| left | back to the parent column, on its `path` row, else its picked row, else its first |
| space | toggle the focused row: idle becomes picked, picked becomes idle. in a single-select column picking replaces the previous pick, and space on the picked row unpicks it (`onPick(item, false)`) |
| enter | confirm: calls the menu's `onConfirm(menu)`, then presses the footer button marked `primary: true` if there is one. it never toggles and never closes by itself |
| escape | close this menu only |

**the next column follows the cursor.** a row reports itself to its column's `onFocus(item, menu)`
when the cursor reaches it (once per row, restored focus does not count) and also when it is
picked, whether by space or by pointer, so the host shows the children of the row under the
cursor, or of the parent the child column belongs to when the cursor sits in the child column. the
host decides what to show: the usual rule is that a column lists children only for a picked parent.
`refresh` keeps the cursor on the row it was on.

**unpicking a parent clears the picks below it.** the menu keeps no model of picks: the host's
`onPick(item, false)` on the parent is the notice, and the host drops every pick under it, so a
re-pick starts that parent empty. a host that drops them also stops counting them in `count`.

### `listMenu(title, items, onPick, extra = {})`

the one-liner for the common case: a flat list of choices. use this rather than constructing a
`Menu` with a single `list` section. `extra.onDismiss` goes to the menu; anything else goes onto
the section.

### `dirMenu(title, fetchDir, onPick, {start = '', onDismiss = null})`

a persistent menu that walks a tree. the host supplies `fetchDir(path) -> {path, parent, dirs,
files}` (`parent` null at the root); folder rows drill in, `..` goes up, a file row calls
`onPick(fullPath)` and closes. only the latest navigation may draw, so a slow earlier fetch never
overwrites the folder you have moved on to. filtering what shows is the host's, in `fetchDir`.

### `renderTree(container, items, {itemClass = ''})`

nested rows with expand/collapse, for hierarchical pickers.

### `makeSlider(container, opts)`

```js
makeSlider(container, {
  id, label, min = 0, max = 1, step = 0.01, value = 0.5,
  format = v => v.toFixed(2),
  onChange = null,     // every movement
  onCommit = null,     // release - put expensive work here
  distribution = null, // array of bucket counts, drawn behind the axis
})
```

an axis with ticks rather than a number field, because a threshold is a position in a range.

**pass `distribution` whenever the value is a cut through data.** "no results" and "no results
because your cut sits above every value in the data" look identical until something draws the shape.
each bucket scales to its own peak so a handful of strong responses stays visible against a tall
noise floor.

the readout is painted by the slider itself and does not depend on `onChange` being supplied.

### `makePanZoom(wrap, stage, opts)`

```js
makePanZoom(wrap, stage, {
  onChange = null, maxZoom = 12, minZoom = 0.05, panModifier = 'shift', fit = 'width',
})
  -> {reset(naturalWidth, naturalHeight), apply, zoom(), set(z), destroy()}
```

wheel zoom anchored on the pointer, drag to pan (with the modifier held, or `panModifier: null`
for a plain drag), and `reset(width, height)` to fit **and centre** — resetting the scale without
recentring leaves the picture wherever it was dragged, which reads as a button that half works.
`fit: 'width'` fits the width and never grows past 1:1; `fit: 'contain'` fits both axes and may
grow.

two things it already handles, so do not add them: zooming about a corner walks the target off
screen, and with a modifier held the browser delivers wheel movement as `deltaX`, so reading `deltaY`
alone makes every modified scroll take the zoom-out branch.

## `chart.js`

```js
const chart = timeChart(containerEl, {height, yFormat, xFormat, onHover})
chart.update({
  x: [...],                // shared x values: ISO date strings or numbers, ascending
  series: [{id, label, values: [...], dashed: false, color: 'var(--lichen)', opacity: 0.5}],
  // dashed, color and opacity are optional; null in values breaks the line
  bands: [{id, series: seriesId, lo: [...], hi: [...]}], // shaded area between lo and hi, same length as x
  markers: [{x, label}],   // vertical rule + small label
})
chart.destroy()
chart.nearest(clientX)     // index of the closest x to a pixel position - what drives the hover
```

one svg time-series primitive: a history line, a forecast line (draw it as its own series with
`dashed: true`), an 80% band, and vertical markers for train/val/test splits or the forecast origin.
breaking down by up to a few dimensions is just more entries in `series` — nothing here knows what
a dimension is.

**sizing.** sizes to the container's width and re-renders on a `ResizeObserver`, which is
disconnected in `destroy()`. `height` defaults to the container's own height; give it one
explicitly if the container has none yet (a hidden tab, for instance — same reason `makeSlider`
measures rather than trusts `offsetWidth`).

**a `null` in `values` (or in either half of a band) is a real break**, not a value to interpolate
across — it renders as two separate paths either side of the gap. a series with exactly one
non-null value draws as a point, not an invisible zero-length line. an empty `update()` and an
all-null series both render nothing and throw nothing.

**colour.** optional per-series `color` accepts a css colour string, including `var(--token)`,
for the line, points, legend swatch, tooltip swatch and associated band. non-string values fall
back to the palette. optional `opacity` accepts a finite number from 0 to 1, inclusive, for lines
and points only; axes, bands, legend text and swatches keep their own opacity. invalid or omitted
opacity adds no attribute. omitting both fields preserves the existing output.

default colours are cycled from `base.css`'s own tokens (`--lichen`, `--kingfisher`, `--stone-red-lift`,
`--vanilla`, `--burnt-orange`, `--lichen-deep`), read live via `getComputedStyle` so a theme change
is picked up on the next render — never hardcoded, and never assuming dark. a band is drawn in its
series' colour at low opacity. each token carries a literal fallback for a page that forgot to load
`base.css`.

**axes.** a y axis with 4–6 "nice" ticks (rounded to 1/2/5 × 10^n). the x axis picks week/month/year
formatting from the data's own span when `x` holds dates, and spaces ticks by an approximate pixel
budget rather than by a fixed count, so a narrow panel does not run its labels into each other.
`xFormat`/`yFormat` override the label text; they never touch tick placement.

**hover.** a vertical rule snaps to the nearest x and a small readout lists every visible series'
value there, plus each band's range. `onHover({index, x, values})` fires on move and `onHover(null)`
on the pointer leaving; `chart.nearest(clientX)` is the same lookup exposed directly, which is what
a test drives instead of staging a real mouse event.

**what it deliberately does not do.** no zoom or pan, no legend toggling,
no drawing beyond the series/bands/markers it is given, and no data fetching or
resampling — the host decides what `x` and `series` are before calling `update()`.

## `align.js`

```js
makeAligner({viewport, rect, bounds, target, scale, preview = null, onChange = () => {}})
```

drag an image under a fixed guide, `wasd` for 1px steps, clamped to the crop, with an optional live
preview. `target` is the guide's own drawn width, which need not equal the rect's.

**it owns no persistence.** the host decides where a corrected rect goes. preserve that if you extend
it — it is what makes the component reusable.

---

## `segments.js`

```js
makeSegments({options, value = null, onPick, label = ''})
  // options: [{label, value, disabled, hint, auto}]
  // -> {el, set(value), setLit(value), setDisabled(value, flag), buttons}
```

a segmented control. `el` is `div.segments[role=group][aria-label=label]` holding one
`button.toggle.segment` per option, in order (`buttons`). neighbours overlap by the 2px border so
two lines meet as one. square, `--row-height` tall, exactly one `.on` (with `aria-pressed="true"`)
or none when `value` is `null`.

**behaviour.**
- `onPick(value)` may be async and answers `true` or `false`. the lit segment moves only after it
  resolves to exactly `true`; `false`, a throw, or any other answer leaves it where it was (a throw is
  logged with `console.error`).
- clicks are ignored while a pick is in flight (`aria-busy` on `el`), so two quick clicks run one
  `onPick`. a click on the lit segment does nothing.
- `disabled` means "not allowed right now, here is why": class `.unavailable`, dashed border, dim
  text, `aria-disabled="true"`, `hint` as its `title`, and a click never calls `onPick`. it is **not**
  the html `disabled` attribute: it stays in the tab order and focusable, so the reason can be found.
  `setDisabled(value, flag)` flips it.
- `auto` is a segment the host lights through `setLit(value)` and the user cannot click: class
  `.auto`, no click handler, `aria-disabled="true"`, dashed while unlit and the ordinary lit style
  when lit. `setLit(null)` lights none. the user can still pick a manual segment away from a lit one.
- `set(value)` and `setLit(value)` move the lit segment without calling `onPick`, for the host
  syncing state. one lit state sits behind both.

**keyboard.** native buttons, all in the tab order. left/right arrows move focus to the neighbouring
segment, wrapping, including onto an unavailable or auto one, and never pick. enter or space on the
focused segment picks it.

**a11y.** group name from `label`; `aria-pressed` follows the lit segment; unavailable and auto
segments carry `aria-disabled`, not `disabled`.

**what it deliberately does not do.** no persistence, no meaning for a value, no retry, no
optimistic update (the lit state waits for the host's answer), no tooltip beyond the native `title`,
no vertical layout, and no wrapping of a long row: the host sizes it.

## `disclosure.js`

```js
makeDisclosure({title, summary = '', count = 0, open = false, body, onToggle = null})
  // -> {el, setSummary(text), setCount(n), open(), close(), isOpen(), body}
makeDisclosureGroup(items)   // [{id, disclosure}] or [{id, ...makeDisclosure options}]
  // -> {el, openIds(), setOpenIds(ids)}
```

an accordion item. the header is a real `button[aria-expanded][aria-controls]` holding a chevron
(`>` closed, `v` open, plain text, `aria-hidden`), the title, and a count badge. under the title a
one-line `.disclosure-summary` stays visible open or closed (so the header keeps its height), cut
with an ellipsis when long (its `title` holds the full text). `body` is the dom node you pass; the returned `body` is the
container that holds it, with the `hidden` attribute while closed so the tab order and screen
readers skip it. an open item gives its header the row background token and draws a rule between
header and body that stops short of the item's edges.

**focus.** the item root carries `focus-glow focus-glow-within`, so the whole item lights with the card
focus (ring and glow, no lift or filter) while any control inside it has focus. the header button
itself neither lifts nor glows.

**count badge.** drawn by `indicateBadge` when `indicate.js` is loaded, else by an identical
`.count-badge` made here, so the script works alone. hidden at zero.

**behaviour.** clicking the header toggles (enter and space work as it is a button) and fires
`onToggle(open)`. `open()`, `close()`, `setSummary` and `setCount` are silent, so a host restoring
saved state does not write it straight back. items are independent: opening one never closes another.

`makeDisclosureGroup` only returns a container with the disclosures appended, plus `openIds()` (ids
of the open items, in item order) and `setOpenIds(ids)` (opens exactly those, closes the rest,
ignores unknown ids), so a host can remember which are open. pass `{id, disclosure}` to keep your
own reference for `setSummary` and `setCount`.

**a11y.** the header's `aria-controls` is the body's id, `aria-expanded` follows the state, the
chevron is hidden from readers, and focus uses the shared focus look.

**what it deliberately does not do.** no animation, no persistence, no single-open accordion mode,
no keyboard roving between headers (each is a tab stop), no nested group handling, and no
region landmark on the body.

## `aside.js`

```js
makeAside({host, gap = 12})
  // -> {el, show(anchor, {title, lines}), hide(), isShown(), destroy()}
placeAside({host, anchor, size, viewport, gap = 12, margin = 8})
  // -> {side: 'right' | 'left' | 'below', left, top}   pure; rects are {left, top, right, bottom}
```

a floating help box that hangs beside `host` (a floating panel) and describes `anchor`, the row the
host is on. `el` is `div.panel-floating.aside[role=note][aria-live=polite]`, `position: fixed`,
appended to `document.body` by `makeAside` itself. it is outside the host's flow, so showing it never
shifts the host.

**content.** `title` is a short string; `lines` is an array of strings or `{strong, text}` pairs, where
`strong` is a lead-in drawn in the cream tone before `text`. all of it goes in through `textContent`,
never `innerHTML`. a title and plain lines are the whole vocabulary.

**placement.** right of `host` when it fits the viewport with `gap` to spare, else left, else docked
directly under the host (a narrow viewport). beside the host the box's vertical centre equals the
anchor's, clamped to stay `margin` px inside the viewport; docked under, it sits at the host's bottom
edge plus `gap` and never rises over the host. the box never covers the host.

**motion.** the first `show` appears in place with a fade; a later `show` with another anchor slides
(`top`, and `left` when the side changes) on `var(--motion-duration)` and `var(--motion-ease)`, the
drawer's own timing. `hide()` fades it out. a window resize or a scroll of any ancestor of the anchor
(a capture-phase listener) re-places it at once, one placement per frame, without the slide. under
`prefers-reduced-motion: reduce` there are no transitions.

**a11y.** `role="note"` and `aria-live="polite"` so a screen reader hears the text change. no
`tabindex` and `pointer-events: none`: it never takes focus and a pointer crossing it does not end the
hover on the row it describes. the cost is that its text cannot be selected.

**teardown.** it listens on `window` and `document` only while shown, so a hidden aside leaves
nothing behind; `destroy()` hides and removes it. it hides itself when the anchor leaves the document.

**what it deliberately does not do.** no content logic and no focus tracking: the host calls `show`
from its own focus (or hover) handler and `hide` on blur. no persistence, no arrow pointing at the
row, no stacking of several asides, no dismissal of its own.

## `floors.js`

```js
makeFloors(container, {onPick})  -> {show(index), setOverview(on), isOverview(), place(), destroy()}
placeFloors({count, current, width, height, overview}) -> {scale, items: [{x, y, scale}]}
```

every child of `container` is one full-screen view. `show` slides to it; the others are `inert`. in
the overview all views are drawn small on top of each other, and a click on one calls `onPick` and
reaches nothing inside it. call `place()` after adding or removing a view. it takes no keys: the
host decides what moves between views. put a `.floor-label` in a view for its caption in the overview.

**the side panel is css only.** `.side-panel.side-left` or `.side-right` in a positioned container,
with a `.side-strip` (holding a `.side-summary` and a `.side-handle` button) and a `.side-body`. the
host toggles `.side-open` and `.side-current`, and `.side-pair` on the container while both are open.

## `stack.js`

```js
const stack = makeStack(rowsElement, {face, sign, edge, label, count, onPile, onRest})
stack.draw({items, focus, height, open, animate}) -> bool   // false when nothing changed
stack.regime() -> 1 | 2 | 3                                 // fits, overlaps, needs piles
```

needs `pile.js` loaded first. `items` are plain objects with a unique string `id`; `face(item)` returns a
new element per draw and `sign(item)` a string that changes whenever that element would. `focus` is an
index or null: the focused row is drawn whole and the group follows it. `height` is the room in px,
measured by the host.

**The host owns focus.** a draw replaces the rows, so focus the row again afterwards. a row on its way
into a pile is a `.row-ghost`: its data attributes are stripped so a lookup never finds it.

## `richtext.js`

```js
element.innerHTML = richText(markdown)   // element has the class `rich`
```

pure, no dom. for text the host did not write: everything is escaped, html shows as text, only http,
https and mailto become links. `.rich` is inline up to its first paragraph, so it can follow a name on
the same line. wide tables and code scroll by themselves.

## `tile.js`

```js
makeTileTree({minRatio = 0.15})
  .add(id) .remove(id) .rects() -> Map(id -> {x, y, w, h} as 0..1 fractions)
  .focus('left'|'right'|'up'|'down'|id) .move(dir) .resize(step) .even() .zoom() .jump(n)
  .snapshot() .restore(state) .leaves() .focused() .zoomed()
makeTiles(container, {prefix = {code: 'Semicolon', ctrl: true}, step = 0.05,
                      onFocus, onAdd, onClose, onChange})
  .add(id, el) .remove(id) .focus(dirOrId) .restore(state) .render() .armed() .destroy()
```

**Halving, not a grid.** each `add` splits the focused tile in half: side by side at even depth,
stacked at odd depth. `remove` gives the space to the sibling. ratios clamp to `minRatio`.

**Keys only after the prefix.** a tile's content keeps every key; the chord arms exactly one
command, read on `event.code`: arrows focus, shift+arrows move, `=` evens, `+` (shift+`=`) grows,
`-` shrinks, `z` zooms, `1`-`9` jump, `n` calls `onAdd`, `x` calls `onClose`. the listener is on
`document` in the capture phase, so it sees the chord before a focused terminal does.

**The host owns the tiles.** `onAdd` and `onClose` only ask; the host builds the element and calls
`add`, or agrees and calls `remove`. nothing is saved: `onChange(snapshot)` hands the tree over.

## `term.js`

```html
<link rel="stylesheet" href="/ui/xterm.css">   <!-- after base.css -->
<script src="/ui/xterm.js"></script>           <!-- vendored xterm.js 6.0.0, global Terminal -->
<script src="/ui/xterm-fit.js"></script>       <!-- its fit addon, global FitAddon -->
<script src="/ui/term.js"></script>
```

```js
makeTerminal(container, {url, fontSize = 13, fontFamily, onOpen, onClose, theme})
  .term .focus() .fit() .open() .destroy()
terminalTheme(read?) -> xterm theme from base.css tokens
```

**One socket per pane.** binary messages are terminal bytes both ways. text messages are json:
the pane sends `{"type": "resize", "cols", "rows"}` when it opens and whenever its size changes,
the host may send `{"type": "exit", "code"}`, which writes `[exited n]`, adds `.term-closed` and
calls `onClose(code)`. a socket that drops without one calls `onClose(null)`.

**It takes no keys of its own.** every key goes to the far end. tile.js's prefix chord still works,
because it listens on `document` in the capture phase and stops the event before xterm sees it.

**Sizing follows the box.** a `ResizeObserver` refits the terminal whenever the container changes,
so a tile resize, zoom or even reaches the far end as one resize message: the pane refits every
frame, but sends the size only once it has held for `resizeDelay` ms (default 120).
the fit addon reads the container's computed height and width and subtracts only the terminal's
own padding, so the container carries no border or padding: inside a tile, mount it one level
below the framed element (`.tile > div > .term`), never as the frame itself.

**The page needs inline styles allowed.** xterm's dom renderer injects `<style>` elements for its
theme and cell sizes and takes no nonce, so under `style-src 'self'` the theme never applies
(cursor, colours, selection). the host serves the terminal page with `style-src 'self'
'unsafe-inline'`; scripts can stay `'self'`.

## `base.css`

six rules carry the look. override by redefining tokens, never by fighting the rules.

1. **one row height app-wide** (`--row-height`) — every row and button, so nothing reads as a
   different size class.
2. **one clickable class**, `.toggle` — buttons, list rows, filter pills, dropdown heads.
3. **dividers never touch the container edge.** 15px inset, 2px thick, matching button borders — a
   1px rule beside 2px buttons reads as a different system.
4. **selection is bright, rejection is muted.** rejecting is a decision, not an achievement; giving
   it the accent makes a wall of rejections look like a wall of wins.
5. **text stays selectable.** `user-select: none` on controls also makes every name and readout
   uncopyable, which costs more than the stray drag-select it prevents.
6. **monospace throughout** — these tools show filenames, counts and coordinates, and those line up
   or they are not readable.

### focus and selected

**one focus look, drawn by one rule** (`.focus-glow:focus`'s). controls wear it at the soft
strength with no class: `.toggle` on `:focus-visible`, `.menu-item` and `.text-field` on `:focus`,
and everything else focusable (links, `<summary>`, `.nav-tab`, `tabindex` surfaces) through a
`:where(:focus-visible)` default at zero specificity. a bare `.focus-glow` - a card on a board - is
the loud strength; `.focus-glow.focus-glow-soft` a quieter surface; `.focus-glow-within` lights a
container on `:focus-within`. `.panel-floating` wears no focus frame and keeps its drop shadow.
**never add a second focus ring or restate the rule** - add a selector to the rule's list instead.

`.toggle.on` is accent fill plus a cream border; `a` is `--link`; headings are `--font-size`,
cream, normal weight. consumers do not restate any of these.

### theming

`.edge-pulse` adds a breathing ring and a drifting inner glow. it reserves `::before` and
`::after`, leaves focus transforms and filters alone, and ignores pointer input. override
`--ambient-pulse-*` tokens to tune the colour, periods, opacity, width, blur, spread and reach.
reduced motion keeps a static ring and glow. pair the effect with a text label in the host.

**the palette is dark, and there is one of it.** `base.css` carries no `prefers-color-scheme`
block and no `[data-theme]` rule today; a host wanting a light look redefines the tokens itself.
if a second palette is ever added here, these are the rules, and `tests/test_stylesheet.py` already
guards the first two:

- the bare `:root` block defines the **complete** palette
- a `@media (prefers-color-scheme: ...)` block redefines only tokens, guarded
  `:root:not([data-theme="..."])`, and `:root[data-theme="..."]` redefines them again so an
  explicit toggle wins over the system setting
- **never give a colour its only definition inside a media or `[data-theme]` block** — it will be
  undefined for everyone whose root carries no attribute, which is the default

style components through tokens, never with literals.

### the palette

neutrals do the work. **two hues only**, because a colour that appears everywhere stops meaning
anything. `--status-good`, `--status-warn` and `--attention` point at them, so repalette by moving
the pointer. **nothing uses `--attention` by default** — an always-on attention colour is not one.

`--lichen-deep` is a fill, **not a bed for cream text**: cream on it is 3.00, under the 4.5 text
needs.

---

## recipes

`docs/recipes/index.json` is a manifest of reusable *patterns* - compositions of the primitives
above, as opposed to `README.md`'s `## Components` table, which documents single files. read the
manifest alone to know what exists before reading anything else; it is small on purpose.

```json
[
  {
    "id": "kebab-case, stable - other files may link to it",
    "title": "a short human title",
    "summary": "one sentence, generic - no application vocabulary, same rule as every component",
    "primitives": ["menu.js:Menu"],
    "tags": ["menu", "list", "field"],
    "file": "docs/recipes/<id>.md",
    "demo": {"panel": "menus", "selector": "#open-x"},
    "added": "YYYY-MM-DD"
  }
]
```

`demo.selector` must exist in `demo/index.html`, or `null` if the recipe has no live demo yet.
`file` must exist under `docs/recipes/`. `tests/test_recipes.py` guards both against drift.

**adding a recipe**: write `docs/recipes/<id>.md` in the readme's own voice (why, one runnable
snippet, a note on when the shape is wrong), add one block to an existing `demo/index.html` panel
that exercises it live, and append one entry to `index.json`. a recipe never introduces a new
`menu.js` section kind - if the pattern needs one, it belongs in `menu.js` itself and in
`## Components`, not here.

## rules for extending this package

- **comments follow the global rule: lowercase, no capital letters, no period at the end, one to
  three lines per block.** keep the reason (the failure the code answers), drop the narrative. the
  older comments in these files were written in a longer capitalised style; convert one when you
  touch its block, never in a drive-by. decided 2026-09-22.

- **a component that could save something must not.** interaction and rendering only.
- **no component may know an application's vocabulary.** no domain nouns in class names, ids,
  storage keys or comments. storage keys are namespaced `ui-base:*`.
- **keep the reasons in the comments.** every behaviour here was paid for by a real failure; a
  comment saying only what the code does invites someone to "simplify" the fix away.
- **a component that listens on `window` returns `destroy()`.** see teardown above; `tests/js/
  listeners.mjs` proves each one lets go of everything it registered.
- **tests live in `tests/`**, one module per failure class: `test_serving.py` (serving what it
  should not, failing to serve what a consumer links), `test_scripts.py` (every script parses and
  every `tests/js/*.mjs` runner passes under node, discovered by glob; `RUNNER_FOR` there names
  which runner proves which script, and a new script must be added or excused) and
  `test_stylesheet.py` (every rule `base.css`'s header promises), plus `test_demo.py`, the
  whole-system test: the demo served by its own handler in headless chromium, every tab, every
  recipe trigger, zero console errors (needs `uv sync --group shots` and
  `uv run playwright install chromium`; skipped without them locally, required under ci).
  `tests/expected.py` is the named asset list. `uv run pytest` runs all of it. a runner that needs
  a dom imports `tests/js/_dom.mjs` (the one shared stub: `element()`, `installDom()`,
  `liveListeners()`); never hand-roll a second one.
- **`CHANGELOG.md` gets a line for every consumer-visible change** under `Unreleased`, moved
  under the tag when one is cut. a consumer reads it to bump a pin; `git log` is for us.

## lowercase

everything you produce is lowercase, in text and code: replies, docs and headings,
comments, commits, pr text, release notes, ui strings, log messages. case stays only where it
carries meaning — identifiers a language or tool dictates (class names, constants, env vars),
existing names quoted verbatim, text quoted from others.

## releases

once the human has merged into `main`, draft a release unasked: next tag (pre-1.0:
minor for features or a changed default, patch for fixes only), notes in their voice via
`write-like-fabs` — an upgrading section first (backup, migrations, changed defaults, rebuilds),
then changes by area, every pr since the last tag. `gh release create <tag> --draft --target main`
only; never publish, never push a tag. share the draft link.
