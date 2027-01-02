import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
import {createPersonalMemoryStore} from '../personalMemoryStore.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=x=>createHash('sha256').update(x).digest('hex');
const A=id(1),B=id(2);const state={};const allCats=['life_event','identity_context','role_relationship','communication_preference','value_goal','interest_resource','life_background'];
const db=new PGlite();await db.exec('CREATE SCHEMA ef_quiz_account_dev; CREATE TABLE ef_quiz_account_dev.account(id uuid PRIMARY KEY)');await db.query('INSERT INTO ef_quiz_account_dev.account VALUES($1),($2)',[A,B]);await db.exec(await readFile(new URL('../personal-memory.candidate.sql',import.meta.url),'utf8'));
const sourceOwners=new Map(), revoked=new Set();
const create=(a,n,field,category,quote,extra={})=>{
 const source={account_id:a,role:'user',source_ref:id(n+1000),conversation_id:id(n+2000),turn_id:id(n+3000),message_id:id(n+4000),source_version:'v1',quote,quote_hash:sha(quote)};
 sourceOwners.set(source.turn_id,a);sourceOwners.set(source.source_ref,a);
 return {memory_id:id(n),memory_key:sha(a+'/'+field),category,value:{field,description:quote},excerpt:quote,origin:'user_report',observed_at:'2027-01-02T00:00:00Z',temporal_precision:'day',sensitivity:'ordinary',source,...extra};
};
const store=createPersonalMemoryStore({transaction:fn=>db.transaction(fn),authorize:async(tx,p)=>[A,B].includes(p)?{account_id:p}:null,
 validateConsent:async(tx,auth,p)=>p?.explicit===true&&p.owner===auth.account_id?p:null,
 validateSource:async(tx,auth,p)=>p?.durable!==false&&p?.source?.account_id===auth.account_id&&sourceOwners.get(p.source.source_ref)===auth.account_id?p:null,
 validateControl:async(tx,auth,i)=>i?.validated_user_control===true,
 validateCompletion:async(_tx,auth,_j,receipt)=>receipt?.independently_reviewed===true&&auth.account_id===A,
 validateJobSources:async(tx,auth,ids)=>ids.every(x=>sourceOwners.get(x)===auth.account_id),
 checkCurrentSources:async(tx,auth,ids)=>ids.every(x=>sourceOwners.get(x.source_ref)===auth.account_id&&!revoked.has(x.source_ref)&&x.source_version==='v1'&&x.quote_hash.length===64)});
const track=(a,r)=>{if(r.revision!==undefined)state[a]={expected_revision:r.revision,permission_epoch:r.permission_epoch};return r};
async function give(a,g,p){return track(a,await store.grant(a,{owner:a,explicit:true,grant_id:g,purpose:p,category_scope:allCats,sensitivity_scope:['ordinary'],consent_source_ref:id(9000+Number(g.slice(-3)))}))}
const ga=id(10),pa=id(11),gb=id(12),pb=id(13);
assert.equal((await store.readback(A)).status,'denied');assert.equal((await store.grant(A,{explicit:false})).status,'denied');console.log('PASS 1 no memory access without independent explicit grant');
await give(A,ga,'memory_extract');await give(A,pa,'personalize_chat');await give(B,gb,'memory_extract');await give(B,pb,'personalize_chat');
const family=create(A,100,'family','life_background','小时候外婆常带我买菜、修旧东西');
const edu=create(A,101,'education','life_background','我大学学习建筑');
const work=create(A,102,'work','life_event','2022年我转回工业设计，喜欢做实物');
const relationship=create(A,103,'relationship','role_relationship','我和伴侣协商周末有时各自安排');
const skill=create(A,104,'ceramics','interest_resource','我喜欢陶艺，熟悉草图和原型');
const resource=create(A,105,'time','interest_resource','工作日自由时间大概半小时到一小时');
const goal=create(A,106,'goal','value_goal','我想把作品集做完，但不确定明年一定开自己的品牌');
const narrative=create(A,107,'narrative','value_goal','我不希望每次失败都被解释成人格问题');
const bEdu=create(B,200,'education','life_background','我大学学习图书情报，工作在图书馆');
const save=async(a,g,c,ext={})=>track(a,await store.save(a,{grant_id:g,...state[a],...ext},c));
for(const c of [family,edu,work,relationship,skill,resource,goal,narrative])assert.equal((await save(A,ga,c)).status,'created');
assert.equal((await save(B,gb,bEdu)).status,'created');console.log('PASS 2 fictional A five dimensions and B independent memory stored');
const ephemeral=create(A,306,'ephemeral','interest_resource','今天路过面包店',{durable:false});
let emptyJob={job_id:id(334),grant_id:ga,dedup_key:sha('empty-job'),source_turn_ids:[ephemeral.source.turn_id],...state[A]};
assert.equal((await store.enqueue(A,emptyJob)).status,'queued');
assert.equal((await store.completeWithoutCandidate(A,emptyJob,{independently_reviewed:true})).status,'stale');
await db.query("UPDATE ef_quiz_account_dev.memory_job SET state='running' WHERE account_id=$1 AND job_id=$2",[A,emptyJob.job_id]);
assert.equal((await store.completeWithoutCandidate(A,emptyJob,{})).status,'denied');
assert.notEqual((await store.completeWithoutCandidate(B,emptyJob,{independently_reviewed:true})).status,'no_candidate');
assert.equal((await store.completeWithoutCandidate(A,emptyJob,{independently_reviewed:true})).status,'no_candidate');
assert.equal((await store.completeWithoutCandidate(A,emptyJob,{independently_reviewed:true})).status,'stale');
const dupJob={job_id:id(335),grant_id:ga,dedup_key:sha('duplicate-job'),source_turn_ids:[family.source.turn_id],...state[A]};
assert.equal((await store.enqueue(A,dupJob)).status,'queued');await db.query("UPDATE ef_quiz_account_dev.memory_job SET state='running' WHERE account_id=$1 AND job_id=$2",[A,dupJob.job_id]);
assert.equal((await save(A,ga,family,{job_id:dupJob.job_id})).status,'already_exists');
assert.equal((await db.query('SELECT state FROM ef_quiz_account_dev.memory_job WHERE account_id=$1 AND job_id=$2',[A,dupJob.job_id])).rows[0].state,'completed');
console.log('PASS 2B no-candidate completion requires actual running job and independent review; duplicate memory completes same job safely');

