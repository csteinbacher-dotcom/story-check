// A front door that holds no data: every page forwards to REDIRECT_TO. Used to give a private app a short address.
const http = require('http');
const to = new URL(process.env.REDIRECT_TO); if (to.protocol !== 'https:') throw new Error('REDIRECT_TO must start with https://');
http.createServer((q, r) => {
  if (q.url === '/healthz') { r.writeHead(200, { 'content-type': 'text/plain' }); return r.end('ok'); }
  r.writeHead(302, { location: to.origin + '/', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); r.end();
}).listen(process.env.PORT || 8080, () => console.log('forwarding'));
