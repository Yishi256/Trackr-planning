// Small local file server: `npm start`, then open http://localhost:8080
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const FILES = {
  '/': ['index.html', 'text/html'],
  '/index.html': ['index.html', 'text/html'],
  '/styles.css': ['styles.css', 'text/css'],
  '/js/engine.js': ['js/engine.js', 'text/javascript'],
  '/js/holidays.js': ['js/holidays.js', 'text/javascript'],
  '/js/app.js': ['js/app.js', 'text/javascript'],
};
const port = process.env.PORT || 8080;

http.createServer((req, res) => {
  const file = FILES[req.url.split('?')[0]];
  if (!file) return res.writeHead(404).end('Not found');
  res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8`, 'Cache-Control': 'no-store' });
  fs.createReadStream(path.join(__dirname, file[0])).pipe(res);
}).listen(port, () => console.log(`HA Planner: http://localhost:${port}`));
