import test from 'node:test';
import assert from 'node:assert/strict';
import { recordKey as key, fingerprint, reconcile, validReferences, snapshotBackup } from '../src/cloud.js';

const movie = (id, title) => ({ id, title });
const remote = (version, value) => ({ version, value });

test('hash ignora a ordem das propriedades', async () => {
  assert.equal(await fingerprint({ a: 1, b: 2 }), await fingerprint({ b: 2, a: 1 }));
});
test('primeira sincronização envia dados locais e recebe dados remotos', async () => {
  const a=key('movies','a'), b=key('movies','b');
  const plan=await reconcile(new Map([[a,movie('a','A')]]),new Map([[b,remote(1,movie('b','B'))]]));
  assert.equal(plan.target.size,2);
  assert.deepEqual(plan.changes,[{kind:'movies',id:'a',payload:movie('a','A'),expected_version:0}]);
});
test('edições concorrentes exigem escolha, inclusive exclusões', async () => {
  const k=key('movies','a'), original=movie('a','Original');
  const base={ [k]:{version:1,hash:await fingerprint(original)} };
  const local=new Map([[k,movie('a','Local')]]), cloud=new Map([[k,remote(2,null)]]);
  const plan=await reconcile(local,cloud,base);
  assert.deepEqual(plan.conflicts,[k]);
  assert.equal((await reconcile(local,cloud,base,'cloud')).target.size,0);
  assert.equal((await reconcile(local,cloud,base,'local')).changes[0].expected_version,2);
});
test('confirmação perdida após gravação não cria conflito falso', async () => {
  const k=key('movies','a'), v=movie('a','Novo');
  const base={ [k]:{version:1,hash:await fingerprint(movie('a','Antigo'))} };
  const plan=await reconcile(new Map([[k,v]]),new Map([[k,remote(2,v)]]),base);
  assert.equal(plan.conflicts.length,0);assert.equal(plan.changes.length,0);
});
test('detecta referências quebradas e permite recuperar a coleção inteira', async () => {
  const m=key('movies','a'), s=key('sessions','s'), v=movie('a','A'), session={id:'s',movieId:'a'};
  const base={ [m]:{version:1,hash:await fingerprint(v)} };
  const local=new Map([[m,v],[s,session]]), cloud=new Map([[m,remote(2,null)]]);
  assert.equal((await reconcile(local,cloud,base)).invalid,true);
  const restored=await reconcile(local,cloud,base,'localAll');
  assert.equal(restored.invalid,false);assert.equal(validReferences(restored.target),true);
  assert.equal(snapshotBackup(restored.target).sessions.length,1);
});
test('exclusão remota propagada quando local está intacto', async () => {
  const k=key('movies','a'), v=movie('a','A');
  const plan=await reconcile(new Map([[k,v]]),new Map([[k,remote(2,null)]]),
    {[k]:{version:1,hash:await fingerprint(v)}});
  assert.equal(plan.target.size,0);assert.equal(plan.changes.length,0);assert.equal(plan.conflicts.length,0);
});
