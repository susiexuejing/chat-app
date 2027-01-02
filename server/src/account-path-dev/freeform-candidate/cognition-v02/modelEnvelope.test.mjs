import test from 'node:test';import assert from 'node:assert/strict';import {buildExperimentalPayload,parseExperimentalReply,diagnoseExperimentalReply,parseVerifiedControlReply} from './modelEnvelope.mjs';import {createExperimentalOrchestrator} from './experimentalOrchestrator.mjs';
const text='虚构用户：今天只想聊几句。',history=[{role:'user',content:'前一轮'},{role:'assistant',content:'知道了'}];const context={revision:3,current_user_ref:'U1',topic:'当前',goal:'分享',relevant_facts:[],constraints:[]};
const make=over=>buildExperimentalPayload({variant:'B',text,history,context,...over});
const modelResponse=x=>({model:'qwen3.6-plus',choices:[{finish_reason:'stop',message:{role:'assistant',content:typeof x==='string'?x:JSON.stringify(x)}}],usage:{prompt_tokens:50,completion_tokens:25}});
const ans={kind:'answer',answer_text:'嗯，我在听。',answer_source_refs:[],state_patch_proposal:null};
const req={kind:'retrieval_request',retrieval_requests:[{target:'general_knowledge',query:'情绪调节',purpose:'用户主动问理论'}],state_patch_proposal:null};
const input={proof:'fixture',turn:{turn_id:'t',attempt_id:'a',base_revision:3},variant:'B',text,history,context,allowedRetrieval:['general_knowledge']};
test('matched A/B same model/parameters/current input and no account ID',()=>{
 const a=buildExperimentalPayload({variant:'A',text,history}),b=make({});
 const pa=JSON.parse(a.body),pb=JSON.parse(b.body);assert.equal(pa.model,pb.model);assert.equal(pa.max_tokens,pb.max_tokens);assert.equal(pa.temperature,pb.temperature);assert.deepEqual(pa.messages.slice(1),pb.messages.slice(1));assert.equal(pa.response_format,undefined);assert.deepEqual(pb.response_format,{type:'json_object'});assert.equal(pb.stream,true);assert.equal(pb.enable_thinking,false);
 assert.ok(!b.body.includes('account_id'));assert.equal(a.variant,'A');
 assert.equal(make({model:'another-model'}),null);
});
test('rejects nonvalidated or excessive evidence, preserves whole history and current text',()=>{
 assert.equal(make({selectedEvidence:[{ref_id:'K1',kind:'general_knowledge',excerpt:'x',usable:false}]}),null);
 assert.equal(make({selectedEvidence:[{ref_id:'K1',kind:'general_knowledge',excerpt:'x',usable:true,account_id:'leak'}]}),null);
 const full=Array.from({length:6},()=>[{role:'user',content:'字'.repeat(1200)},{role:'assistant',content:'答'.repeat(900)}]).flat();
 const p=make({history:full});assert.ok(p.dropped_pairs>0);assert.equal(JSON.parse(p.body).messages.at(-1).content,text);
});
test('structure allows natural reply, optional focus, rejects unknown source and reasoning fields',()=>{
 const p=make({});assert.equal(parseExperimentalReply(modelResponse(ans),p).answer_text,ans.answer_text);
 assert.ok(parseExperimentalReply(modelResponse({...ans,observation:{focus:[{source_ref:'U1',priority:1}],response_intent:'倾听'}}),p));
 assert.equal(parseExperimentalReply(modelResponse({...ans,answer_source_refs:['missing']}),p),null);
 assert.equal(parseExperimentalReply(modelResponse({...ans,chain_of_thought:'not allowed'}),p),null);
 const broken=modelResponse(ans);broken.choices[0].finish_reason='length';assert.equal(parseExperimentalReply(broken,p),null);
});
test('patch revision and current-message source, no history ref masquerading as current feedback',()=>{
 const p=make({context:{...context,relevant_facts:[{ref_id:'R1',text:'旧事实',origin:'user_report'}]}});
 const op={op_id:'O1',op:'add_user_report',value:{text:'新事实'},evidence_ref:'U1',scope:'current_conversation'};
 assert.ok(parseExperimentalReply(modelResponse({...ans,state_patch_proposal:{base_revision:3,ops:[op]}}),p));
 assert.equal(parseExperimentalReply(modelResponse({...ans,state_patch_proposal:{base_revision:2,ops:[op]}}),p),null);
 assert.equal(parseExperimentalReply(modelResponse({...ans,state_patch_proposal:{base_revision:3,ops:[{...op,evidence_ref:'R1'}]}}),p),null);
});
test('retrieval control is separate from answer and restricted to allowed scope',()=>{
 assert.equal(parseExperimentalReply(modelResponse(req),make({})),null);
 const p=make({allowedRetrieval:['general_knowledge']});assert.ok(parseExperimentalReply(modelResponse(req),p));
 assert.equal(parseExperimentalReply(modelResponse({...req,answer_text:'同时回答'}),p),null);
});
function fixture(returns,{scope=()=>true,approve=true,semantic=true,throwAt=false}={}){
 let sends=0, lookups=0;const run=createExperimentalOrchestrator({enabled:true,environment:'DEV',verifyLiveScope:async()=>scope(),authorizeRetrieval:async()=>approve?{allow_second_send:true}:null,
 retrieveEvidence:async()=>{lookups++;return [{ref_id:'K1',excerpt:'已核验知识fixture',kind:'general_knowledge',usable:true}]},
 sendApproved:async p=>{sends++;assert.ok(p.body_sha256.length===64);if(throwAt)throw Error('unknown');return returns[sends-1]},
 validateVisibleAndPatch:async({output})=>semantic?{answer_text:output.answer_text}:null});
 return {run,counts:()=>({sends,lookups})};
}
test('default/production off, no provider call',async()=>{
 const run=createExperimentalOrchestrator({enabled:true,environment:'PROD'});assert.equal((await run(input)).status,'disabled');
 const q=fixture([modelResponse(ans)],{scope:()=>false});assert.equal((await q.run(input)).status,'denied');assert.equal(q.counts().sends,0);
});
test('ordinary natural result uses single approved send and no unnecessary retrieval',async()=>{
 const q=fixture([modelResponse(ans)]);const r=await q.run(input);assert.equal(r.status,'validated_candidate');assert.deepEqual(q.counts(),{sends:1,lookups:0});assert.deepEqual(r.actual_supplied_refs,[]);
});
test('one bounded authorized targeted retrieval and second send, actual refs checked',async()=>{
 const q=fixture([modelResponse(req),modelResponse({...ans,answer_source_refs:['K1']})]);const r=await q.run(input);assert.equal(r.status,'validated_candidate');assert.deepEqual(q.counts(),{sends:2,lookups:1});assert.deepEqual(r.actual_supplied_refs,['K1']);assert.notEqual(r.receipts[0].provider_request_id,r.receipts[1].provider_request_id);
});
test('denied retrieval never sends a second request',async()=>{
 const q=fixture([modelResponse(req)],{approve:false});assert.equal((await q.run(input)).status,'retrieval_denied');assert.deepEqual(q.counts(),{sends:1,lookups:0});
});
test('uncertain provider result never auto retries',async()=>{
 const q=fixture([],{throwAt:true});assert.equal((await q.run(input)).status,'unknown_attempt');assert.equal(q.counts().sends,1);
});
test('structural output alone is insufficient, semantic gate can reject',async()=>{
 const q=fixture([modelResponse(ans)],{semantic:false});assert.equal((await q.run(input)).status,'invalid_or_stale');assert.equal(q.counts().sends,1);
});
test('scope becomes stale after real dispatch, no visible reply',async()=>{
 let n=0;const q=fixture([modelResponse(ans)],{scope:()=>++n<3});assert.equal((await q.run(input)).status,'stale');assert.equal(q.counts().sends,1);
});

