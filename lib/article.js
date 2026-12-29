const http = require('http'), https = require('https'), dns = require('dns'), net = require('net'), zlib = require('zlib');
const MAX = 4e6;
// Only public internet addresses. Checked on the address the socket really uses.
const blocked = new net.BlockList();
for (const [a, b] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]]) blocked.addSubnet(a, b, 'ipv4');
const isPublic = ip => net.isIPv4(ip) ? !blocked.check(ip, 'ipv4') : /^[23][0-9a-f]{3}:/i.test(ip) && !/^(2001:0*:|2001:db8:|2002:)/i.test(ip) && !/^2001::/i.test(ip);
const lookup = (host, opt, cb) => dns.lookup(host, { all: true }, (e, list) => {
  if (e) return cb(e); if (!list.length || !list.every(x => isPublic(x.address))) return cb(new Error('That address isn’t a public website.'));
  return opt.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
});
function get(url, hops = 0) {
  return new Promise((ok, no) => {
    let u; try { u = new URL(url); } catch { return no(new Error('That isn’t a web link.')); }
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port || net.isIP(u.hostname.replace(/[[\]]/g, ''))) return no(new Error('That link isn’t a normal website address.'));
    const req = (u.protocol === 'https:' ? https : http).get(u, { lookup, headers: { 'user-agent': 'Mozilla/5.0 (compatible; StoryCheck/1.0)', accept: 'text/html', 'accept-encoding': 'gzip, br' } }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) { res.resume(); return hops > 4 ? no(new Error('That link redirects too many times.')) : ok(get(new URL(res.headers.location, u).href, hops + 1)); }
      if (res.statusCode !== 200 || !/html/i.test(res.headers['content-type'] || '')) { res.resume(); return no(new Error('The site won’t let us read that page.')); }
      const e = res.headers['content-encoding'], s = e === 'gzip' ? res.pipe(zlib.createGunzip()) : e === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res, b = []; let n = 0;
      res.on('error', no); s.on('data', d => { n += d.length; if (n > MAX) { req.destroy(); no(new Error('That page is too big to read.')); } else b.push(d); });
      s.on('end', () => ok(Buffer.concat(b).toString('utf8'))); s.on('error', no);
    });
    const t = setTimeout(() => req.destroy(new Error('The site took too long to answer.')), 12000);
    req.on('close', () => clearTimeout(t)); req.on('error', no);
  });
}
const ent = s => s.replace(/&#(\d+);/g, (_, n) => n < 1114112 ? String.fromCodePoint(+n) : '').replace(/&#x([0-9a-f]+);/gi, (_, n) => parseInt(n, 16) < 1114112 ? String.fromCodePoint(parseInt(n, 16)) : '').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&(?:apos|rsquo|lsquo);/g, "'").replace(/&[lr]dquo;/g, '"').replace(/&[mn]dash;/g, '-').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const strip = h => ent(h.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
function toText(html) {
  const meta = p => { const tag = (html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*>`, 'i')) || [''])[0]; const m = tag.match(/content=(?:"([^"]*)"|'([^']*)')/i); return m ? ent(m[1] ?? m[2]) : ''; };
  let body = '', published = meta('article:published_time');
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) try {
    const walk = o => { if (Array.isArray(o)) return o.forEach(walk); if (o && typeof o === 'object') { if (typeof o.articleBody === 'string' && o.articleBody.length > body.length) body = strip(o.articleBody); if (!published && typeof o.datePublished === 'string') published = o.datePublished; if (o['@graph']) walk(o['@graph']); } }; walk(JSON.parse(m[1]));
  } catch {}
  if (body.length < 200) body = [...html.replace(/<(script|style|nav|footer|aside|form)\b[\s\S]*?<\/\1>/gi, '').matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(m => strip(m[1])).filter(x => x.length > 30).join('\n');
  return { title: (meta('og:title') || strip((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '')).slice(0, 300), published: (published.match(/^\d{4}-\d{2}-\d{2}/) || [''])[0], text: body.slice(0, 60000) };
}
module.exports = { get, toText, isPublic };
