import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {verifyProductionManifest} from './release-check.candidate.mjs';
import {createProductionPeerConnector} from './pg-peer.candidate.mjs';
import {productionTarget} from './bootstrap.candidate.mjs';

const prod={
 schema:'ceshi-release-v1',site:productionTarget.site,database:productionTarget.database,
 ingressPath:productionTarget.ingressPath,targetInstance:'i-fixtureonly0001',
 commit:'a'.repeat(40),frontendSha256:'b'.repeat(64),backendSha256:'c'.repeat(64),
 accountReference:'prod/ceshi/account/fixture-ref',consentVersion:'prod-quiz-fixture',
 privacyNotice:'https://ceshi.douhaoyu.cn/ceshi/legal/privacy.html',
 terms:'https://ceshi.douhaoyu.cn/ceshi/legal/terms.html',
};
const pass=digest=>({digest,cto:{verified:true,principal:'fixture-cto'},owner:{verified:true,principal:'fixture-owner'},qa:{verified:true,principal:'fixture-qa'}});
function build(doc=prod,extra={}){
 const document=Buffer.from(JSON.stringify(doc));
 const digest=createHash('sha256').update(document).digest('hex');
 const pinned=Object.fromEntries(['commit','targetInstance','frontendSha256','backendSha256'].map(k=>[k,prod[k]]));
 return {document,pinned:{...pinned,digest},verifyApprovals:async d=>pass(d),...extra};
}
test('requires exact build, target, legal paths and independent verified approvals',async()=>{
 const cfg=build(),out=await verifyProductionManifest(cfg);
 assert.equal(out.verified,true);
 const bad=[
  {...cfg,verifyApprovals:undefined},
  {...cfg,verifyApprovals:async()=>({...pass(cfg.pinned.digest),qa:{verified:false}})},
  {...cfg,verifyApprovals:async()=>({...pass(cfg.pinned.digest),owner:{verified:true,principal:'fixture-cto'}})},
  {...cfg,pinned:{...cfg.pinned,digest:'f'.repeat(64)}},
  build({...prod,site:'dev.douhaoyu.cn'}),build({...prod,database:'ef_quiz_qa_dev'}),
  build({...prod,targetInstance:'i-otherfixture0001'}),build({...prod,commit:'f'.repeat(40)}),
  build({...prod,frontendSha256:'0'.repeat(64)}),build({...prod,backendSha256:'1'.repeat(64)}),
  build({...prod,privacyNotice:'https://dev.douhaoyu.cn/ceshi/legal/privacy.html'}),
  build({...prod,terms:undefined}),
 ];
 for(const options of bad)assert.deepEqual(await verifyProductionManifest(options),{verified:false});
});
test('rejects DEV DB overrides, wrong target and wrong pg release before creating pool',async()=>{
 assert.throws(()=>createProductionPeerConnector({env:{PGHOST:'not-prod'}}),/overrides/);
 assert.throws(()=>createProductionPeerConnector({env:{EF_QUIZ_ACCOUNT_MODE:'standing-dev'}}),/overrides/);
 let opened=0;
 class FakePool{constructor(conf){opened++;this.conf=conf;}}
 const loadModule=name=>name==='pg/package.json'?{version:'8.17.2'}:{Pool:FakePool};
 const connect=createProductionPeerConnector({env:{},loadModule});
 await assert.rejects(connect({...productionTarget,user:'dev'}),/unexpected production target/);
 await assert.rejects(createProductionPeerConnector({env:{},loadModule:()=>({version:'0.0.0'})})(productionTarget),/client/);
 assert.equal(opened,0);
 const pool=await connect(productionTarget);
 assert.equal(pool.conf.database,productionTarget.database);
 assert.equal(pool.conf.host,productionTarget.host);
 await assert.rejects(pool.conf.password(),/peer authentication required/);
 assert.equal(opened,1);
});
