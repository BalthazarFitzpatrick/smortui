// a terminal pane: the vendored xterm.js (xterm.js, xterm-fit.js, xterm.css) drawing bytes that
// arrive over a websocket, and sending keys and size changes back
//
// the wire: binary messages are terminal bytes in both directions. text messages are json:
// page -> host {"type": "resize", "cols": c, "rows": r}, host -> page {"type": "exit", "code": n}
//
// OWNS NO PERSISTENCE AND NO KEYS OF ITS OWN. every key goes to the far end, except what a
// capture-phase listener (tile.js's prefix chord) takes first

// colours come from base.css tokens, so the pane wears the page's palette
function terminalTheme(read = (name) => getComputedStyle(document.documentElement)
  .getPropertyValue(name).trim()) {
  const pick = (name, fallback) => read(name) || fallback;
  const bg = pick('--bg', '#17171b');
  const text = pick('--text', '#cfc9bd');
  return {
    background: bg,
    foreground: text,
    cursor: pick('--cream', '#e8ddc3'),
    cursorAccent: bg,
    selectionBackground: pick('--muted-on', '#5c5650'),
    black: pick('--panel-row', '#1e1e23'),
    red: pick('--stone-red-lift', '#ad796f'),
    green: pick('--lichen-milk', '#b6cc7a'),
    yellow: pick('--vanilla', '#edd780'),
    blue: pick('--kingfisher', '#52bed9'),
    magenta: pick('--burnt-orange-milk', '#cc8962'),
    cyan: pick('--kingfisher-milk', '#77b7c7'),
    white: text,
    brightBlack: pick('--text-dim', '#8b8b90'),
    brightRed: pick('--burnt-orange', '#e06f2d'),
    brightGreen: pick('--lichen', '#c7ed5f'),
    brightYellow: pick('--vanilla', '#edd780'),
    brightBlue: pick('--kingfisher', '#52bed9'),
    brightMagenta: pick('--burnt-orange', '#e06f2d'),
    brightCyan: pick('--kingfisher-milk', '#77b7c7'),
    brightWhite: pick('--accent-on', '#fbf3dd'),
  };
}

function makeTerminal(container, {
  url,
  fontSize = 13,
  fontFamily = 'ui-monospace, Menlo, Consolas, monospace',
  onOpen = () => {},
  onClose = () => {},
  theme = terminalTheme(),
  Terminal = globalThis.Terminal,
  FitAddon = globalThis.FitAddon && globalThis.FitAddon.FitAddon,
  WebSocket = globalThis.WebSocket,
  ResizeObserver = globalThis.ResizeObserver,
  // a tile's resize animates, so the far end hears only the size it settles on
  resizeDelay = 120,
} = {}) {
  if (!Terminal || !FitAddon) throw new Error('term.js needs xterm.js and xterm-fit.js loaded first');
  container.classList.add('term');
  const term = new Terminal({fontSize, fontFamily, theme, cursorBlink: true, scrollback: 5000});
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(container);

  const encoder = new TextEncoder();
  const socket = new WebSocket(url);
  socket.binaryType = 'arraybuffer';
  let closed = false;

  const sendSize = () => {
    if (socket.readyState === 1) {
      socket.send(JSON.stringify({type: 'resize', cols: term.cols, rows: term.rows}));
    }
  };
  let settle = null;
  const sendSizeSettled = () => {
    if (!resizeDelay) { sendSize(); return; }
    clearTimeout(settle);
    settle = setTimeout(sendSize, resizeDelay);
  };
  const refit = () => {
    try { fit.fit(); } catch (err) { /* a hidden container has no size to fit */ }
  };
  const finish = (code) => {
    if (closed) return;
    closed = true;
    container.classList.add('term-closed');
    onClose(code);
  };

  socket.onopen = () => { refit(); sendSize(); onOpen(); };
  socket.onmessage = (event) => {
    if (typeof event.data === 'string') {
      const msg = JSON.parse(event.data);
      if (msg.type === 'exit') {
        term.write(`\r\n[exited ${msg.code}]\r\n`);
        finish(msg.code);
      }
      return;
    }
    term.write(new Uint8Array(event.data));
  };
  socket.onclose = () => finish(null);

  const subs = [
    term.onData((data) => { if (socket.readyState === 1) socket.send(encoder.encode(data)); }),
    // mouse reports and the like: one byte per char, not utf-8
    term.onBinary((data) => {
      if (socket.readyState !== 1) return;
      socket.send(Uint8Array.from(data, (c) => c.charCodeAt(0) & 0xff));
    }),
    term.onResize(sendSizeSettled),
  ];
  const observer = ResizeObserver ? new ResizeObserver(refit) : null;
  if (observer) observer.observe(container);

  return {
    term,
    focus: () => term.focus(),
    fit: refit,
    open: () => !closed,
    destroy() {
      if (observer) observer.disconnect();
      clearTimeout(settle);
      subs.forEach((sub) => sub.dispose());
      closed = true;
      socket.close();
      term.dispose();
    },
  };
}
