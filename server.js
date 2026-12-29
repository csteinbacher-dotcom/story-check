const http = require('http'), fs = require('fs'), path = require('path');
const L = require('./lib/logic'), article = require('./lib/article'), openStore = require('./lib/store');
const C = require('./lib/config');
const PAGE = fs.readFileSync(path.join(__dirname, 'public/index.html'));
class Bad extends Error { constructor(m, code = 400) { super(m); this.code = code; } }
const str = (v, n = 300) => String(v ?? '').trim().slice(0, n);

// The platform's gateway sends the signed-in person only as a bearer token. No other header is trusted.
const seen = new Map();
async function who(req) {
  if (process.env.DEV_USER && process.env.NODE_ENV !== 'production') return process.env.DEV_USER;
  const h = req.headers.authorization; if (!/^Bearer \S+$/.test(h || '')) throw new Bad('Please sign in.', 401);
  const hit = seen.get(h); if (hit && hit.until > Date.now()) return hit.email;
  let r; try { r = await fetch(C.oidc_issuer + '/v1/userinfo', { headers: { authorization: h }, signal: AbortSignal.timeout(8000) }); } catch { throw new Bad('Couldn’t check your sign-in. Try again.', 503); }
  if (r.status === 401 || r.status === 403) throw new Bad('Your sign-in has expired. Reload the page.', 401);
  if (!r.ok) throw new Bad('Couldn’t check your sign-in. Try again.', 503);
  const email = str((await r.json()).email).toLowerCase(); if (!email.endsWith('@' + C.email_domain)) throw new Bad('This tool is for staff only.', 403);
  if (seen.size > 500) seen.clear(); seen.set(h, { email, until: Date.now() + 300000 }); return email;
}
const body = req => new Promise((ok, no) => {
  const b = []; let n = 0; req.on('data', d => { n += d.length; if (n > 8e6) { no(new Bad('That file is too big.', 413)); req.pause(); } else b.push(d); });
  req.on('end', () => { try { const v = JSON.parse(Buffer.concat(b).toString() || '{}'); v && typeof v === 'object' ? ok(v) : no(new Bad('Bad request.')); } catch { no(new Bad('Bad request.')); } }); req.on('error', no);
});
const tryRead = f => { try { return f(); } catch (e) { throw new Bad(e.message); } };

