// Local-only HTTP proxy: destinations are restricted to the course application.
const http = require('http');
const net = require('net');
const allowed = new Set(['172.17.187.10:80', '172.17.187.20:8002']);
const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url); } catch { res.writeHead(400).end(); return; }
  if (url.protocol !== 'http:' || !allowed.has(`${url.hostname}:${url.port || 80}`)) {
    res.writeHead(403).end('Course application destinations only'); return;
  }
  const headers = {...req.headers};
  delete headers['proxy-connection'];
  const upstream = http.request(url, {method: req.method, headers}, incoming => {
    res.writeHead(incoming.statusCode, incoming.headers); incoming.pipe(res);
  });
  upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
  req.pipe(upstream);
});
server.on('connect', (req, client, head) => {
  if (!allowed.has(req.url)) { client.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
  const [host, port] = req.url.split(':');
  const upstream = net.connect(Number(port), host, () => {
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head.length) upstream.write(head);
    client.pipe(upstream); upstream.pipe(client);
  });
  upstream.on('error', () => client.destroy()); client.on('error', () => upstream.destroy());
});
server.listen(18888, '0.0.0.0');
