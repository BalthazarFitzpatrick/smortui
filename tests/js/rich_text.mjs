// markdown becomes html, and nothing in the source can become markup of its own
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const src = readFileSync(new URL('../../ui_base/assets/richtext.js', import.meta.url), 'utf8');
const richText = new Function(`${src}\nreturn richText;`)();
const is = (text, html) => assert.equal(richText(text), html, text);

is('', '');
is(null, '');
is('one\ntwo\n\nthree', '<p>one\ntwo</p><p>three</p>');
is('## a *b*', '<div class="rich-head" role="heading" aria-level="2">a <em>b</em></div>');
is('**a _b_** ~~c~~ `d*e*`', '<p><strong>a <em>b</em></strong> <del>c</del> <code>d*e*</code></p>');
is('a\n\n---\nb', '<p>a</p><hr><p>b</p>');
is('> a\n> - b', '<blockquote><p>a</p><ul><li><p>b</p></li></ul></blockquote>');

// names, globs and sums are not emphasis
for (const plain of ['a_snake_case and __init__.py', 'src/*.py and *.js', '2 * 3 * 4', 'a*b*c', '#5 is next', 'in\n2026. then']) is(plain, `<p>${plain}</p>`);

// tables: alignment, bars in code, rows that are too short or too long
const cells = text => [...richText(text).matchAll(/<t([hd])( class="\w+")?>(.*?)<\/t\1>/g)].map(x => x[3]);
is('| a | b |\n|:-:|--:|\n| 1 | 2 |', '<div class="rich-wide"><table><thead><tr><th class="mid">a</th><th class="end">b</th></tr></thead><tbody><tr><td class="mid">1</td><td class="end">2</td></tr></tbody></table></div>');
assert.deepEqual(cells('a | b\n--|--\n`x|y` | p \\| q\nonly |\n1 | 2 | 3'), ['a', 'b', '<code>x|y</code>', 'p | q', 'only', '', '1', '2 | 3']);
assert.match(richText('see:\n| a |\n|---|\n| 1 |\nafter'), /^<p>see:<\/p><div.*<\/div><p>after<\/p>$/s);
assert.match(richText('| a | b |\n|---|'), /^<p>/, 'the two lines do not fit each other');

// lists: nested under a number with only two spaces, wrapped lines, tasks, a gap between items
is('1. a\n  - b\n  - c\n2. d', '<ol start="1"><li><p>a</p><ul><li><p>b</p></li><li><p>c</p></li></ul></li><li><p>d</p></li></ol>');
is('- a\n  more\n\n- b\n\nend', '<ul><li><p>a\nmore</p></li><li><p>b</p></li></ul><p>end</p>');
is('3. a\n   ```sh\n   ls\n   ```', '<ol start="3"><li><p>a</p><pre title="sh"><code>ls</code></pre></li></ol>');
assert.match(richText('- [x] a\n- [ ] b'), /aria-label="done".*aria-label="open"/);
is('- a\n---', '<ul><li><p>a</p></li></ul><hr>');

// code keeps its content, also when its end is missing
is('```\n| a |\n|---|\n  **x**\n```', '<pre><code>| a |\n|---|\n  **x**</code></pre>');
is('```js\nlet a', '<pre title="js"><code>let a</code></pre>');

// links
const link = (to, text = to) => `<a href="${to}" target="_blank" rel="noreferrer">${text}</a>`;
is('see https://a.b/c_d?x=1.', `<p>see ${link('https://a.b/c_d?x=1')}.</p>`);
is('[it](https://a.b/c)', `<p>${link('https://a.b/c', 'it')}</p>`);
is('[it](src/a.py:3)', '<p><span title="src/a.py:3">it</span></p>');

// nothing gets through as markup
for (const bad of ['<img src=x onerror=a()>', '[a](javascript:a())', '[a](https://x"onclick="a())', '![a](data:text/html,x)', '```"onclick="a()\nx\n```', '| <b> |\n|---|\n| <i> |', '# <b>', '- <b>', '> <b>', '`<b>`', '[<b>](https://a.b)']) {
  const html = richText(bad);
  assert.doesNotMatch(html, /<(img|b|i|script)\b|href="(?!https?:|mailto:)|"\s*onclick="/, bad);
}

// long and hostile input stays quick
for (const part of ['**a ', '`a ', '[a](', '> ', '- ', '_a ', '| a ', '~~a ', '\n\n- a', '*', '`', '``a`']) {
  const began = performance.now();
  richText(part.repeat(4000));
  assert.ok(performance.now() - began < 1500, `${JSON.stringify(part)} took ${Math.round(performance.now() - began)} ms`);
}
console.log('rich text ok');