test('one exact fenced JSON envelope only; no surrounding prose or invented refs',()=>{const p=make({});const fenced='```json\n'+JSON.stringify(ans)+'\n```';assert.equal(parseExperimentalReply(modelResponse(fenced),p).answer_text,ans.answer_text);assert.equal(parseExperimentalReply(modelResponse('Here is the result:'+fenced),p),null);assert.equal(diagnoseExperimentalReply(modelResponse('not JSON'),p),'invalid_json');assert.equal(diagnoseExperimentalReply(modelResponse({...ans,answer_source_refs:['fake']}),p),'unverified_answer_ref');assert.equal(diagnoseExperimentalReply(modelResponse({...ans,state_patch_proposal:{base_revision:9,ops:[]}}),p),'invalid_patch_shape_or_revision');assert.equal(diagnoseExperimentalReply(modelResponse({...ans,reasoning:'hidden'}),p),'invalid_top_level_fields');assert.equal(diagnoseExperimentalReply(modelResponse(ans),p),'valid');});
test('failure status contains only fixed diagnosis, never raw model output',async()=>{const q=fixture([modelResponse('fictional unparseable reply')]);const r=await q.run(input);assert.equal(r.status,'invalid_response');assert.equal(r.failure_code,'invalid_json');assert.ok(!JSON.stringify(r).includes('fictional unparseable reply'));assert.equal(q.counts().sends,1);});

