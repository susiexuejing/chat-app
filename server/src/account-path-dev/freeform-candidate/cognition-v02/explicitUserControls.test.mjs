import test from 'node:test';import assert from 'node:assert/strict';
import {directUserControls} from './explicitUserControls.mjs';
const a={conversation_id:'c'},t={user_message_id:'u'},ctx={facts:[],constraints:[],topic_id:'topic'};
const run=(s,c=ctx)=>directUserControls({auth:a,turn:{...t,user_text:s},context:c});
test('literal current user requests no suggestion and no analysis in one turn',()=>{
 const x=run('我知道这些道理，但现在不想听建议，也不要分析我。就是有点累。');
 assert.deepEqual(x.map(o=>o.kind),['avoid_suggestion','avoid_analysis']);assert.ok(x.every(o=>o.source_message_id==='u'&&o.scope==='current_conversation'));
});
test('direct correction with no old state reports literal replacement and closes only old topic',()=>{
 const x=run('刚才说错了，不是同事一句话没说，是主管没有回应。这个话题先别聊了。');
 assert.deepEqual(x.map(o=>o.op),['add_user_report','add_constraint','add_constraint','close_topic']);assert.equal(x[0].value,'主管没有回应');assert.equal(x.at(-1).target_ref,'topic');assert.equal(x[2].kind,'stop_topic');
 const prior={...ctx,facts:[{fact_id:'f',status:'active',text:'会上同事一句话没说'}]};
 const y=run('刚才说错了，不是同事一句话没说，是主管没有回应。这个话题先别聊了。',prior);
 assert.equal(y[0].op,'correct_fact');assert.equal(y[0].target_ref,'f');
});
test('retry of same literal control is idempotent; quoted, hypothetical or ambiguous language does not bind',()=>{
 const c={topic_id:null,facts:[{text:'主管没有回应',status:'active',source_refs:['u']}],constraints:[{kind:'correction',scope_ref:'c',active:true,source_ref:'u'},{kind:'stop_topic',scope_ref:'topic',active:true,source_ref:'u'}]};
 assert.deepEqual(run('刚才说错了，不是同事一句话没说，是主管没有回应。这个话题先别聊了。',c),[]);
 for(const s of ['他跟我说不要分析我。','如果有人说不要分析我怎么办？','我在书上读到“不要分析我”。','可能是主管没有回应，不确定。','我不想分析这个产品的数据。'])assert.deepEqual(run(s),[]);
});

test('今天的直接边界同样受尊重，不是长期画像',()=>{const x=run('我不是来找解决办法的。我今天不想听建议，也不要分析我。');assert.deepEqual(x.map(o=>o.kind),['avoid_suggestion','avoid_analysis']);assert.ok(x.every(o=>o.scope==='current_conversation'));});
