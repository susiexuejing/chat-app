// Isolated candidate only. It is not called by the live account service.
// Dates and episode IDs must come from existing verified experiences, not
// from the current model reply, labels supplied by the browser, or save dates.
const day=/^\d{4}-\d{2}-\d{2}$/;
const uncertainty=/如果|假如|设想|也许会|可能会|只是引用|不是我的|没有怀疑|不再怀疑|换个话题/u;
const deniesSelfBlame=/(?:(?<!是)不是|并非|没觉得|不觉得|不认为)(?:是)?(?:我|自己)[^。！？]{0,12}(?:说错|表达.{0,5}问题|说得不对)/u;
const noResponse=/(?:没(?:有)?回(?:复|应|消息)|没人接|没有人接|没(?:接|搭)话|迟迟没(?:有)?回)/u;
const selfQuestion=/(?:我(?:当时|本来|先|就|第一反应|立刻)|第一反应)[^。！？]{0,18}(?:怀疑|想|觉得)[^。！？]{0,12}(?:我|自己)[^。！？]{0,10}(?:说错|表达.{0,5}问题|说得不对)/u;
function cue(row){
 if(typeof row?.event!=='string'||typeof row?.reaction!=='string'||
    row.event.length>120||row.reaction.length>68||uncertainty.test(row.event+row.reaction)||deniesSelfBlame.test(row.reaction)||
    !noResponse.test(row.event)||!selfQuestion.test(row.reaction))return null;
 const work=/(开会|开完会|会上|会议)/u.test(row.event);
 const friend=/(朋友|闺蜜|同学)/u.test(row.event);
 return work===friend?null:work?'meeting':'friend';
}
export function suggestRepeatedResponse({owner,consent,current,stored=[],replyId}={}){
 if(typeof owner!=='string'||!owner||consent!==true||typeof replyId!=='string'||!replyId||
    !Array.isArray(stored)||current?.owner!==owner||!current.episodeId||!day.test(current.eventDay??'')||
    current.unlinked===true)return null;
 const recent=cue(current);
 if(!recent)return null;
 const corroborated=stored.slice(0,25).some(row=>row?.owner===owner&&row.saved===true&&row.unlinked===false&&
    typeof row.episodeId==='string'&&row.episodeId&&row.episodeId!==current.episodeId&&
    day.test(row.eventDay??'')&&row.eventDay<current.eventDay&&cue(row)!==null&&cue(row)!==recent);
 return corroborated?{anchor:replyId}:null;
}
