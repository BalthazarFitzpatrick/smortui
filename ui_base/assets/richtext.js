// markdown in, html out: `richText(text)` for text somebody else wrote. put it in a `.rich` element.
//
// SAFE BY CONSTRUCTION. every character of the source goes through escaping, html in it shows as
// text, and only http, https and mailto become links. there is no option to turn that off.
//
// CLOSE TO COMMONMARK WITH TABLES, not all of it. a line break stays a line break, a picture is its
// label, a link to anything else is its label with the target on hover, indented text is no code, and
// __name__ stays as written, since that is python far more often than bold

const richEscape = text => String(text ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const RICH_INLINE = new RegExp([
  /(?<!`)(?<tick>`+)(?!`)(?<code>[^]*?[^`])\k<tick>(?!`)/,
  /!?\[(?<label>[^[\]\n]+)\]\((?<to>[^\s()]+(?:\([^\s()]*\)[^\s()]*)?)(?:\s+"[^"\n]*")?\)/,
  /(?<url>https?:\/\/[^\s<>`"]*[^\s<>`"'.,;:!?)\]*_])/,
  /\\(?<literal>[\\`*_~[\]|#])/,
  /\*\*(?=[^\s*])(?<strong>[^]*?[^\s])\*\*/,
  /~~(?=\S)(?<gone>[^]*?\S)~~/,
  /(?<![\w*])\*(?<em>[^\s*](?:[^*]*[^\s*])?)\*(?![\w*])/,
  /(?<![\w_])_(?<em2>[^\s_](?:[^_]*[^\s_])?)_(?![\w_])/,
].map(part => part.source).join('|'), 'g');

const richLink = (to, html) => /^(https?:\/\/|mailto:)/i.test(to)
  ? `<a href="${richEscape(to)}" target="_blank" rel="noreferrer">${html}</a>`
  : `<span title="${richEscape(to)}">${html}</span>`;

function richInline(text, depth = 0) {
  if (depth > 6) return richEscape(text);
  let html = '', at = 0;
  for (const hit of text.matchAll(RICH_INLINE)) {
    const g = hit.groups, inner = part => richInline(part, depth + 1);
    html += richEscape(text.slice(at, hit.index));
    at = hit.index + hit[0].length;
    if (g.code !== undefined) html += `<code>${richEscape(g.code.replace(/^ (.*\S.*) $/, '$1'))}</code>`;
    // the label of a link is not searched for another link
    else if (g.label !== undefined) html += richLink(g.to, richEscape(g.label.replace(/[`*]/g, '')));
    else if (g.url) html += richLink(g.url, richEscape(g.url));
    else if (g.literal) html += richEscape(g.literal);
    else if (g.gone) html += `<del>${inner(g.gone)}</del>`;
    else if (g.strong) html += `<strong>${inner(g.strong)}</strong>`;
    else html += `<em>${inner(g.em || g.em2)}</em>`;
  }
  return html + richEscape(text.slice(at));
}

const RICH_FENCE = /^( {0,3})(`{3,}|~{3,})([^`]*)$/;
const RICH_HEAD = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RICH_RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const RICH_QUOTE = /^ {0,3}> ?/;
const RICH_ITEM = /^(\s*)([-*]|\d{1,9}[.)])(\s+)(?=\S)/;
const RICH_ALIGN = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;

// a bar inside code or behind a backslash does not end a cell
function richCells(line) {
  const cells = [''];
  for (const [part] of line.trim().replace(/^\|/, '').matchAll(/(`+)[^`]+\1|\\\||[^]/g)) {
    if (part === '|') cells.push('');
    else cells[cells.length - 1] += part.replaceAll('\\|', '|');
  }
  if (cells.length > 1 && !cells.at(-1).trim()) cells.pop();
  return cells.map(cell => cell.trim());
}
const richTableAt = (lines, i) => lines[i].includes('|') && RICH_ALIGN.test(lines[i + 1] ?? '')
  && lines[i + 1].includes('-') && richCells(lines[i]).length === richCells(lines[i + 1]).length;

function richTable(lines, i) {
  const head = richCells(lines[i]), side = richCells(lines[i + 1]).map(cell =>
    cell.endsWith(':') ? cell.startsWith(':') ? ' class="mid"' : ' class="end"' : '');
  const row = (cells, name) => `<tr>${head.map((_, n) => `<${name}${side[n]}>${richInline(cells[n] ?? '')}</${name}>`).join('')}</tr>`;
  let end = i + 2, body = '';
  for (; end < lines.length && lines[end].trim() && lines[end].includes('|'); end++) {
    const cells = richCells(lines[end]);
    // cells beyond the head stay readable in the last column
    if (cells.length > head.length) cells.push(cells.splice(head.length - 1).join(' | '));
    body += row(cells, 'td');
  }
  return [`<div class="rich-wide"><table><thead>${row(head, 'th')}</thead><tbody>${body}</tbody></table></div>`, end];
}

