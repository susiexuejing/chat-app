// Isolated proposal parser. 'role' and anchors must come from the server's
// finalized turn and owner-scoped event state, never request fields or provider.
// Produces a proposal, not authority to save.
const explicit=/^(?:(?:等等|哎|对了)[，,]\s*)?(?:我?(?:刚(?:才)?)?(?:记岔了|说错了)[，,]\s*)?不是([\p{Script=Han}]{1,12})[，,]\s*(?:而)?是([\p{Script=Han}]{1,12})[。！!]?$/u;
const uncertain=/可能|也许|大概|是不是|猜|假如|如果|好像|不确定|不记得|说不准|还是|别|不要|不一定/u;
export function proposeDirectFactCorrection({turn, anchors, thread}) {
  if (turn?.role !== 'user' || turn.thread !== thread || turn.finalized !== true ||
      turn.displayed !== true || turn.topicChanged !== false || !Array.isArray(anchors) || anchors.length !== 1) return null;
  const [a]=anchors;
  const text=typeof turn.text==='string'?turn.text.trim():'';
  if (!a?.id || a.thread!==thread || typeof a.event!=='string' || !text || uncertain.test(text)) return null;
  const m=explicit.exec(text);
  if (!m || m[1]===m[2]) return null;
  const before=a.event;
  const start=before.indexOf(m[1]);
  if (start<0 || start!==before.lastIndexOf(m[1])) return null;
  return {targetId:a.id,revision:a.revision,field:'event',
    before,after:before.slice(0,start)+m[2]+before.slice(start+m[1].length)};
}