async function app(store) {
  const view = async s => { const c = s.center_id ? await store.center(s.center_id) : null; return { ...s, center: c, result: L.decide(s, c), usage_request: L.usageRequest(s, c) }; };
  const setFields = async (s, b) => {
    if ('url' in b) { const u = str(b.url, 2000); if (u && !/^https?:\/\//i.test(u)) throw new Bad('The link should start with https://'); s.url = u; }
    if ('title' in b) s.title = str(b.title); if ('says' in b) s.says = str(b.says, 400); if ('county' in b) s.county = str(b.county, 80);
    if ('state' in b) { s.state = str(b.state, 2).toUpperCase(); }
    if ('feature' in b) { if (!Object.hasOwn(L.FEATURES, b.feature)) throw new Bad('Choose what the story credits to us.'); if (s.feature !== b.feature) s.usage = null; s.feature = b.feature; }
    if ('date' in b) { const d = str(b.date, 10); if (d && (L.day(d) !== d || d > new Date(Date.now() + 864e5).toISOString().slice(0, 10))) throw new Bad('Check the date it happened.'); if (s.date !== d) s.usage = null; s.date = d; }
    if ('center_id' in b) { const id = str(b.center_id, 60) || null; const m = id && await store.center(id); if (id && !m) throw new Bad('That center isn’t in the list.'); if (m) s.state = m.state; if (s.center_id !== id) { s.usage = null; s.answer = null; } s.center_id = id; }
  };
  const routes = {
    'GET /api/start': async (_, me) => ({ me, durable: store.durable, info: await store.info(), features: Object.entries(L.FEATURES).map(([k, f]) => ({ k, label: f.label })), company: C.company, ask_where: C.ask_where, message: C.message, centers_request: L.centersRequest(), stories: await Promise.all((await store.list()).map(async s => { const v = await view(s); return { id: v.id, title: v.title, by: v.by, at: v.at, center: v.center?.name || '', key: v.result.key, result: v.result.title }; })) }),
    'GET /api/centers': async r => { const s = str(r.q.get('state'), 2).toUpperCase(), q = str(r.q.get('q'), 80).replace(/\s+(county|parish)$/i, ''); return { centers: /^([A-Z]{2})?$/.test(s) && q.length > 1 ? (await store.search(s, q)).map(c => ({ id: c.id, name: c.name, state: c.state })) : [] }; },
    'POST /api/centers': async (r, me) => { const l = tryRead(() => L.readCenters(r.b.csv)), info = { count: l.length, as_of: l.map(c => c.as_of).sort()[0], by: me, at: new Date().toISOString() }; await store.putCenters(l, info); return { info }; },
    'POST /api/stories': async (r, me) => {
      const url = str(r.b.url, 2000); let a = { title: '', published: '', text: str(r.b.text, 60000) };
      if (!a.text) { if (!url) throw new Bad('Paste a link or the article text.'); try { a = article.toText(await article.get(url)); } catch (e) { throw new Bad((/^[A-Z].*\.$/.test(e.message) ? e.message : 'The site won’t let us read that page.') + ' Paste the text instead.', 422); } if (a.text.length < 150) throw new Bad('We couldn’t find the article on that page. Paste the text instead.', 422); }
      const f = L.readStory(a.title + '\n' + a.text), s = { url: '', title: a.title || a.text.split('\n')[0].slice(0, 120), published: a.published, ...f, date: '', center_id: null, usage: null, answer: null, by: me, at: new Date().toISOString() };
      await setFields(s, { url }); if (s.state && s.county) { const m = await store.search(s.state, s.county); if (m.length === 1) s.center_id = m[0].id; }
      return view(await store.add(s)); },
    'GET /api/stories/:id': async r => view(r.s),
    'PATCH /api/stories/:id': async r => { await setFields(r.s, r.b); return r.save(); },
    'DELETE /api/stories/:id': async (r, me) => { if (r.s.by !== me) throw new Bad('Only the person who added this story can remove it.', 403);
      if (!await store.remove(r.s)) throw new Bad('Someone else just changed this story. Reload it.', 409); console.log('story removed:', r.s.id, 'by', me); return { removed: r.s.id }; },
    'POST /api/stories/:id/usage': async (r, me) => { const s = r.s; if (!s.center_id || !s.date) throw new Bad('Choose the center and the date first.'); s.usage = { ...tryRead(() => L.readUsage(r.b.csv, s.date, s.feature, s.center_id)), by: me, at: new Date().toISOString() }; return r.save(); },
    'POST /api/stories/:id/answer': async (r, me) => { const b = r.b, p = b.product, w = str(b.who, 120); if (p === '') { r.s.answer = null; return r.save(); }
      if (!['us', 'other', 'unsure'].includes(p)) throw new Bad('Choose what the center said.'); if (!r.s.center_id) throw new Bad('Choose the 911 center first.'); if (w.length < 2) throw new Bad('Add who at the center told you.');
      r.s.answer = { product: p, other_name: str(b.other_name, 80), who: w, ok_to_feature: p === 'us' && b.ok_to_feature === true, by: me, at: new Date().toISOString() }; return r.save(); }
  };
  return http.createServer(async (req, res) => {
    const send = (code, v) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(v)); };
    try {
      const u = new URL(req.url, 'http://x');
      if (u.pathname === '/healthz') { await store.ping(); return send(200, { ok: true }); }
      if (req.method === 'GET' && u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }); return res.end(PAGE); }
      const m = u.pathname.match(/^\/api\/stories\/(\d{1,9})(\/\w+)?$/), h = routes[`${req.method} ${m ? '/api/stories/:id' + (m[2] || '') : u.pathname}`];
      if (!h || !u.pathname.startsWith('/api/')) return send(404, { error: 'Not found.' });
      const me = await who(req), r = { q: u.searchParams, b: {} };
      // Another website can't send this header, so it can't act as the signed-in person.
      if (req.method !== 'GET') { if (req.headers['x-story-check'] !== '1') throw new Bad('Bad request.', 403); r.b = await body(req); }
      if (m) { r.s = await store.get(+m[1]); if (!r.s) throw new Bad('That story isn’t here.', 404);
        if (req.method !== 'GET' && r.b.rev !== r.s.rev) throw new Bad('Someone else just changed this story. Reload it.', 409);
        r.save = async () => { r.s.changed_by = me; const s = await store.save(r.s); if (!s) throw new Bad('Someone else just changed this story. Reload it.', 409); return view(s); }; }
      send(200, await h(r, me));
    } catch (e) { if (!e.code || typeof e.code !== 'number') console.error(e); if (!res.headersSent) send(typeof e.code === 'number' ? e.code : 500, { error: typeof e.code === 'number' ? e.message : 'Something broke on our side. Nothing was changed.' }); }
  });
}
module.exports = app;
if (require.main === module && process.env.REDIRECT_TO) require('./redirect');
else if (require.main === module) openStore(process.env.DATABASE_URL).then(async s => { if (!s.durable) console.warn('DATABASE_URL is not set: stories will be lost on restart'); const port = +process.env.PORT || 8080, srv = await app(s); srv.listen(port, () => console.log('listening on', port)); process.on('SIGTERM', () => srv.close(() => s.close().then(() => process.exit(0)))); }).catch(e => { console.error(e); process.exit(1); });
