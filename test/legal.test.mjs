import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {bundle,versions,legalDocs,approvedFor} from '../lib/legal.mjs';
import {submitWithLegal} from '../lib/legal-submit.mjs';
import {preview,publicKey,scope} from '../lib/receipt.mjs';
import {createRepository} from '../lib/postgrest-repository.mjs';

const {publicKey:pub,privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const key=publicKey(pub.export({type:'spki',format:'pem'}));
const event='fixture', env={EVENT_ID:event,LEGAL_APPROVED_EVENT:event,LEGAL_APPROVED_BUNDLE:bundle};
const compact=()=>randomUUID().replaceAll('-','');
const p={v:1,kid:key.kid,device:compact(),event,run:compact(),name:'Test Racer',ms:12345,at:Date.now()+1000,scope};
const raw=Buffer.from(JSON.stringify(p));
const receipt=raw.toString('base64url')+'.'+sign('sha256',raw,privateKey).toString('base64url');
const proof={rules:true,data:true,version:bundle};
const body={receipt,email:'racer@example.test',phone:'+12025550101',dateOfBirth:'1995-05-15',legal:proof};
const options={event,now:p.at+500};
const hash=createHash('sha256').update(raw).digest('hex');

test('approval is tied to the exact three documents, wording and event; missing or stale consent never writes',async()=>{
 assert.equal(legalDocs.length,3);
 assert.equal(approvedFor(env),true);
 assert.equal(approvedFor({...env,LEGAL_APPROVED_EVENT:'other'}),false);
 let writes=0;
 const repo={key:async()=>({public_pem:key.pem,active:true,device:p.device,event,not_before_ms:p.at-1}),status:async()=>writes?'saved':'new',
 insertWithLegal:async(payload,digest,contacts,legal)=>{writes++;assert.equal(payload.run,p.run);assert.equal(digest,hash);assert.equal(contacts.dateOfBirth,body.dateOfBirth);assert.deepEqual(legal,{bundle,rules:versions['velo-pravila'],privacy:versions['velo-privatnost'],protection:versions['velo-zastita']});}};
 assert.equal((await preview({receipt},repo,options)).saved,false);
 for(const invalid of [{receipt,email:body.email,phone:body.phone},{...body,legal:{...proof,rules:false}},{...body,legal:{...proof,data:'true'}},{...body,legal:{...proof,version:'a'.repeat(64)}},{...body,dob:'2000-01-01'},{...body,dateOfBirth:'2020-02-30'},{...body,dateOfBirth:'2020-05-15'},{...body,dateOfBirth:null}])await assert.rejects(submitWithLegal(invalid,repo,options,env));
 await assert.rejects(submitWithLegal(body,repo,options,{}),e=>e.status===503);
 await assert.rejects(submitWithLegal({...body,receipt:raw.toString('base64url')+'.'+receipt.split('.')[1].replace(/^./,'A')},repo,options,env));
 assert.equal(writes,0);
 await submitWithLegal(body,repo,options,env);
 await submitWithLegal({...body,email:'second@example.test'},repo,options,env);
 assert.equal(writes,1);
});

test('HTTP transport sends DOB and legal versions only in the new RPC',async()=>{
 let call;
 const token=[Buffer.from('{"alg":"HS256"}').toString('base64url'),Buffer.from('{"role":"service_role"}').toString('base64url'),Buffer.alloc(32).toString('base64url')].join('.');
 const repo=createRepository({env:{NEXT_PUBLIC_SUPABASE_URL:'https://supabase.example.test',NEXT_PUBLIC_SUPABASE_DB_SCHEMA:'velo-leaderboard',SUPABASE_SERVICE_ROLE_KEY:token},fetchImpl:async(url,opts)=>{call={url,body:JSON.parse(opts.body)};return Response.json('saved');}});
 await repo.insertWithLegal(p,hash,{email:body.email,phone:body.phone,dateOfBirth:body.dateOfBirth},{bundle,rules:versions['velo-pravila'],privacy:versions['velo-privatnost'],protection:versions['velo-zastita']});
 assert.match(call.url,/\/rpc\/submit_with_dob$/);assert.equal(call.body.dob,body.dateOfBirth);assert.equal(call.body.b,bundle);assert.equal(call.body.rv,versions['velo-pravila']);
 assert.equal(Object.hasOwn(call.body,'confirmed_at'),false);
});

test('003 is additive and rerunnable; writes confirmation and claim atomically; repeats and legacy stay unchanged',async()=>{
 const db=new PGlite();
 try{
  await db.exec('CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;');
  for(const file of ['001_official_qr','002_server_rpc','003_legal_confirmations','003_legal_confirmations'])await db.exec(readFileSync(new URL('../migrations/'+file+'.sql',import.meta.url),'utf8'));
  await db.query('SELECT alpine_qr_api.register_key($1,$2,$3,$4)',[key.kid,key.pem,p.device,event]);
  const base=[p.run,p.kid,p.device,event,p.name,p.ms,Date.now()+1000,p.scope,hash,body.email,body.phone];
  const args=[...base,bundle,versions['velo-pravila'],versions['velo-privatnost'],versions['velo-zastita']];
  const sql='SELECT alpine_qr_api.submit_with_legal('+args.map((_,i)=>'$'+(i+1)).join(',')+') AS result';
  await db.exec('SET ROLE anon');await assert.rejects(db.query(sql,args));await db.exec('RESET ROLE');
  await db.exec('SET ROLE service_role');
  assert.equal((await db.query(sql,[...base,null,...args.slice(12)])).rows[0].result,'rejected');
  assert.equal((await db.query(sql,args)).rows[0].result,'saved');
  const legacy=base.map((v,i)=>i===0?compact():v);
  await db.query('SELECT alpine_qr_api.submit('+legacy.map((_,i)=>'$'+(i+1)).join(',')+')',legacy);
  assert.equal((await db.query(sql,[...args.slice(0,9),'second@example.test',...args.slice(10,11),'a'.repeat(64),...args.slice(12)])).rows[0].result,'saved');
  assert.equal((await db.query(sql,[legacy[0],...args.slice(1)])).rows[0].result,'saved');
  await db.exec('RESET ROLE');
  const rows=(await db.query('SELECT email,legal_bundle,rules_accepted,data_consent,confirmed_at FROM "velo-leaderboard".qr_signed_claims ORDER BY confirmed_at NULLS LAST')).rows;
  assert.equal(rows.length,2);assert.equal(rows[0].email,body.email);assert.equal(rows[0].legal_bundle,bundle);assert.ok(rows[0].rules_accepted&&rows[0].data_consent&&rows[0].confirmed_at);
  assert.equal(rows[1].confirmed_at,null);assert.equal(rows[1].legal_bundle,null);
  assert.ok((await db.query('SELECT phone_number FROM "velo-leaderboard".entries')).rows.every(x=>x.phone_number===null));
 }finally{await db.close();}
});

test('DOB age is based on the Sarajevo calendar date of the signed finish',async()=>{
 const {validateDateOfBirth}=await import('../lib/date-of-birth.mjs');
 const before=Date.parse('2026-11-29T22:59:59Z'), on=before+1000;
 assert.throws(()=>validateDateOfBirth('2008-11-30',before),/18/);
 assert.equal(validateDateOfBirth('2008-11-30',on),'2008-11-30');
 assert.throws(()=>validateDateOfBirth('2008-11-31',on),/datum/);
 assert.throws(()=>validateDateOfBirth('2027-01-01',on),/datum/);
 assert.equal(validateDateOfBirth('2008-02-29',Date.parse('2026-02-28T10:00:00Z')),'2008-02-29');
});

test('004 is additive, preserves legacy and first submission, limits DOB to staff RPC and requires adult dates',async()=>{
 const db=new PGlite();
 try{
  await db.exec('CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;');
  const apply=async f=>db.exec(readFileSync(new URL('../migrations/'+f+'.sql',import.meta.url),'utf8'));
  for(const file of ['001_official_qr','002_server_rpc','003_legal_confirmations'])await apply(file);
  await db.query('SELECT alpine_qr_api.register_key($1,$2,$3,$4)',[key.kid,key.pem,p.device,event]);
  const base=[p.run,p.kid,p.device,event,p.name,p.ms,Date.now()+1000,p.scope,hash,body.email,body.phone];
  const args=[...base,bundle,versions['velo-pravila'],versions['velo-privatnost'],versions['velo-zastita'],body.dateOfBirth];
  const q=(name,params)=>db.query('SELECT alpine_qr_api.'+name+'('+params.map((_,i)=>'$'+(i+1)).join(',')+') AS result',params);
  const legacy=compact();
  assert.equal((await q('submit_with_legal',[legacy,...args.slice(1,-1)])).rows[0].result,'saved');
  for(let i=0;i<2;i++)await apply('004_date_of_birth');
  for(const role of ['anon','authenticated']){
   await db.exec('SET ROLE '+role);
   await assert.rejects(q('submit_with_dob',args));
   await assert.rejects(db.query('SELECT * FROM alpine_qr_api.list_scores_with_dob(0,50)'));
   await assert.rejects(db.query('SELECT date_of_birth FROM "velo-leaderboard".qr_signed_claims'));
   await db.exec('RESET ROLE');
  }
  await db.exec('SET ROLE service_role');
  for(const date of [null,'2020-05-15','infinity']) assert.equal((await q('submit_with_dob',[...args.slice(0,-1),date])).rows[0].result,'rejected');
  await assert.rejects(q('submit_with_dob',[...args.slice(0,-1),'2000-02-30']));
  assert.equal((await db.query('SELECT * FROM alpine_qr_api.list_scores_with_dob(0,50)')).rows.length,1);
  assert.equal((await q('submit_with_dob',args)).rows[0].result,'saved');
  assert.equal((await q('submit_with_dob',[...args.slice(0,-1),'1996-01-01'])).rows[0].result,'saved');
  assert.equal((await q('submit_with_dob',[legacy,...args.slice(1)])).rows[0].result,'saved');
  const scores=(await db.query("SELECT run_id, date_of_birth::text AS dob FROM alpine_qr_api.list_scores_with_dob(0,50)")).rows;
  assert.equal(scores.length,2);
  assert.equal(scores.find(x=>x.run_id.replaceAll('-','')===legacy).dob,null);
  assert.equal(scores.find(x=>x.run_id.replaceAll('-','')===p.run).dob,body.dateOfBirth);
  assert.equal((await db.query('SELECT * FROM alpine_qr_api.list_scores(0,50)')).fields.some(x=>x.name==='date_of_birth'),false);
  await db.exec('RESET ROLE');
  assert.equal((await db.query("SELECT confirmed_at,legal_bundle FROM \"velo-leaderboard\".qr_signed_claims WHERE run_id=$1",[p.run])).rows[0].legal_bundle,bundle);
  assert.equal((await db.query("SELECT 1 FROM information_schema.columns WHERE table_schema='velo-leaderboard' AND table_name='entries' AND column_name='date_of_birth'")).rows.length,0);
 }finally{await db.close();}
});
