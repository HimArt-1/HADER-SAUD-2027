import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { EventEmitter } from 'node:events';
import handler from '../api/whatsapp';
import { createHttpWhatsAppGateway } from '../services/whatsappGateway';

function createMockRequest(options: {
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
}): IncomingMessage {
  const emitter = new EventEmitter() as any;
  emitter.url = options.url || '/api/whatsapp/status';
  emitter.method = options.method || 'GET';
  emitter.headers = {
    host: 'hader.saud.app',
    ...(options.headers || {}),
  };

  process.nextTick(() => {
    if (options.body) {
      const data = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
      emitter.emit('data', Buffer.from(data));
    }
    emitter.emit('end');
  });

  return emitter as IncomingMessage;
}

function createMockResponse(): {
  res: ServerResponse;
  getStatusCode: () => number;
  getHeader: (name: string) => string | undefined;
  getJSON: () => any;
  getText: () => string;
} {
  let statusCode = 200;
  const headers: Record<string, string> = {};
  let body = '';

  const res = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(code: number) {
      statusCode = code;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return this;
    },
    writeHead(code: number, hdrs?: Record<string, string>) {
      statusCode = code;
      if (hdrs) {
        Object.entries(hdrs).forEach(([k, v]) => {
          headers[k.toLowerCase()] = v;
        });
      }
      return this;
    },
    write(chunk: any) {
      body += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      return true;
    },
    end(chunk?: any) {
      if (chunk) {
        body += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      }
      return this;
    },
    headersSent: false,
  } as unknown as ServerResponse;

  return {
    res,
    getStatusCode: () => statusCode,
    getHeader: (name: string) => headers[name.toLowerCase()],
    getJSON: () => (body ? JSON.parse(body) : null),
    getText: () => body,
  };
}