const denied=create(A,300,'health','life_background','脚踝疾病详述',{sensitivity:'sensitive'});assert.equal((await save(A,ga,denied)).status,'denied');
assert.equal((await save(A,ga,{...narrative,origin:'hypothesis'})).status,'denied');
assert.equal((await save(A,ga,bEdu)).status,'denied');console.log('PASS 3 ungranted sensitive, hypothetical and other-account source rejected');
const get=async(a,g,terms,categories=allCats)=>store.retrieve(a,{grant_id:g,terms,categories,max_items:2,max_utf8_bytes:600,...state[a]});
let r=await get(A,pa,['作品集'],['value_goal']);assert.equal(r.items.length,1);assert.equal(r.items[0].memory_id,goal.memory_id);
r=await get(A,pa,[],[]);assert.deepEqual(r.items,[]);
const today=create(A,301,'temporary','interest_resource','今晚只有15分钟',{durable:false});
assert.equal((await save(A,ga,today)).status,'denied');r=await get(A,pa,['工作日'],['interest_resource']);assert.equal(r.items[0].excerpt,resource.excerpt);console.log('PASS 4 actual bounded relevant ACL read; nonactivation empty; current 15 min not overwrite usual resource');
r=await get(B,pb,['建筑','陶艺']);assert.deepEqual(r.items,[]);r=await get(B,pb,['图书情报']);assert.equal(r.items[0].memory_id,bEdu.memory_id);console.log('PASS 5 cross-account search and B own readback');
const replacement=create(A,302,'education','life_background','我之前说错了，我大学学习工业设计',{memory_id:edu.memory_id});
r=track(A,await store.correct(A,{memory_id:edu.memory_id,grant_id:ga,base_version:1,validated_user_control:true,...state[A]},replacement));assert.equal(r.status,'corrected');assert.equal(r.version,2);assert.equal((await get(A,pa,['建筑'])).items.length,0);assert.equal((await get(A,pa,['工业设计'],['life_background'])).items[0].version,2);console.log('PASS 6 correction supersedes old search index, new version only');
revoked.add(resource.source.source_ref);assert.equal((await get(A,pa,['工作日'])).items.length,0);revoked.delete(resource.source.source_ref);console.log('PASS 7 live source validity checked before disclosure');
r=track(A,await store.withdraw(A,{action:'suppress',target_kind:'memory',target_id:family.memory_id,validated_user_control:true,...state[A]}));assert.equal(r.status,'suppressed');assert.equal(r.preserved_history,true);assert.equal((await get(A,pa,['外婆'])).items.length,0);assert.equal((await get(A,pa,['作品集'])).items.length,1);console.log('PASS 8 suppress one memory preserves unrelated');
const prior={...state[A]},job=create(A,303,'job','interest_resource','我喜欢陶艺作品');r=await store.enqueue(A,{job_id:id(333),grant_id:ga,dedup_key:sha('job'),source_turn_ids:[job.source.turn_id],...prior});assert.equal(r.status,'queued');
r=track(A,await store.withdraw(A,{action:'delete',target_kind:'memory',target_id:skill.memory_id,validated_user_control:true,...state[A]}));assert.equal(r.status,'deleted');assert.equal((await get(A,pa,['陶艺'])).items.length,0);assert.equal((await store.save(A,{grant_id:ga,job_id:id(333),...prior},job)).status,'stale');assert.equal((await save(A,ga,skill)).status,'denied');
assert.equal((await db.query('SELECT count(*)::int n FROM ef_quiz_account_dev.memory_source WHERE account_id=$1 AND memory_id=$2',[A,skill.memory_id])).rows[0].n,0);console.log('PASS 9 delete content/index/source/version; old job and resurrection denied');
r=track(A,await store.withdraw(A,{action:'delete',target_kind:'source',target_id:edu.source.source_ref,validated_user_control:true,...state[A]}));assert.equal(r.status,'deleted');assert.equal(r.affected.length,0);assert.equal((await get(A,pa,['工业设计'],['life_background'])).items[0].version,2);
r=track(A,await store.withdraw(A,{action:'delete',target_kind:'source',target_id:relationship.source.source_ref,validated_user_control:true,...state[A]}));assert.equal(r.status,'deleted');assert.deepEqual(r.affected,[relationship.memory_id]);assert.equal((await get(A,pa,['伴侣'])).items.length,0);assert.equal((await get(A,pa,['作品集'])).items.length,1);console.log('PASS 10 explicit source deletion preserves independently sourced current correction and unrelated facts');
r=track(A,await store.withdraw(A,{action:'suppress',target_kind:'personalization',validated_user_control:true,...state[A]}));assert.equal(r.status,'suppressed');assert.equal((await get(A,pa,['作品集'])).status,'denied');assert.equal((await save(A,ga,job)).status,'denied');assert.equal((await get(B,pb,['图书情报'])).items[0].memory_id,bEdu.memory_id);console.log('PASS 11 global personalization off for A only and extraction stopped; B unchanged');
await db.close();
