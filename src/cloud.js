import { createClient } from '@supabase/supabase-js';

// A chave publicável é destinada ao navegador. Segredos ficam nas Edge Functions.
const url = (import.meta.env?.VITE_SUPABASE_URL || 'https://abtikeyekyzlwmvaxoyd.supabase.co').trim().replace(/\/$/, '');
const key = (import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_0iayksT-nKfcHBwCBEeE-A_AYMQFjt1').trim();
function publicKey(k) {
  if (k.startsWith('sb_publishable_')) return true;
  try {
    return JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'anon';
  } catch { return false; }
}
export const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) && publicKey(key);
export const localMode = import.meta.env?.DEV === true && import.meta.env?.VITE_LOCAL_MODE === 'true';
export const supabase = configured ? createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
}) : null;

export async function tmdbFetch(path, signal) {
  if (!supabase) throw new Error('Configure o Supabase para usar a busca do TMDB.');
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session) throw new Error('Entre na sua conta para consultar o TMDB.');
  const target = new URL(url + '/functions/v1/tmdb');
  target.searchParams.set('route', path);
  let response;
  try {
    response = await fetch(target, {
      headers: { apikey: key, Authorization: 'Bearer ' + session.access_token },
      signal: signal || AbortSignal.timeout(20000),
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error('Sem conexão com o serviço do TMDB.');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.error || 'O serviço do TMDB não respondeu.');
  return body;
}

export const kinds = ['movies', 'covers', 'sessions', 'lists'];
export const recordKey = (kind, id) => JSON.stringify([kind, id]);
export const splitKey = key => JSON.parse(key);
function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort()
    .map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
export async function fingerprint(value) {
  if (value == null) return null;
  const bytes = new TextEncoder().encode(canonical(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
export async function readRemote() {
  const records = new Map();
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase.from('sessao_records')
      .select('kind,entity_id,payload,version,deleted')
      .order('kind').order('entity_id').range(offset, offset + 499)
      .abortSignal(AbortSignal.timeout(20000));
    if (error) throw new Error('Não foi possível ler a nuvem: ' + error.message);
    for (const row of data) records.set(recordKey(row.kind, row.entity_id), {
      version: Number(row.version), value: row.deleted ? null : row.payload,
    });
    if (data.length < 500) break;
  }
  return records;
}
export async function pushRemote(changes) {
  // Dependências entram antes dos filhos e saem depois deles.
  const priority = c => c.payload != null ? (c.kind === 'movies' ? 0 : 1) : (c.kind === 'movies' ? 3 : 2);
  const ordered = [...changes].sort((a,b) => priority(a) - priority(b));
  let batch = [], size = 0;
  async function send() {
    if (!batch.length) return true;
    const { data, error } = await supabase.rpc('sessao_apply_changes', { changes: batch })
      .abortSignal(AbortSignal.timeout(30000));
    if (error) throw new Error('Não foi possível gravar na nuvem: ' + error.message);
    batch = []; size = 0;
    return data?.ok === true;
  }
  const encoder = new TextEncoder();
  for (const change of ordered) {
    const bytes = encoder.encode(JSON.stringify(change)).length;
    if (batch.length && (batch.length >= 100 || size + bytes > 2_000_000)) {
      if (!await send()) return false;
    }
    batch.push(change); size += bytes;
  }
  return await send();
}
export function validReferences(records) {
  const exists = (kind, id) => records.has(recordKey(kind, id));
  for (const [key, value] of records) {
    const [kind, id] = splitKey(key);
    if (!value || value.id !== id || !kinds.includes(kind)) return false;
    if (kind === 'covers' && !exists('movies', id)) return false;
    if (kind === 'sessions' && !exists('movies', value.movieId)) return false;
    if (kind === 'lists' && (!Array.isArray(value.movieIds) || value.movieIds.some(x => !exists('movies', x)))) return false;
  }
  return true;
}

// Base contém o último hash e a última versão confirmados para cada registro.
export async function reconcile(local, remote, base = {}, choice = null) {
  const keys = new Set([...local.keys(), ...remote.keys(), ...Object.keys(base)]);
  const target = new Map(), conflicts = [], hashes = new Map();
  for (const key of keys) {
    const lv = local.get(key) ?? null, rv = remote.get(key)?.value ?? null;
    const lh = await fingerprint(lv), rh = await fingerprint(rv);
    hashes.set(key, { lh, rh });
    const b = base[key] || { version: 0, hash: null };
    const lc = lh !== b.hash, rc = (remote.get(key)?.version || 0) !== b.version;
    const conflict = lc && rc && lh !== rh;
    if (conflict) conflicts.push(key);
    const value = conflict ? (choice === 'cloud' ? rv : lv) : lc ? lv : rv;
    if (value != null) target.set(key, value);
  }
  if (choice === 'localAll') {
    target.clear(); for (const [k, v] of local) target.set(k, v);
  } else if (choice === 'cloudAll') {
    target.clear(); for (const [k, r] of remote) if (r.value != null) target.set(k, r.value);
  }
  const invalid = !validReferences(target);
  const changes = [];
  for (const key of keys) {
    const value = target.get(key) ?? null, r = remote.get(key);
    const oldHash = hashes.get(key).rh, newHash = await fingerprint(value);
    if (newHash !== oldHash) {
      const [kind, id] = splitKey(key);
      changes.push({ kind, id, payload: value, expected_version: r?.version || 0 });
    }
  }
  return { target, conflicts, invalid, changes };
}
export function snapshotBackup(records) {
  const result = { app: 'sessao', version: 1, exportedAt: new Date().toISOString(),
    movies: [], covers: [], sessions: [], lists: [] };
  for (const [key, value] of records) {
    const [kind] = splitKey(key);
    if (kinds.includes(kind) && value != null) result[kind].push(value);
  }
  return result;
}
