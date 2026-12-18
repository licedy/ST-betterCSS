import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_PATH = path.join(__dirname, 'index.html');
const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';

const server = http.createServer((req, res) => {
  if (req.url && req.url !== '/' && req.url !== '/index.html' && !req.url.startsWith('/?')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  fs.readFile(HTML_PATH, 'utf8', (err, content) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Failed to load preview page');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(content);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`[ST-betterCSS Preview] Serving release page at http://${HOST}:${PORT}`);
});