describe('WhatsApp Proxy RBAC & Security Handler (api/whatsapp.ts)', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.NODE_ENV = 'production';
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('rejects unauthenticated request with 401 when no token is provided in production', async () => {
    const req = createMockRequest({
      url: '/api/whatsapp/status',
      headers: { host: 'hader.edu.sa' },
    });
    const { res, getStatusCode, getJSON } = createMockResponse();

    await handler(req, res);

    expect(getStatusCode()).toBe(401);
    const json = getJSON();
    expect(json.error).toMatch(/غير مصرح/);
  });

  it('rejects a session the database will not vouch for', async () => {
    // ولي أمر، أو جلسة منتهية، أو رمز مُلفَّق: في كل هذه الحالات ترفع
    // require_hader_survey_admin استثناءً داخل list_hader_surveys، فيصل الخطأ
    // إلى الوسيط. الدور لا يُقرأ من المتصفح أصلاً — القاعدة هي من تقرّره.
    process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'anon-key';

    let upstreamWasCalled = false;
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/rest/v1/rpc/list_hader_surveys')) {
        return new Response(
          JSON.stringify({ message: 'جلسة إدارة الاستبيانات غير صالحة أو منتهية' }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      upstreamWasCalled = true;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal('fetch', mockFetch);

    const req = createMockRequest({
      url: '/api/whatsapp/status',
      headers: { host: 'hader.edu.sa', 'x-hader-auth-token': 'expired-or-forged' },
    });
    const { res, getStatusCode, getJSON } = createMockResponse();

    await handler(req, res);

    expect(getStatusCode()).toBe(401);
    expect(getJSON().error).toMatch(/انتهت جلسة حاضر/);
    expect(upstreamWasCalled).toBe(false);
  });

  it('allows authorized roles (e.g. school_admin, admin) and forwards to upstream', async () => {
    process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'anon-key';
    process.env.WHATSAPP_SERVER_URL = 'http://127.0.0.1:5001';
    process.env.WHATSAPP_API_KEY = 'test-secret-key';

    let forwardedUpstreamUrl = '';
    let forwardedHeaders: Record<string, string> = {};

    const mockFetch = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('/rest/v1/rpc/list_hader_surveys')) {
        // جلسة إدارية صالحة: الدالة تردّ بلا خطأ
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      forwardedUpstreamUrl = url;
      forwardedHeaders = (init?.headers as Record<string, string>) || {};
      return new Response(
        JSON.stringify({ ok: true, state: 'ready', logged_in: true }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', mockFetch);

    const req = createMockRequest({
      url: '/api/whatsapp/status',
      headers: {
        host: 'hader.edu.sa',
        'x-hader-auth-token': 'a-valid-hader-admin-session',
      },
    });
    const { res, getStatusCode, getJSON } = createMockResponse();

    await handler(req, res);

    expect(getStatusCode()).toBe(200);
    const json = getJSON();
    expect(json.state).toBe('ready');
    expect(forwardedUpstreamUrl).toBe('http://127.0.0.1:5001/api/status');
    expect(forwardedHeaders['X-API-Key']).toBe('test-secret-key');
  });

  it('forwards streamed SSE events without changing their bytes', async () => {
    process.env.VITE_SUPABASE_URL = 'https://example.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'anon-key';
    process.env.WHATSAPP_SERVER_URL = 'http://127.0.0.1:5001';
    const frames = ['event: status\ndata: {"state":"ready"}\n\n', ': heartbeat\n\n'];
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes('/rest/v1/rpc/list_hader_surveys')) {
        return new Response('[]', { status: 200 });
      }
      expect(url).toBe('http://127.0.0.1:5001/api/events');
      return new Response(new ReadableStream({
        start(controller) {
          for (const frame of frames) controller.enqueue(new TextEncoder().encode(frame));
          controller.close();
        },
      }), { headers: { 'Content-Type': 'text/event-stream' } });
    });
    vi.stubGlobal('fetch', mockFetch);
    const req = createMockRequest({
      url: '/api/whatsapp/events',
      headers: { host: 'hader.edu.sa', 'x-hader-auth-token': 'test-admin-session' },
    });
    const { res, getStatusCode, getHeader, getText } = createMockResponse();
    const end = vi.spyOn(res, 'end');
    await handler(req, res);
    expect(getStatusCode()).toBe(200);
    expect(getHeader('Content-Type')).toBe('text/event-stream');
    expect(getText()).toBe(frames.join(''));
    expect(end).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('allows local dev loopback requests with admin_dev role', async () => {
    process.env.NODE_ENV = 'development';
    process.env.WHATSAPP_SERVER_URL = 'http://127.0.0.1:5001';

    let forwardedUpstreamUrl = '';
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      forwardedUpstreamUrl = url;
      return new Response(
        JSON.stringify({ ok: true, version: '3.0.0' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    vi.stubGlobal('fetch', mockFetch);

    const req = createMockRequest({
      url: '/api/whatsapp/status',
      headers: { host: 'localhost:3000' },
    });
    const { res, getStatusCode, getJSON } = createMockResponse();

    await handler(req, res);

    expect(getStatusCode()).toBe(200);
    expect(getJSON().version).toBe('3.0.0');
    expect(forwardedUpstreamUrl).toBe('http://127.0.0.1:5001/api/status');
  });
});

describe('the server key never reaches the browser', () => {
  const captureHeaders = () => {
    const seen: Array<Record<string, string>> = [];
    const fetcher = async (_input: RequestInfo | URL, init?: RequestInit) => {
      seen.push({ ...((init?.headers as Record<string, string>) ?? {}) });
      return new Response(JSON.stringify({ ok: true, state: 'idle' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    return { seen, fetcher };
  };

  it('omits X-API-Key when the app talks through the backend proxy', async () => {
    const { seen, fetcher } = captureHeaders();
    const gateway = createHttpWhatsAppGateway({
      baseUrl: '/api/whatsapp',
      apiKey: 'a-key-that-must-not-be-sent',
      fetcher: fetcher as typeof fetch,
    });

    await gateway.getStatus();

    expect(seen).toHaveLength(1);
    expect(Object.keys(seen[0])).not.toContain('X-API-Key');
  });

  it('still sends X-API-Key when talking to a bridge directly', async () => {
    const { seen, fetcher } = captureHeaders();
    const gateway = createHttpWhatsAppGateway({
      baseUrl: 'http://127.0.0.1:5001',
      apiKey: 'direct-bridge-key',
      fetcher: fetcher as typeof fetch,
    });

    await gateway.getStatus();

    expect(seen[0]['X-API-Key']).toBe('direct-bridge-key');
  });
});
