import {resolveEventDay} from './eventDay.mjs';

// Conservative local DEV slice. Requires an explicit date, a first-person
// meeting episode, and their own reported reaction. Never retain source text.
const meeting=/^(今天|昨天|前天|\d{4}-\d{2}-\d{2})(?:那场|的|在)?(?:会上|会议上)[，,\s]*(?:我发言后|我说完之后|我说完|我说完那句话后)[，,\s]*(?:没人接话|没人回应|没有人回复|没收到回应)[。；，,\s]+我(?:第一反应是|就想|还在想|一直在想)(?:自己是不是说错了|是不是我说错了|我是不是说错了)[。！!？?]?$/u;
// Or a conversational retelling that still states the date, event and reaction.
const casual=/^(?:唉[，,。!！\s]*)?(今天|昨天|前天|\d{4}-\d{2}-\d{2})(?:上午|下午|早上|中午|晚上)?(?:开组会|开会|开早会)(?:的时候)?[，,。\s]+我(?:刚说完|发完言)[，,\s]+(?:大家都没接话|大家没接话|没人接话)[。；，,\s]+我(?:一下就想|当时就想|第一反应是)[，,：:\s]*(?:是不是我讲得不清楚|是不是我没讲清楚|是不是我说错了)[。！!？?]?$/u;

export function recognizeDatedMeetingObservation(text,nowMs) {
  if(typeof text!=='string'||text.length>160)return null;
  const match=meeting.exec(text.trim())??casual.exec(text.trim());
  const eventDay=match&&resolveEventDay(match[1],nowMs);
  if(!eventDay)return null;
  return {eventDay,eventKey:'meeting',patternKey:'carry-responsibility-first',
    summary:{context:'meeting-no-reply',reaction:'questioned-own-words',followThrough:null}};
}
