import {resolveEventDay} from './eventDay.mjs';

// Narrow rehearsal classifier. Unrecognized wording produces no write decision.
const explicit=/^(今天|昨天|前天|\d{4}-\d{2}-\d{2})(?:的)?(?:那场会|那次会议)[，,、\s]+(?:其实|我想起来了[，,\s]*)(?:是)?有人(?:回复|回应)(?:了)?[。！!]?$/u;
export function recognizeExplicitMeetingCorrection(input,nowMs) {
  if (typeof input!=='string' || input.length>100) return null;
  const m=explicit.exec(input.trim());
  const eventDay=m && resolveEventDay(m[1],nowMs);
  return eventDay? {reference:{eventDay,eventKey:'meeting'},replacementFact:'reply-received'}:null;
}
