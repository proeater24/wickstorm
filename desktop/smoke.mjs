import { readFileSync } from 'node:fs';
// Starts the built app and checks that its first screen shows and that the button goes on to the trading app.
// node smoke.mjs <path to the app>
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 9333;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const app = spawn(process.argv[2], [`--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'wickstorm-'))}`], { stdio: 'inherit' });
const where = async () => (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(t => t.type === 'page');
async function until(test) {
  for (let i = 0; i < 120; i++) {
    const page = await where().catch(() => null);
    if (page && test(page.url)) return page;
    await sleep(500);
  }
  throw new Error(`Waited a minute. The app shows: ${(await where().catch(() => null))?.url ?? 'nothing'}`);
}
try {
  const first = await until(url => /\/pages\/(tip|terms)\.html/.test(url));
  console.log('First screen:', first.url.split('/').at(-1));
  const socket = new WebSocket(first.webSocketDebuggerUrl);
  await new Promise(r => { socket.onopen = r; });
  // Test this checkout before /app/ goes live. Only the test session serves local assets.
  let seq = 0;
  const calls = new Map();
  function send(method, params) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      calls.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
  socket.onmessage = async event => {
    const msg = JSON.parse(event.data);
    if (msg.id) {
      const call = calls.get(msg.id);
      calls.delete(msg.id);
      if (msg.error) call.reject(new Error(msg.error.message));
      else call.resolve(msg.result);
      return;
    }
    if (msg.method !== 'Fetch.requestPaused') return;
    const { requestId, request } = msg.params;
    const route = new URL(request.url).pathname;
    if (route === '/api/player') {
      // No real account or network in this isolated renderer test.
      const payload = { id:'smoke', username:'test', game:null, revision:1 };
      await send('Fetch.fulfillRequest', { requestId, responseCode:200, responseHeaders:[{name:'Content-Type',value:'application/json'}], body:Buffer.from(JSON.stringify(payload)).toString('base64') });
      return;
    }
    const file = route === '/app/' ? 'index.html' : route.slice(5);
    if (route.startsWith('/app/') && /^[a-z0-9-]+[.][a-z0-9]+$/i.test(file) && types[file.split('.')[1]]) {
      const body = readFileSync(new URL('../site/app/' + file, import.meta.url)).toString('base64');
      await send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{name: 'Content-Type', value: types[file.split('.')[1]]}], body });
    } else await send('Fetch.failRequest', { requestId, errorReason: 'Failed' });
  };
  await send('Fetch.enable', { patterns: [{ urlPattern: 'https://wickstorm.vercel.app/*' }] });
  for (let i = 0; i < 100; i++) {
    const ready = await send('Runtime.evaluate', { expression: "document.readyState === 'complete' && !!document.querySelector('a.go')" });
    if (ready.result.value) break;
    if (i === 99) throw new Error('First screen did not finish loading');
    await sleep(200);
  }
  const clicked = await send('Runtime.evaluate', { userGesture: true, expression: "document.querySelector('a.go').click()" });
  if (clicked.exceptionDetails) throw new Error(clicked.exceptionDetails.exception?.description || 'Could not click start');
  const next = await until(url => url === 'https://wickstorm.vercel.app/app/');
  for (let i = 0; i < 40; i++) {
    const { result } = await send('Runtime.evaluate', { expression: "document.querySelectorAll('.row').length > 5 && typeof require === 'undefined'" });
    if (result.value) break;
    if (i === 39) throw new Error('Market did not open in the sandbox');
    await sleep(500);
  }
  console.log('Trading app:', next.url);
  socket.close();
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
}
app.kill();
setTimeout(() => process.exit(), 1000);
