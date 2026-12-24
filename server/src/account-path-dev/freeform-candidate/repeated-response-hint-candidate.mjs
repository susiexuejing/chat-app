// Isolated candidate only. It is not called by the live account service.
// Dates and episode IDs must come from existing verified experiences, not
// from the current model reply, labels supplied by the browser, or save dates.
const day=/^\d{4}-\d{2}-\d{2}$/;
function validDay(value){
 if(typeof value!=='string'||!day.test(value))return false;
 const date=new Date(value+'T00:00:00.000Z');
 return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
const uncertainty=/如果|假如|设想|也许会|可能会|只是引用|不是我的|没有怀疑|不再怀疑|换个话题/u;
const deniesSelfBlame=/(?:(?<!是)不是|并非|没觉得|不觉得|不认为)(?:是)?(?:我|自己)[^。！？]{0,12}(?:说错|表达.{0,5}问题|说得不对)/u;
const attributedReaction=/[“”「」『』"‘’]|(?:她|他|对方|朋友|同事|同学|别人|人家|闺蜜)\s*(?:说|问|写|回了)/u;
const noResponse=/(?:没(?:有)?回(?:复|应|消息)|没人接|没有人接|没(?:接|搭)话|迟迟没(?:有)?回)/u;
const selfQuestion=/(?:我(?:当时|本来|先|就|第一反应|立刻)|第一反应)[^。！？]{0,18}(?:怀疑|想|觉得)[^。！？]{0,12}(?:我|自己)[^。！？]{0,10}(?:说错|表达.{0,5}问题|说得不对)/u;
function cue(row){
 if(typeof row?.event!=='string'||typeof row?.reaction!=='string'||
    row.event.length>120||row.reaction.length>68||uncertainty.test(row.event+row.reaction)||deniesSelfBlame.test(row.reaction)||
    attributedReaction.test(row.reaction)||!noResponse.test(row.event)||!selfQuestion.test(row.reaction))return null;
 const work=/(开会|开完会|会上|会议)/u.test(row.event);
 const friend=/(朋友|闺蜜|同学)/u.test(row.event);
 return work===friend?null:work?'meeting':'friend';
}
// Distinct accounts or IDs alone do not establish distinct events. Two
// events on one day can count only with separate, ordered literal time cues.
const daypart=event=>{
 const detected=[
  /清晨|早上|上午/u.test(event),
  /中午|午休/u.test(event),
  /下午/u.test(event),
  /晚饭后|晚上|下班后/u.test(event),
 ];
 return detected.filter(Boolean).length===1?detected.indexOf(true):null;
};
function precedes(a,b){
 if(!validDay(a.eventDay)||a.eventDay>b.eventDay)return false;
 if(a.eventDay<b.eventDay)return true;
 const one=daypart(a.event),two=daypart(b.event);
 return one!==null&&two!==null&&one<two;
}
export function suggestRepeatedResponse({owner,consent,current,stored=[],replyId}={}){
 if(typeof owner!=='string'||!owner||consent!==true||typeof replyId!=='string'||!replyId||
    !Array.isArray(stored)||current?.owner!==owner||typeof current.episodeId!=='string'||!current.episodeId.trim()||!validDay(current.eventDay)||
    current.unlinked===true)return null;
 const recent=cue(current);
 if(!recent)return null;
 const corroborated=stored.slice(0,25).some(row=>row?.owner===owner&&row.saved===true&&row.unlinked===false&&
    typeof row.episodeId==='string'&&row.episodeId.trim()&&row.episodeId!==current.episodeId&&
    cue(row)!==null&&cue(row)!==recent&&precedes(row,current));
 return corroborated?{anchor:replyId}:null;
}
