import { createClient } from 'npm:@supabase/supabase-js@2';

const origins = (Deno.env.get('APP_ORIGIN') || '').split(',').map(x => x.trim()).filter(Boolean);
const token = Deno.env.get('TMDB_TOKEN');
const allowedUser = Deno.env.get('TMDB_ALLOWED_USER_ID');
const projectUrl = Deno.env.get('SUPABASE_URL')!;
const keys = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}');
const publicKey = keys.default || Object.values(keys)[0] || Deno.env.get('SUPABASE_ANON_KEY');

Deno.serve(async req => {
  const origin = req.headers.get('origin') || '';
  const headers = {
    'Access-Control-Allow-Origin': origins.includes(origin) ? origin : 'null',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Vary': 'Origin',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
  };
  const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers });
  if (!origins.includes(origin)) return json(403, { error: 'Origem não autorizada.' });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'GET') return json(405, { error: 'Método não permitido.' });
  if (!token || !publicKey) return json(503, { error: 'Configure os segredos do TMDB no Supabase.' });
  const jwt = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!jwt) return json(401, { error: 'Entre na sua conta.' });
  try {
    const client = createClient(projectUrl, String(publicKey), {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: 'Bearer ' + jwt } },
    });
    const { data: { user }, error: authError } = await client.auth.getUser(jwt);
    if (authError || !user || (allowedUser && user.id !== allowedUser))
      return json(401, { error: 'Conta não autorizada.' });
    const route = new URL(req.url).searchParams.get('route') || '';
    const parsed = new URL(route, 'https://internal.invalid');
    if (parsed.origin !== 'https://internal.invalid') return json(400, { error: 'Rota inválida.' });
    let upstream = '';
    if (parsed.pathname === '/api/search' || parsed.pathname === '/api/collection-search') {
      const q = (parsed.searchParams.get('q') || '').trim().slice(0, 200);
      if (!q) return json(400, { error: 'Informe um título.' });
      const type = parsed.pathname === '/api/search' ? 'movie' : 'collection';
      const params = new URLSearchParams({ language: 'pt-BR', query: q, include_adult: 'false' });
      upstream = '/search/' + type + '?' + params;
    } else {
      const match = parsed.pathname.match(/^\/api\/(movie|collection)\/(\d{1,10})$/);
      if (!match) return json(400, { error: 'Rota inválida.' });
      upstream = '/' + match[1] + '/' + match[2] + '?language=pt-BR' +
        (match[1] === 'movie' ? '&append_to_response=credits' : '');
    }
    const { data: permitted, error: quotaError } = await client.rpc('sessao_consume_tmdb_quota');
    if (quotaError) return json(503, { error: 'Aplique a migração do banco antes de usar o TMDB.' });
    if (!permitted) return json(429, { error: 'Limite de buscas atingido. Aguarde um minuto e tente novamente.' });
    const response = await fetch('https://api.themoviedb.org/3' + upstream, {
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return json(response.status === 429 ? 429 : 502, {
      error: response.status === 401 ? 'O TMDB recusou o token configurado.' : 'Falha ao consultar o TMDB.',
    });
    return new Response(await response.text(), { status: 200, headers });
  } catch {
    return json(502, { error: 'Não foi possível consultar o TMDB agora.' });
  }
});
