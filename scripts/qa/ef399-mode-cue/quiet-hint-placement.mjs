// Isolated presentation model: a cue is not a chat message and cannot edit the composer.
export const quietText='这段经历和之前聊过的有点像。';
export function selectQuietHint({thread,visible,recentCue,rehearsal=false}={}){
 if(rehearsal||!thread||recentCue?.thread!==thread||typeof recentCue.anchor!=='string'||!Array.isArray(visible))return null;
 const latest=visible.findLast(x=>x?.role==='assistant');
 if(latest?.id!==recentCue.anchor||latest.delivery!=='shown'||visible.filter(x=>x?.id===recentCue.anchor).length!==1)return null;
 return Object.freeze({after:latest.id,text:quietText});
}