test('only retained verified history aliases can be cited; no earlier turn patch or invented references',()=>{
 const p=make({});assert.deepEqual(p.refs.filter(x=>x.startsWith('H')),['H1U','H1A']);
 const payload=JSON.parse(p.body);assert.match(payload.messages[0].content,/"recent_history_ref_index":\[{"pair_position":1,"user_ref":"H1U","assistant_ref":"H1A"}\]/);
 assert.ok(parseExperimentalReply(modelResponse({...ans,answer_source_refs:['H1U']}),p));
 assert.equal(parseExperimentalReply(modelResponse({...ans,answer_source_refs:['H99U']}),p),null);
 const bad={...ans,state_patch_proposal:{base_revision:3,ops:[{op_id:'op1',op:'add_user_report',evidence_ref:'H1U',scope:'current_conversation',value:{quote:'前一轮',text:'前一轮'}}]}};
 assert.equal(parseExperimentalReply(modelResponse(bad),p),null);
 const full=Array.from({length:6},()=>[{role:'user',content:'字'.repeat(1200)},{role:'assistant',content:'答'.repeat(900)}]).flat();
 const trimmed=make({history:full});assert.ok(trimmed.dropped_pairs>0);assert.ok(!trimmed.refs.includes('H1U'));assert.equal(parseExperimentalReply(modelResponse({...ans,answer_source_refs:['H1U']}),trimmed),null);
});

test('verified current user controls own state; an independently verified visible answer may discard an invalid optional patch, not apply it',()=>{
 const controlContext={...context,current_control_kinds:['correction','stop_topic'],constraints:[{ref_id:'C0',kind:'correction',text:'更正事实'},{ref_id:'C1',kind:'stop_topic',text:'停止旧话题'}]};
 const plan=make({context:controlContext});assert.equal(plan.controlOnly,true);assert.match(JSON.parse(plan.body).messages[0].content,/state_patch_proposal必须为null/);
 const bad={...ans,answer_text:'明白，是主管没有回应。这个话题先放下。',answer_source_refs:['U1'],state_patch_proposal:{base_revision:3,ops:[{op_id:'bad',op:'invented_op',evidence_ref:'U1'}]}};
 assert.equal(diagnoseExperimentalReply(modelResponse(bad),plan),'invalid_patch_op');assert.equal(parseExperimentalReply(modelResponse(bad),plan),null);
 const safe=parseVerifiedControlReply(modelResponse(bad),plan);assert.equal(safe.ignored,true);assert.equal(safe.output.state_patch_proposal,null);assert.equal(safe.output.answer_text,bad.answer_text);
 assert.equal(parseVerifiedControlReply(modelResponse({...bad,answer_source_refs:['invented']}),plan),null);
 assert.equal(parseVerifiedControlReply(modelResponse({...bad,hidden_reasoning:'not allowed'}),plan),null);
 assert.equal(parseVerifiedControlReply(modelResponse(bad),make({})),null);
 assert.equal(make({context:{...controlContext,current_control_kinds:['avoid_analysis']}}),null);
 assert.equal(make({context:controlContext,allowedRetrieval:['general_knowledge']}),null);
 assert.equal(parseVerifiedControlReply(modelResponse({...bad,state_patch_proposal:{base_revision:0,ops:[]}}),plan).output.state_patch_proposal,null);
});
test('ordinary new topic does not inherit current control-only mode; no auto resend in control mode',async()=>{
 const cx={...context,constraints:[{ref_id:'C0',kind:'stop_topic',text:'旧话题已停止'}],current_control_kinds:['stop_topic']};
 const bad={...ans,state_patch_proposal:{base_revision:3,ops:[{op_id:'wrong',op:'wrong'}]}};
 const ctl=fixture([modelResponse(bad)]);const r=await ctl.run({...input,context:cx,allowedRetrieval:[]});assert.equal(r.status,'validated_candidate');assert.equal(r.control_patch_ignored,true);assert.deepEqual(ctl.counts(),{sends:1,lookups:0});
 const next=fixture([modelResponse(bad)]);const failure=await next.run({...input,context:{...cx,current_control_kinds:[]},allowedRetrieval:[]});assert.equal(failure.status,'invalid_response');assert.equal(failure.failure_code,'invalid_patch_op');
});

test('personal memory evidence requires an attempt-bound recheck before any provider send and after return',async()=>{
 const memory={ref_id:'M0',excerpt:'虚构档案中的教育经历',kind:'approved_personal_memory',usable:true};
 const i={...input,initialEvidence:[memory],allowedRetrieval:[]};let sends=0,live=true;
 const deps={enabled:true,environment:'DEV',verifyLiveScope:async()=>true,authorizeRetrieval:async()=>null,retrieveEvidence:async()=>[],validateVisibleAndPatch:async()=>({answer_text:'知道了'}),sendApproved:async({verifyEvidence})=>{assert.equal(await verifyEvidence({evidence:[memory]}),true);sends++;live=false;return modelResponse({...ans,answer_source_refs:['M0']});}};
 assert.equal((await createExperimentalOrchestrator(deps)(i)).status,'denied');assert.equal(sends,0);
 const run=createExperimentalOrchestrator({...deps,verifyPersonalEvidence:async({proof,turn,evidence})=>proof===i.proof&&turn.attempt_id===i.turn.attempt_id&&live&&JSON.stringify(evidence)===JSON.stringify([memory])});
 const result=await run(i);assert.equal(result.status,'stale');assert.equal(sends,1);assert.equal(result.validated,undefined);
});
