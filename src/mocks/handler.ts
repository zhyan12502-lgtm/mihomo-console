import { createMockData } from './data';
const data = createMockData();
export async function mockRequest(path: string, init: RequestInit): Promise<Response> {
  await new Promise<void>((resolve, reject) => {
    if (init.signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      init.signal?.removeEventListener('abort', abort);
      resolve();
    }, 160);
    init.signal?.addEventListener('abort', abort, { once: true });
  });
  const method = init.method || 'GET';
  const json = (body: unknown) => Response.json(body);
  if (path === '/version') return json({ version: 'demo · v0.5.1' });
  const url = new URL(path, 'http://mock');
  path = url.pathname;
  if (path === '/providers/proxies')
    return json({
      providers: { demo: { proxies: Object.values(data.proxies).filter((proxy) => !proxy.all) } },
    });
  if (path === '/connections' && method === 'DELETE') {
    data.snapshot.connections = [];
    return new Response(null, { status: 204 });
  }
  if ((path.startsWith('/proxies/') || path.startsWith('/group/')) && path.endsWith('/delay')) {
    const groupTest = path.startsWith('/group/');
    const name = decodeURIComponent(
      path.slice(groupTest ? '/group/'.length : '/proxies/'.length, -'/delay'.length),
    );
    const names = groupTest ? data.proxies[name]?.all || [] : [name];
    const delays = Object.fromEntries(names.map((node, index) => [node, 38 + index * 71]));
    for (const [node, delay] of Object.entries(delays)) {
      if (data.proxies[node])
        data.proxies[node].history = [{ time: new Date().toISOString(), delay }];
    }
    return json(groupTest ? delays : { delay: delays[name] });
  }
  if (path === '/proxies') return json({ proxies: data.proxies });
  if (path === '/connections' && method === 'GET') return json(data.snapshot);
  if (path.startsWith('/proxies/')) {
    const name = decodeURIComponent(path.slice('/proxies/'.length));
    const proxy = data.proxies[name];
    if (!proxy) return new Response(null, { status: 404 });
    if (method === 'PUT') {
      const payload = JSON.parse(String(init.body)) as { name: string };
      if (proxy.type !== 'Selector' || !proxy.all?.includes(payload.name))
        return new Response(null, { status: 400 });
      proxy.now = payload.name;
      return new Response(null, { status: 204 });
    }
    return json(proxy);
  }
  if (path.startsWith('/connections/') && method === 'DELETE') {
    const id = decodeURIComponent(path.slice('/connections/'.length));
    data.snapshot.connections = data.snapshot.connections.filter((c) => c.id !== id);
    return new Response(null, { status: 204 });
  }
  return new Response(null, { status: 404 });
}
