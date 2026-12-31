// 휴대폰과 컴퓨터를 이어 주는 중계. 화면 파일은 public/ 에서 바로 서빙되고, 첫 화면(/)과 /api/* 만 여기로 온다.
// 기록은 두 브라우저가 QR 안의 열쇠로 암호화해 주고받는다. 이 코드는 내용을 볼 수 없고 저장하지도 않는다.
import { DurableObject } from 'cloudflare:workers';

const MAX_MESSAGE = 2 * 1024 * 1024;
const WAIT_FOR_PHONE = 10 * 60 * 1000;
const SESSION = 12 * 60 * 60 * 1000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname === '/') return home(request, env, url);
    // 배포할 때마다 바뀌는 값. 켜 둔 앱이 새 버전이 나왔는지 확인한다.
    if (pathname === '/api/version') return new Response(env.VERSION.id, { headers: { 'Cache-Control': 'no-store' } });
    const id = pathname.match(/^\/api\/pair\/([0-9a-f]{32})$/)?.[1];
    if (!id) return new Response('Not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
    return env.PAIRS.get(env.PAIRS.idFromName(id)).fetch(request);
  },
};

// http로 열면 QR 연결과 오프라인 사용이 안 되고 기록도 따로 저장되므로 https로 넘긴다.
// 방문한 방식은 Cloudflare가 붙이는 cf-visitor로 안다. 로컬 서버에는 없어서 넘기지 않는다.
async function home(request, env, url) {
  if (request.headers.get('cf-visitor')?.includes('"http"')) {
    url.protocol = 'https:';
    return Response.redirect(url.href, 301);
  }
  const page = await env.ASSETS.fetch(request);
  const response = new Response(page.body, page);
  response.headers.set('Strict-Transport-Security', 'max-age=31536000'); // 다음부터는 브라우저가 알아서 https로 연다
  return response;
}

// 연결 하나가 Durable Object 하나다. 컴퓨터(viewer)와 휴대폰(phone)이 한 대씩 들어온다.
export class Pair extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  others(role) {
    return this.ctx.getWebSockets(role === 'phone' ? 'viewer' : 'phone').filter((ws) => ws.readyState === 1);
  }

  async fetch(request) {
    const role = new URL(request.url).searchParams.get('role') === 'phone' ? 'phone' : 'viewer';
    const token = (request.headers.get('Sec-WebSocket-Protocol') ?? '').split(',')[1]?.trim() ?? '';
    const { 0: client, 1: server } = new WebSocketPair();
    const response = new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'budget' } });

    // 먼저 들어온 기기만 다시 들어올 수 있다. QR을 엿본 다른 기기는 자리를 빼앗지 못한다.
    const saved = await this.ctx.storage.get(role);
    const missing = role === 'phone' && !(await this.ctx.storage.get('viewer'));
    if (missing || !token || (saved && saved !== token)) {
      server.accept();
      server.close(missing ? 4004 : 4003);
      return response;
    }
    if (!saved) {
      await this.ctx.storage.put(role, token);
      await this.ctx.storage.setAlarm(Date.now() + (role === 'phone' ? SESSION : WAIT_FOR_PHONE));
    }

    for (const old of this.ctx.getWebSockets(role)) old.close(4000);
    this.ctx.acceptWebSocket(server, [role]);
    const others = this.others(role);
    for (const ws of others) ws.send('join');
    if (others.length) server.send('join');
    return response;
  }

  webSocketMessage(ws, message) {
    if (typeof message === 'string') return;
    if ((message.byteLength ?? message.size) > MAX_MESSAGE) return ws.close(1009);
    for (const other of this.others(this.ctx.getTags(ws)[0])) other.send(message);
  }

  webSocketClose(ws) {
    try { ws.close(); } catch { /* 이미 닫혔다 */ } // 응답해야 상대가 끊긴 것을 바로 안다
    const [role] = this.ctx.getTags(ws);
    if (this.ctx.getWebSockets(role).some((w) => w !== ws && w.readyState === 1)) return;
    for (const other of this.others(role)) other.send('leave');
  }

  webSocketError(ws) {
    this.webSocketClose(ws);
  }

  async alarm() {
    for (const ws of this.ctx.getWebSockets()) ws.close(4004);
    await this.ctx.storage.deleteAll();
  }
}
