import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('migração, RLS, versões, relações e isolamento por conta', async () => {
  const pg=new PGlite();
  try {
    await pg.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated, anon;
      insert into auth.users values ('00000000-0000-0000-0000-000000000001'),
        ('00000000-0000-0000-0000-000000000002');
    `);
    await pg.exec(await readFile(new URL('../supabase/migrations/202612280001_sessao.sql',import.meta.url),'utf8'));
    await pg.exec("set role authenticated; select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false)");
    const apply=async changes=>(await pg.query('select public.sessao_apply_changes($1::jsonb) as result',[JSON.stringify(changes)])).rows[0].result;
    const change=(kind,id,payload,expected_version=0)=>({kind,id,payload,expected_version});
    assert.deepEqual(await apply([change('movies','m',{id:'m',title:'Filme'})]),{ok:true});
    assert.deepEqual(await apply([change('movies','m',{id:'m',title:'Antigo'})]),{ok:false});
    assert.deepEqual(await apply([change('sessions','s',{id:'s',movieId:'m'})]),{ok:true});
    await assert.rejects(()=>apply([change('movies','m',null,1)]),/Referência/);
    assert.equal((await pg.query("select version from public.sessao_records where kind='movies'")).rows[0].version,1);
    await assert.rejects(()=>pg.exec("insert into public.sessao_records(user_id,kind,entity_id,version,deleted) values ('00000000-0000-0000-0000-000000000001','movies','x',1,true)"),/permission denied/);
    await pg.exec("select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false)");
    assert.equal((await pg.query('select * from public.sessao_records')).rows.length,0);
    assert.deepEqual(await apply([change('movies','m',{id:'m',title:'Outro'})]),{ok:true});
    await pg.exec("select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false)");
    assert.deepEqual(await apply([change('sessions','s',null,1),change('movies','m',null,1)]),{ok:true});
    assert.equal((await pg.query('select * from public.sessao_records where deleted')).rows.length,2);
    assert.equal((await pg.query('select public.sessao_consume_tmdb_quota() as ok')).rows[0].ok,true);
    await pg.exec('reset role; set role anon');
    await assert.rejects(()=>pg.query('select * from public.sessao_records'),/permission denied/);
    await assert.rejects(()=>pg.query("select public.sessao_apply_changes('[]')"),/permission denied/);
  } finally { await pg.close(); }
});
