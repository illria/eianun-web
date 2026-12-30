import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, resolve, relative, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../dist-static');
const cliPort = process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : undefined;
const port = Number(cliPort ?? process.env.PORT ?? 4173);
const host = process.env.HOST || '127.0.0.1';
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid preview port');
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.ico': 'image/x-icon'
};
const safePath = pathname => {
  const decoded = decodeURIComponent(pathname);
  if (decoded.includes('\0') || decoded.includes('\\')) throw new Error('Invalid path');
  const f = resolve(root, '.' + decoded);
  const rel = relative(root, f);
  if (rel === '..' || rel.startsWith('..' + sep)) throw new Error('Invalid path');
  return f;
};
const send = (req, res, status, body, mime) => {
  res.writeHead(status, {
    'Content-Type': mime, 'Content-Length': body.length,
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://i.ytimg.com https://img.youtube.com https://i9.ytimg.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    'X-Frame-Options': 'DENY',
    'Cache-Control': 'no-cache'
  });
  res.end(req.method === 'HEAD' ? undefined : body);
};
await stat(resolve(root, 'index.html')).catch(() => {throw new Error('Build the website first: npm run build');});
createServer(async (req, res) => {
  if (!['GET','HEAD'].includes(req.method)) {
    res.setHeader('Allow','GET, HEAD');
    return send(req,res,405,Buffer.from('Method Not Allowed'),'text/plain; charset=utf-8');
  }
  try {
    const url = new URL(req.url, 'http://localhost');
    let file = safePath(url.pathname);
    const info = await stat(file);
    if (info.isDirectory()) {
      if (!url.pathname.endsWith('/')) {
        res.writeHead(308,{'Location':url.pathname + '/' + url.search});
        return res.end();
      }
      file = resolve(file,'index.html');
    }
    const bytes = await readFile(file);
    return send(req,res,200,bytes,types[extname(file)] || 'application/octet-stream');
  } catch {
    const body = await readFile(resolve(root,'404.html')).catch(()=>Buffer.from('Page not found'));
    return send(req,res,404,body,'text/html; charset=utf-8');
  }
}).listen(port,host,()=>console.log(`EIANUN V2 preview: http://${host}:${port}/`));
