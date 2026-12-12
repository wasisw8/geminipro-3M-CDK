const ALLOWED_PATHS = new Set([
  '/status',
  '/key',
  '/tasks',
  '/key/replace',
  '/key/batch-replace',
]);

interface CfContext {
  request: Request;
  params: { path?: string | string[] };
}

export async function onRequest(context: CfContext): Promise<Response> {
  const { request, params } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  const rawPath = Array.isArray(params.path) ? params.path.join('/') : params.path || '';
  const apiPath = `/${rawPath.replace(/^\/+/, '')}`;

  if (!ALLOWED_PATHS.has(apiPath)) {
    return new Response(JSON.stringify({ error: 'Invalid API path', code: 'invalid_path' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const reqUrl = new URL(request.url);
  const query =
    apiPath === '/tasks' && reqUrl.searchParams.get('view') === 'stored' ? '?view=stored' : '';

  const headers = new Headers();
  headers.set('Accept', 'application/json');
  for (const name of ['X-Access-Key', 'Idempotency-Key', 'X-Replacement-Password', 'Content-Type']) {
    const val = request.headers.get(name);
    if (val) headers.set(name, val);
  }

  const init: RequestInit = {
    method: request.method,
    headers,
  };

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.text();
  }

  const upstream = await fetch(
    `https://get-gemini.lemonycoconut.chatgpt.site/api${apiPath}${query}`,
    init
  );
  const bodyText = await upstream.text();

  return new Response(bodyText, {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, max-age=0',
    },
  });
}
