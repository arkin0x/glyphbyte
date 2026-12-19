// The social card of a shared code (middleware.js): the words match the reader's, the head is rewritten and
// nothing else, and anything that is not a code passes through. Run: node site/test/share_card_check.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { describe as readerDescribe } from '../../napplet/src/pipeline.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// the repository root has no package.json, so Node would read middleware.js as CommonJS: load it as a module by its text
const mw = await import('data:text/javascript;base64,' + readFileSync(path.join(root, 'middleware.js')).toString('base64'));

for (let b = 0; b < 256; b++) assert.equal(mw.describe(b), readerDescribe(b, 2), `byte ${b}`);

const c = mw.card('0F4A6CBB');
assert.equal(c.title, '0f 4a 6c bb in glyphs');
assert.match(c.description, /^4 glyphs you can draw by hand: house, dots top-left, top-right, bottom-right, bottom-left; crown, dots top-left, bottom-right; /);
assert.equal(mw.card('ff').description, '1 glyph you can draw by hand: fish, dots top-left, top-right, bottom-right, bottom-left. See them in 3D and download the picture.');
const long = mw.card('5e357efdbca5a41d1cf02eddefd23a47939d09cc77f3c5d771b5c191649583e1');
assert.equal(long.title, '5e 35 7e fd bc a5 a4 1d … in glyphs');
assert.ok(long.description.length < 240 && / and \d+ more\. /.test(long.description), long.description);
assert.match(mw.card('0f4a', true).description, /^2 bytes drawn as glyphs in the first GlyphByte alphabet/);

// against the real reader template: every tag it must change is there, and only those change
const template = readFileSync(path.join(root, 'napplet', 'index.template.html'), 'utf8');
const head = template.slice(0, template.indexOf('</head>'));
const out = mw.retitle(head, '0F4A6CBB', 'https://www.glyphbyte.dev');
assert.ok(out.includes('<title>0f 4a 6c bb in glyphs · GlyphByte</title>'));
assert.ok(out.includes('<meta property="og:title" content="0f 4a 6c bb in glyphs">'));
assert.ok(out.includes('<meta property="og:url" content="https://www.glyphbyte.dev/app/0f4a6cbb/">'));
assert.ok(out.includes(`<meta property="og:description" content="${c.description}">`) && out.includes(`<meta name="description" content="${c.description}">`));
assert.ok(out.includes('<meta property="og:image" content="https://www.glyphbyte.dev/og.png">'));
const changed = head.split('\n').filter((l, i) => l !== out.split('\n')[i]).length;
assert.equal(changed, 5);

// the handler: a stand-in for the host's fetch serves the page in awkward chunks
const pageText = template, bytes = new TextEncoder().encode(pageText);
const chunked = size => new ReadableStream({ start(ctl) { for (let i = 0; i < bytes.length; i += size) ctl.enqueue(bytes.subarray(i, i + size)); ctl.close(); } });
const realFetch = globalThis.fetch;
let fetched = [];
const serve = (size, init = {}) => { globalThis.fetch = async u => { fetched.push(String(u)); return new Response(chunked(size), { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, ...init }); }; };
for (const size of [7, 1000, 1 << 20]) {
  serve(size);
  const r = await mw.default(new Request('https://www.glyphbyte.dev/app/0f4a6cbb/'));
  assert.equal(r.status, 200); assert.equal(r.headers.get('x-middleware-next'), null);
  const text = await r.text();
  assert.ok(text.includes('<title>0f 4a 6c bb in glyphs · GlyphByte</title>'), `chunks of ${size}`);
  assert.equal(text.slice(text.indexOf('</head>')), pageText.slice(pageText.indexOf('</head>')));   // the page itself is untouched
  assert.equal(text.length, pageText.length - head.length + out.length);
}
assert.ok(fetched.every(u => u === 'https://www.glyphbyte.dev/app/index.html'));
assert.match(await (await mw.default(new Request('https://x.test/app/0F4A?v=1'))).text(), /<title>0f 4a in glyphs · GlyphByte<\/title>[^]*first GlyphByte alphabet/);

// passes through: not a code, an odd length, too long, the reader itself, a failed fetch, a page with no head
const passes = async (u) => assert.equal((await mw.default(new Request(u))).headers.get('x-middleware-next'), '1', u);
fetched = [];
for (const p of ['/app/', '/app/index.html', '/app/xyz', '/app/0f4', '/app/' + 'ab'.repeat(33), '/app/0f4a/more', '/spec/']) await passes('https://x.test' + p);
assert.equal(fetched.length, 0);
serve(1000, { status: 401 }); await passes('https://x.test/app/0f4a');
globalThis.fetch = async () => { throw new Error('down'); }; await passes('https://x.test/app/0f4a');
globalThis.fetch = async () => new Response('<html>no head here', { headers: { 'content-type': 'text/html' } });
assert.equal(await (await mw.default(new Request('https://x.test/app/0f4a'))).text(), '<html>no head here');
globalThis.fetch = realFetch;
console.log('share card: ok');
