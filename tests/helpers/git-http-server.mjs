// A local Git smart-HTTP server for helper tests. It serves the bare repos under argv[2] through
// `git http-backend`, answers 401 to any request without the Basic sign-in argv[3] (user:password),
// and prints the port it listens on.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';

const [root, signIn] = process.argv.slice(2);
const expected = `Basic ${Buffer.from(signIn).toString('base64')}`;
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

const server = createServer((req, res) => {
  if (req.headers.authorization !== expected) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="test"' });
    res.end();
    return;
  }
  const url = new URL(req.url, 'http://127.0.0.1');
  const cgi = spawn('git', ['http-backend'], {
    env: {
      ...env,
      GIT_PROJECT_ROOT: root,
      GIT_HTTP_EXPORT_ALL: '1',
      REQUEST_METHOD: req.method,
      PATH_INFO: decodeURIComponent(url.pathname),
      QUERY_STRING: url.search.slice(1),
      CONTENT_TYPE: req.headers['content-type'] ?? '',
      ...(req.headers['content-length'] ? { CONTENT_LENGTH: req.headers['content-length'] } : {}),
      HTTP_CONTENT_ENCODING: req.headers['content-encoding'] ?? '',
      GIT_PROTOCOL: req.headers['git-protocol'] ?? '',
      REMOTE_USER: 'test',
      REMOTE_ADDR: '127.0.0.1',
    },
  });
  req.pipe(cgi.stdin);
  const chunks = [];
  cgi.stdout.on('data', (chunk) => chunks.push(chunk));
  cgi.on('close', () => {
    const out = Buffer.concat(chunks);
    const text = out.toString('latin1');
    const end = /\r?\n\r?\n/.exec(text);
    const head = end ? text.slice(0, end.index) : '';
    const body = end ? out.subarray(end.index + end[0].length) : out;
    let status = 200;
    const headers = {};
    for (const line of head.split(/\r?\n/)) {
      const [name, ...rest] = line.split(':');
      const value = rest.join(':').trim();
      if (/^status$/i.test(name)) status = Number.parseInt(value, 10);
      else if (name) headers[name] = value;
    }
    res.writeHead(status, headers);
    res.end(body);
  });
});

server.listen(0, '127.0.0.1', () => {
  process.stdout.write(`${server.address().port}\n`);
});
