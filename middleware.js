// Vercel Edge Middleware: the social card of a shared code.
//
// glyphbyte.dev/app/<hex> is the reader (vercel.json rewrites it to /app/index.html) and the page itself
// draws the glyphs. A link preview never runs the page, so without this every shared code would be
// previewed as "GlyphByte reader". For an address that carries a valid code this answers with the same
// reader page, its <title> and description rewritten for the code: "0f 4a 6c bb in glyphs".
//
// It only ever changes the text in <head>. Anything unexpected (not a code, the page not fetched, no
// </head> in the first part) and the request goes on to the plain rewrite, so the page always loads.
// No dependencies; `x-middleware-next` is what Vercel's own next() helper returns.
const ICONS = ['house', 'heart', 'drop', 'moon', 'crown', 'arrow', 'box', 'triangle', 'pie', 'tree', 'plus', 'flag', 'x', 'bolt', 'star', 'fish'];
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];   // bits 8, 4, 2, 1
const CODE = /^\/app\/((?:[0-9a-fA-F]{2}){1,32})\/?$/;

// one v2 glyph in words, the same words as the reader (napplet/src/pipeline.js describe; a test keeps them equal)
export function describe(b) {
  const c = CORNERS.filter((_, i) => b & (8 >> i));
  return `${ICONS[b >> 4]}, ` + (c.length ? (c.length > 1 ? 'dots ' : 'dot ') + c.join(', ') : 'no dots');
}

export function card(hex, v1 = false) {
  const pairs = hex.toLowerCase().match(/../g), n = pairs.length;
  const title = (n > 8 ? pairs.slice(0, 8).join(' ') + ' …' : pairs.join(' ')) + ' in glyphs';
  let description;
  if (v1) description = `${n} byte${n === 1 ? '' : 's'} drawn as glyphs in the first GlyphByte alphabet. See them, and download the picture.`;
  else {
    const said = pairs.map(p => describe(parseInt(p, 16)));
    let list = '';
    for (const [i, s] of said.entries()) {
      const more = (list ? list + '; ' : '') + s;
      if (more.length > 150) { list += ` and ${n - i} more`; break; }
      list = more;
    }
    description = `${n} glyph${n === 1 ? '' : 's'} you can draw by hand: ${list}. See them in 3D and download the picture.`;
  }
  return { title, description };
}

const attr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
export function retitle(head, hex, origin, v1 = false) {
  const { title, description } = card(hex, v1), url = `${origin}/app/${hex.toLowerCase()}/${v1 ? '?v=1' : ''}`;
  const meta = (key, value) => { head = head.replace(new RegExp(`(<meta (?:name|property)="${key}" content=")[^"]*(")`), (_, a, z) => a + attr(value) + z); };
  head = head.replace(/<title>[^<]*<\/title>/, () => `<title>${attr(title)} · GlyphByte</title>`);
  meta('description', description); meta('og:title', title); meta('og:description', description); meta('og:url', url);
  return head;
}

// the same bytes, with everything before </head> passed through `change` as text; the megabyte after it streams on untouched
export function withHead(body, change, limit = 262144) {
  const END = new TextEncoder().encode('</head>');
  const find = buf => { outer: for (let i = 0; i + END.length <= buf.length; i++) { for (let k = 0; k < END.length; k++) if (buf[i + k] !== END[k]) continue outer; return i; } return -1; };
  const reader = body.getReader();
  let held = new Uint8Array(0), done = false;
  return new ReadableStream({
    async pull(ctl) {
      for (;;) {   // until something is handed on: a pull that enqueues nothing is not called again
        const { value, done: end } = await reader.read();
        if (done) { if (end) ctl.close(); else ctl.enqueue(value); return; }
        if (value) { const both = new Uint8Array(held.length + value.length); both.set(held); both.set(value, held.length); held = both; }
        const at = find(held);
        if (at >= 0) {
          done = true;
          ctl.enqueue(new TextEncoder().encode(change(new TextDecoder().decode(held.subarray(0, at)))));
          ctl.enqueue(held.subarray(at));
        } else if (end || held.length > limit) { done = true; if (held.length) ctl.enqueue(held); }
        if (end) ctl.close();
        if (done || end) return;
      }
    },
    cancel(reason) { return reader.cancel(reason); },
  });
}

const next = () => new Response(null, { headers: { 'x-middleware-next': '1' } });

export default async function middleware(request) {
  try {
    const url = new URL(request.url), m = CODE.exec(url.pathname);
    if (!m) return next();
    const page = await fetch(new URL('/app/index.html', url), { headers: { cookie: request.headers.get('cookie') || '' } });
    if (!page.ok || !page.body || !/^text\/html/.test(page.headers.get('content-type') || '')) return next();
    const v1 = url.searchParams.get('v') === '1';
    return new Response(withHead(page.body, head => retitle(head, m[1], url.origin, v1)), {
      status: 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=0, must-revalidate' },
    });
  } catch (e) { return next(); }
}

export const config = { matcher: '/app/:code+' };