const richIndent = line => line.length - line.trimStart().length;
const richOrdered = mark => /\d/.test(mark);

function richList(lines, i, depth) {
  const [, lead, mark] = lines[i].match(RICH_ITEM), base = lead.length, ordered = richOrdered(mark), items = [];
  let inside = 0;
  for (; i < lines.length; i++) {
    const line = lines[i], hit = line.match(RICH_ITEM);
    if (!line.trim()) {
      const next = lines.slice(i + 1).find(x => x.trim()), item = next?.match(RICH_ITEM);
      const same = item && item[1].length === base && richOrdered(item[2]) === ordered;
      if (next === undefined || (richIndent(next) <= base && !same)) break;
      items.at(-1).push('');
    } else if (richIndent(line) > base && items.length) {
      items.at(-1).push(line.slice(Math.min(richIndent(line), inside)));
    } else if (hit && !RICH_RULE.test(line) && hit[1].length === base && richOrdered(hit[2]) === ordered) {
      inside = base + hit[2].length + 1;
      items.push([line.slice(hit[0].length)]);
    } else if (!items.length || !lines[i - 1].trim() || richStarts(lines, i)) break;
    else items.at(-1).push(line);
  }
  const html = items.map(item => {
    const task = item[0].match(/^\[([ xX])\]\s+/);
    if (task) item[0] = item[0].slice(task[0].length);
    const box = task ? `<span class="rich-task" role="img" aria-label="${task[1] === ' ' ? 'open' : 'done'}">[${task[1] === ' ' ? ' ' : 'x'}]</span> ` : '';
    return `<li${task ? ' class="task"' : ''}>${box}${richBlocks(item, depth + 1)}</li>`;
  }).join('');
  return [ordered ? `<ol start="${parseInt(mark, 10)}">${html}</ol>` : `<ul>${html}</ul>`, i];
}

// what may end a paragraph without an empty line. a number does so only as 1, so a sentence that
// wraps before a year stays whole
function richStarts(lines, i) {
  const line = lines[i], item = line.match(RICH_ITEM);
  return RICH_FENCE.test(line) || RICH_HEAD.test(line) || RICH_RULE.test(line) || RICH_QUOTE.test(line)
    || (item && (!richOrdered(item[2]) || parseInt(item[2], 10) === 1)) || richTableAt(lines, i);
}

function richBlocks(lines, depth = 0) {
  if (depth > 8) return `<p>${richEscape(lines.join('\n'))}</p>`;
  let html = '', i = 0;
  while (i < lines.length) {
    const line = lines[i], fence = line.match(RICH_FENCE), head = line.match(RICH_HEAD);
    if (!line.trim()) i++;
    else if (fence) {
      const [, lead, mark, name] = fence, body = [];
      const closes = x => x.trim().length >= mark.length && x.trim() === mark[0].repeat(x.trim().length);
      // without its end it runs to the last line: the text was cut, or is still being written
      for (i++; i < lines.length && !closes(lines[i]); i++) body.push(lines[i].slice(Math.min(richIndent(lines[i]), lead.length)));
      i++;
      html += `<pre${name.trim() ? ` title="${richEscape(name.trim())}"` : ''}><code>${richEscape(body.join('\n'))}</code></pre>`;
    } else if (head) {
      html += `<div class="rich-head" role="heading" aria-level="${head[1].length}">${richInline(head[2])}</div>`;
      i++;
    } else if (RICH_RULE.test(line)) {
      html += '<hr>';
      i++;
    } else if (RICH_QUOTE.test(line)) {
      const body = [];
      for (; i < lines.length && RICH_QUOTE.test(lines[i]); i++) body.push(lines[i].replace(RICH_QUOTE, ''));
      html += `<blockquote>${richBlocks(body, depth + 1)}</blockquote>`;
    } else if (richTableAt(lines, i) || RICH_ITEM.test(line)) {
      const [part, end] = richTableAt(lines, i) ? richTable(lines, i) : richList(lines, i, depth);
      html += part;
      i = end;
    } else {
      const body = [line];
      for (i++; i < lines.length && lines[i].trim() && !richStarts(lines, i); i++) body.push(lines[i]);
      html += `<p>${richInline(body.join('\n').trimEnd())}</p>`;
    }
  }
  return html;
}

const richText = text => richBlocks(String(text ?? '').replace(/\r\n?/g, '\n').split('\n'));
