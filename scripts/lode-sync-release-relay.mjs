import http from 'node:http';
import { createInterface } from 'node:readline';

const upstream = { hostname: '127.0.0.1', port: 54321 };
const relayPort = 54331;
const uploadPrefix = '/storage/v1/upload/resumable/';
const cutAfterBytes = 64 * 1024;
let fault;
let interruptedUpload;

function faultFor(request) {
  const path = request.url.split('?')[0];
  if (request.method === 'POST' && path === '/rest/v1/rpc/lode_sync_push') return 'drop-ack';
  if (request.method === 'PATCH' && path.startsWith(uploadPrefix) && Number(request.headers['upload-offset']) > 0) {
    return 'cut-upload';
  }
}

function finishFault(current, message) {
  current.phase = 'blocked';
  console.log(message);
}

const server = http.createServer((request, response) => {
  const current = fault?.kind === faultFor(request) ? fault : undefined;
  if (current && current.phase !== 'armed') {
    request.socket.destroy();
    return;
  }
  if (current) current.phase = 'active';
  const uploadPath = request.url.split('?')[0];
  const resuming = !current && request.method === 'PATCH' && uploadPath === interruptedUpload;

  const forwarded = http.request({
    ...upstream,
    method: request.method,
    path: request.url,
    headers: { ...request.headers, host: upstream.hostname + ':' + upstream.port },
  }, async (reply) => {
    reply.on('error', (error) => response.destroy(error));
    if (current?.kind === 'drop-ack') {
      try {
        const chunks = [];
        for await (const chunk of reply) chunks.push(chunk);
        const accepted = reply.statusCode === 200 &&
          JSON.parse(Buffer.concat(chunks).toString('utf8')).status === 'accepted';
        finishFault(current, accepted
          ? 'ACK DROPPED: backend accepted a write; response withheld.'
          : 'FAULT FAILED: the backend did not accept the selected write.');
      } catch {
        finishFault(current, 'FAULT FAILED: could not verify the backend acknowledgment.');
      }
      response.destroy();
      return;
    }
    if (current) finishFault(current, 'FAULT FAILED: upload ended before the cut point.');
    if (resuming && reply.statusCode === 204) {
      console.log(`UPLOAD RESUMED: Storage accepted PATCH at byte ${Number(request.headers['upload-offset'])} on the interrupted transfer.`);
      interruptedUpload = undefined;
    }
    response.writeHead(reply.statusCode, reply.headers);
    reply.pipe(response);
  });

  forwarded.on('error', () => {
    if (current?.phase === 'active') {
      finishFault(current, 'FAULT FAILED: upstream closed before the requested fault.');
    }
    response.destroy();
  });
  response.on('close', () => {
    if (!response.writableFinished) forwarded.destroy();
  });
  request.on('error', () => forwarded.destroy());

  if (current?.kind !== 'cut-upload') {
    request.pipe(forwarded);
    return;
  }

  void (async () => {
    let sent = 0;
    try {
      for await (const chunk of request) {
        const part = chunk.subarray(0, cutAfterBytes - sent);
        await new Promise((resolve, reject) => {
          forwarded.write(part, (error) => error ? reject(error) : resolve());
        });
        sent += part.length;
        if (sent === cutAfterBytes) {
          interruptedUpload = uploadPath;
          finishFault(current, `UPLOAD CUT: forwarded 64 KiB at byte ${Number(request.headers['upload-offset'])}, then closed both connections.`);
          forwarded.destroy();
          response.destroy();
          return;
        }
      }
      forwarded.end();
    } catch {
      if (current.phase === 'active') finishFault(current, 'FAULT FAILED: upload closed before 64 KiB.');
      forwarded.destroy();
      response.destroy();
    }
  })();
});

// Forward the realtime WebSocket handshake and stream to the same disposable stack.
server.on('upgrade', (request, client, head) => {
  const forwarded = http.request({
    ...upstream,
    path: request.url,
    headers: { ...request.headers, host: upstream.hostname + ':' + upstream.port },
  });
  forwarded.on('upgrade', (reply, socket, initial) => {
    const headers = Object.entries(reply.headers).map(([name, value]) => name + ': ' + value);
    client.write(['HTTP/1.1 101 Switching Protocols', ...headers, '', ''].join('\r\n'));
    if (initial.length) client.write(initial);
    if (head.length) socket.write(head);
    socket.on('error', () => client.destroy());
    socket.on('close', () => client.destroy());
    client.on('close', () => socket.destroy());
    client.pipe(socket).pipe(client);
  });
  forwarded.on('response', (reply) => {
    reply.resume();
    client.destroy();
  });
  client.on('error', () => forwarded.destroy());
  forwarded.on('error', () => client.destroy());
  forwarded.end();
});

server.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
  controls.close();
});
server.listen(relayPort, '127.0.0.1', () => {
  console.log('Android Sync relay listening on 127.0.0.1:54331.');
  console.log('Commands: drop-ack, cut-upload, resume.');
});

const controls = createInterface({ input: process.stdin });
controls.on('line', (line) => {
  const command = line.trim();
  if (fault?.phase === 'active') {
    console.log('Wait for the current fault to finish.');
  } else if (command === 'resume') {
    fault = undefined;
    console.log('Traffic resumed.');
  } else if (['drop-ack', 'cut-upload'].includes(command)) {
    fault = { kind: command, phase: 'armed' };
    console.log('Armed ' + command + '.');
  } else {
    console.log('Commands: drop-ack, cut-upload, resume.');
  }
});
controls.on('close', () => server.close());
