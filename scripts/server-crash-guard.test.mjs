// A malformed request must get an answer, not stop the server.
//   node --test scripts/server-crash-guard.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { handleRepertoryApi } from '../server/repertoryApi.js';

function rawRequest(port, line) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write(`${line}\r\nHost: localhost\r\nConnection: close\r\n\r\n`));
    let data = '';
    socket.on('data', c => { data += c; });
    socket.on('end', () => resolve(data));
    socket.on('error', reject);
  });
}

test('requests for // and /// get a 400 answer and the server keeps running', async () => {
  const rejections = [];
  const onRejection = (e) => rejections.push(e);
  process.on('unhandledRejection', onRejection);
  const server = http.createServer((req, res) => {
    handleRepertoryApi(req, res, () => { res.statusCode = 404; res.end('static'); });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    for (const path of ['//', '///', '//[']) {
      const answer = await rawRequest(port, `GET ${path} HTTP/1.1`);
      assert.match(answer, /^HTTP\/1\.1 400/, path);
      assert.match(answer, /BAD_URL/);
    }
    const health = await rawRequest(port, 'GET /api/health HTTP/1.1');
    assert.match(health, /^HTTP\/1\.1 200/, 'server still answers after the bad requests');
    await new Promise(r => setTimeout(r, 50));
    assert.equal(rejections.length, 0, 'no unhandled promise rejection');
  } finally {
    process.off('unhandledRejection', onRejection);
    await new Promise(r => server.close(r));
  }
});
