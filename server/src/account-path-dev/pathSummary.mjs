// EF-399 narrow DEV candidate. Labels describe observations, not personality.
const summaryKeys=['context','reaction','followThrough'];
const contexts=Object.freeze({
  'meeting-no-reply':'会上发言后，没有收到回应。',
  'message-no-reply':'发出消息后，暂时没有收到回应。',
  'extra-task-assigned':'接到了一项原本不属于自己的任务。',
});
const reactions=Object.freeze({
  'questioned-own-words':'我先想自己是不是说错了。',
  'took-on-extra-work':'我先把额外的任务接了下来。',
});
const followThroughs=Object.freeze({
  'asked-for-views':'后来我直接问了大家怎么看。',
  'asked-about-ownership':'后来我问清楚了这项任务由谁负责。',
});
const allowed=Object.freeze({
  'meeting-no-reply':['questioned-own-words','asked-for-views'],
  'message-no-reply':['questioned-own-words',null],
  'extra-task-assigned':['took-on-extra-work','asked-about-ownership'],
});

// Persist only validated codes. User-authored notes, if explicitly saved, use a separate field.
export function normalizePathSummary(value) {
  if (!value || typeof value!=='object' || Array.isArray(value)) return null;
  if (Object.keys(value).some(key=>!summaryKeys.includes(key))
    || !Object.hasOwn(value,'context') || !Object.hasOwn(value,'reaction')) return null;
  const {context,reaction,followThrough=null}=value;
  if (typeof context!=='string' || !Object.hasOwn(allowed,context)) return null;
  const [expectedReaction,expectedAction]=allowed[context];
  if (reaction!==expectedReaction || (followThrough!==null && followThrough!==expectedAction)) return null;
  return Object.freeze({context,reaction,followThrough});
}

export function showPathSummary(value) {
  const summary=normalizePathSummary(value);
  if (!summary) return null;
  const {context,reaction,followThrough}=summary;
  return Object.freeze({event:contexts[context],response:reactions[reaction],
    followThrough:followThrough===null?null:followThroughs[followThrough]});
}

// Similarity is by validated response, never by mood or shared context alone.
// Eligibility of a pair of DISTINCT episodes is a separate account-store check.
export const responseCue = value => normalizePathSummary(value)?.reaction??null;
