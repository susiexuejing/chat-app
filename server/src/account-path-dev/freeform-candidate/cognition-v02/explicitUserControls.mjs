// Narrow literal user-authored controls only. This is not a personality, Type,
// emotion or general intent classifier. Ambiguity stays with the conversation.
// Only current-conversation state, never memory/profile or other user records.
import {randomUUID} from 'node:crypto';
const id=x=>typeof x==='string'&&x.length>0&&x.length<=160;
const safeText=x=>typeof x==='string'&&x.trim()&&[...x].length<=240;
const quoteMarkers=/[“”「」『』"]|(?:转述|引用|假如|假设|如果有人|例如|比如说)/u;
export function directUserControls({auth,turn,context,newId=randomUUID}={}){
 const text=turn?.user_text,source=turn?.user_message_id;
 if(typeof text!=='string'||!id(source)||!id(auth?.conversation_id)||!context||quoteMarkers.test(text))return [];
 const ops=[],common=q=>({op_id:newId(),scope:'current_conversation',source_message_id:source,source_quote:q});
 const active=(kind,scopeRef)=>context.constraints?.some(c=>c.active===true&&c.kind===kind&&c.scope_ref===scopeRef&&c.source_ref===source);
 const addConstraint=(kind,q,scopeRef=auth.conversation_id)=>{
   if(!active(kind,scopeRef))ops.push({...common(q),op:'add_constraint',constraint_id:newId(),kind,scope_ref:scopeRef});
 };
 // Explicit first-person/current-instruction phrases at clause boundaries,
 // not mention of a word in an indirect report.
 const patterns=[
  ['avoid_suggestion',/(?:^|[，。；！？,;])\s*(?:(?:但|不过|也)?(?:我)?(?:现在|这会儿|今天|今晚|这阵子)?(?:不想听建议|不要给我建议|别给我建议|不用给我建议))(?=$|[，。；！？,;])/u],
  ['avoid_analysis',/(?:^|[，。；！？,;])\s*(?:(?:但|不过|也)?(?:我)?(?:现在|这会儿|今天|今晚|这阵子)?(?:不要分析我|别分析我|不想被分析|不用分析我))(?=$|[，。；！？,;])/u],
  ['stop_topic',/(?:^|[，。；！？,;])\s*(?:这个话题(?:先)?(?:别聊了|不聊了|停止讨论)|先别聊这个了|我不想继续聊这个)(?=$|[，。；！？,;])/u]
 ];
 // Direct correction of one stated fact. Never infer why it happened.
 const correction=/^(?:刚才(?:我)?说错了|我(?:要)?更正(?:一下)?)[，：,\s]+不是([^。！？；，,]{1,100})[，,](?:而?是)([^。！？；，,]{1,100})(?=$|[。！？；，,])/u.exec(text);
 if(correction){
   const [quote,oldText,newText]=correction;const corrected=newText.trim();
   if(safeText(corrected)&&!context.facts?.some(f=>f.status==='active'&&f.text===corrected&&f.source_refs?.includes(source))){
    const candidates=(context.facts??[]).filter(f=>f.status==='active'&&f.text?.includes(oldText.trim())&&id(f.fact_id));
    ops.push({...common(quote),op:candidates.length===1?'correct_fact':'add_user_report',fact_id:newId(),value:corrected,...(candidates.length===1?{target_ref:candidates[0].fact_id}:{})});
   }
   addConstraint('correction',quote);
 }
 for(const [kind,re] of patterns){
  const q=re.exec(text)?.[0];if(!q)continue;
  const scopeRef=kind==='stop_topic'&&id(context.topic_id)?context.topic_id:auth.conversation_id;
  // Avoid a duplicate fallback conversation stop on explicit retry after topic closure.
  if(kind==='stop_topic'&&(context.constraints??[]).some(c=>c.active&&c.kind===kind&&c.source_ref===source))continue;
  addConstraint(kind,q,scopeRef);
  if(kind==='stop_topic'&&id(context.topic_id))ops.push({...common(q),op:'close_topic',target_ref:context.topic_id});
 }
 return ops;
}
