import {recognizeDatedMeetingObservation} from './datedMeetingObservation.mjs';

const volunteered=/^(?:说回|刚才说的)(?:那场会|那次会议)[，,：:\s]*(?:我当时先想|我当时就想|我当时第一反应是)[，,：:\s]*(?:是不是我说错了|自己是不是说错了|我是不是说错了)[。？?！!]?$/u;
const priorEvent=/^(今天|昨天|前天|\d{4}-\d{2}-\d{2})(?:那场|的|在)?(?:会上|会议上)[，,\s]*(?:我发言后|我说完之后|我说完|我说完那句话后)[，,\s]*(?:没人接话|没人回应|没有人回复|没收到回应)[。…]*$/u;

// Prior is the immediately preceding turn from a server-owned same-conversation
// scope, with explicit consent then and now. Nothing new is stored for fragments.
export function recognizeSplitMeetingObservation(text,nowMs,context) {
 const prev=context?.previous;
 if (typeof text!=='string'||text.length>100||!volunteered.test(text.trim())||
   typeof context?.owner!=='string'||!context.owner||typeof context.thread!=='string'||!context.thread||
   prev?.owner!==context.owner||prev?.thread!==context.thread||prev?.visibility!=='shown'||
   prev?.captureConfirmed!==true||!Number.isFinite(nowMs)||!Number.isFinite(prev.sentAt)||
   nowMs<prev.sentAt||nowMs-prev.sentAt>15*60*1000||typeof prev.userText!=='string'||prev.userText.length>100)
   return null;
 const evidence=prev.userText.trim();
 if(!priorEvent.test(evidence))return null;
 return recognizeDatedMeetingObservation(evidence.replace(/[。…]+$/u,'')+'。我就想是不是我说错了。',prev.sentAt);
}
