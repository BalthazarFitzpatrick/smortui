"""what a consumer's page links. named explicitly rather than globbed: a test that reads the
directory it is checking passes just as happily when the directory is empty
"""

EXPECTED = {
    "base.css",
    "menu.js",
    "shell.js",
    "align.js",
    "select.js",
    "buckets.js",
    "expand.js",
    "indicate.js",
    "drawer.js",
    "help.js",
    "entrytext.js",
    "pile.js",
    "stack.js",
    "richtext.js",
    "chart.js",
    "segments.js",
    "disclosure.js",
    "aside.js",
    "tile.js",
    "floors.js",
    "term.js",
    # vendored: xterm.js 6.0.0 and its fit addon, with their license
    "xterm.js",
    "xterm.css",
    "xterm-fit.js",
    "xterm-license.txt",
}
