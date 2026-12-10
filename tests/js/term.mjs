// the terminal pane: bytes from the socket reach the terminal, keys and size changes go back,
// an exit message closes it, destroy() lets go of everything. xterm and the socket are fakes:
// what is under test is the wiring, not the drawing
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

import {installDom, element} from './_dom.mjs';

installDom();
globalThis.getComputedStyle = () => ({getPropertyValue: (name) => (name === '--bg' ? ' #101010 ' : '')});

const target = process.argv[2] || new URL('../../ui_base/assets/term.js', import.meta.url);
const src = readFileSync(target, 'utf8');
const {makeTerminal, terminalTheme} = new Function(`${src}; return {makeTerminal, terminalTheme};`)();

const emitter = () => {
  const fns = [];
  const on = (fn) => { fns.push(fn); return {dispose: () => fns.splice(fns.indexOf(fn), 1)}; };
  on.emit = (...args) => fns.forEach((fn) => fn(...args));
  on.count = () => fns.length;
  return on;
};

class FakeTerminal {
  constructor(options) {
    FakeTerminal.last = this;
    this.options = options;
    this.cols = 80; this.rows = 24;
    this.written = []; this.disposed = false; this.focused = false;
    this.onData = emitter(); this.onBinary = emitter(); this.onResize = emitter();
  }
  loadAddon(addon) { addon.term = this; }
  open(el) { this.el = el; }
  write(data) { this.written.push(typeof data === 'string' ? data : Array.from(data)); }
  focus() { this.focused = true; }
  dispose() { this.disposed = true; }
}

class FakeFit {
  fit() { this.term.cols = 120; this.term.rows = 40; this.fits = (this.fits || 0) + 1; }
}

class FakeSocket {
  constructor(url) { FakeSocket.last = this; this.url = url; this.sent = []; this.readyState = 0; this.closed = false; }
  send(data) { this.sent.push(data); }
  close() { this.closed = true; this.readyState = 3; }
  open() { this.readyState = 1; this.onopen(); }
}

class FakeObserver {
  constructor(fn) { FakeObserver.last = this; this.fn = fn; this.watching = []; }
  observe(el) { this.watching.push(el); }
  disconnect() { this.watching = []; }
}

// ---- the theme reads base.css tokens, falling back where a token is missing
const theme = terminalTheme((name) => ({'--bg': '#101010', '--lichen': '#00ff00'}[name] || ''));
assert.equal(theme.background, '#101010');
assert.equal(theme.brightGreen, '#00ff00');
assert.equal(theme.foreground, '#cfc9bd', 'a missing token falls back to the palette default');

// ---- mount: the pane opens the terminal in the container and dials the socket
const box = element('div');
let opened = 0;
const closes = [];
const pane = makeTerminal(box, {
  url: 'ws://host/x', Terminal: FakeTerminal, FitAddon: FakeFit, WebSocket: FakeSocket,
  ResizeObserver: FakeObserver, resizeDelay: 10, onOpen: () => opened++, onClose: (code) => closes.push(code),
});
const term = FakeTerminal.last;
const socket = FakeSocket.last;
assert.ok(box.classList.contains('term'));
assert.equal(term.el, box);
assert.equal(term.options.theme.background, '#101010', 'the theme came from the page tokens');
assert.equal(socket.url, 'ws://host/x');
assert.equal(socket.binaryType, 'arraybuffer');
assert.deepEqual(FakeObserver.last.watching, [box]);

// ---- keys before the socket is open go nowhere
term.onData.emit('early');
assert.equal(socket.sent.length, 0);

// ---- open: fit to the box, then tell the far end the size
socket.open();
assert.equal(opened, 1);
assert.deepEqual(JSON.parse(socket.sent[0]), {type: 'resize', cols: 120, rows: 40});

// ---- keys go out as utf-8 bytes, binary reports one byte per char
term.onData.emit('ls\r');
assert.deepEqual(Array.from(socket.sent[1]), [108, 115, 13]);
term.onData.emit('é');
assert.deepEqual(Array.from(socket.sent[2]), [0xc3, 0xa9]);
term.onBinary.emit('\x1b[M !!');
assert.deepEqual(Array.from(socket.sent[3]), [27, 91, 77, 32, 33, 33]);

// ---- a size change is reported once it settles: a burst of them sends only the last
const sentBefore = socket.sent.length;
term.cols = 90; term.onResize.emit({cols: 90, rows: 24});
term.cols = 100; term.rows = 30;
term.onResize.emit({cols: 100, rows: 30});
assert.equal(socket.sent.length, sentBefore, 'nothing sent while the size is still moving');
await new Promise((resolve) => setTimeout(resolve, 30));
assert.equal(socket.sent.length, sentBefore + 1);
assert.deepEqual(JSON.parse(socket.sent[4]), {type: 'resize', cols: 100, rows: 30});
FakeObserver.last.fn();
assert.equal(term.cols, 120, 'the observer refits the terminal to its box');

// ---- bytes from the far end are written as they came
socket.onmessage({data: new Uint8Array([104, 105]).buffer});
assert.deepEqual(term.written.at(-1), [104, 105]);

// ---- an exit message closes the pane once, the socket closing after it adds nothing
socket.onmessage({data: JSON.stringify({type: 'exit', code: 3})});
assert.match(term.written.at(-1), /exited 3/);
assert.ok(box.classList.contains('term-closed'));
socket.onclose();
assert.deepEqual(closes, [3]);
assert.equal(pane.open(), false);

// ---- destroy lets go of the terminal, the socket, the observer and every subscription
pane.focus();
assert.ok(term.focused);
pane.destroy();
assert.ok(term.disposed && socket.closed);
assert.deepEqual(FakeObserver.last.watching, []);
assert.equal(term.onData.count() + term.onBinary.count() + term.onResize.count(), 0);

// ---- a socket that drops without an exit message closes with null
const box2 = element('div');
const codes = [];
makeTerminal(box2, {
  url: 'ws://host/y', Terminal: FakeTerminal, FitAddon: FakeFit, WebSocket: FakeSocket,
  ResizeObserver: null, onClose: (code) => codes.push(code),
});
FakeSocket.last.onclose();
assert.deepEqual(codes, [null]);

// ---- without xterm loaded the pane says so instead of failing somewhere deeper
assert.throws(() => makeTerminal(element('div'), {url: 'ws://h', Terminal: undefined, FitAddon: FakeFit}),
  /needs xterm\.js/);

console.log('term ok');
