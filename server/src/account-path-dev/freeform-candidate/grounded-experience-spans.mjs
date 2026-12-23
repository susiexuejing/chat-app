// Candidate text selection for opt-in exact previews. All excerpts are literal
// user spans. This intentionally abstains outside a conservative candidate shape;
// it does not claim comprehensive Chinese parsing or PII anonymization.
const stop=/(?:别|不要|不用|先不|不想)(?:(?:急着|再|帮我|给我|替我)\s*){0,2}(?:分析|整理|记录|记下|记)|(?:只想|就想)(?:聊聊|说说|吐槽)|换个话题/u;
// Keep direct path refusals separate from literal quotes about what someone else said.
const pathRefusal=/(?:^|[。！？；\n，,])\s*(?:这个|这段(?:经历)?|这件事)?[，,\s]*(?:先)?(?:别|不要|不用)(?:把(?:这个|这段(?:经历)?|这件事)\s*)?(?:(?:放(?:到|进|在)|加(?:到|进|入))\s*(?:我(?:的)?)?路径(?:里|中)?|记下来)(?=\s*(?:[。！？；，,]|$))/u;
const literalQuotes=/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu;
const optedOut=text=>stop.test(text)||pathRefusal.test(text.replace(literalQuotes,''));
const hypothetical=/如果|假如|要是以后|万一|可能会|还没发生/u;
const correction=/刚才(?:说错|记错)|我说错了|并不是|不是[^，。！？]+[，,]\s*是/u;
const sensitive=/(?:手机号|身份证|验证码|我叫|他的全名|她叫|联系人|详细地址|密码)|[<>@\p{Cc}\p{Cf}]|https?:|[0-9]{5,}/iu;
const eventCue=/(?:刚才|早上|中午|昨晚|今天|昨天|前天|刚刚|下班后|回家时|路上)/u;
const concrete=/(?:磕|打翻|摔|落在|等了|见到|找不到|忘了|没回|没接|迟到|错过|弄裂|淋雨|停电|关门|吵了|开会|到了)/u;
const responseCue=/(?:我(?:本来|先|把|当时|后来|就|最后|转身|索性|顺手|试着|选择|没再|忍住|没有马上|拿起)|后来我|我愣了)/u;
const action=/(?:把|收|走|放|擦|问|说|等|打电话|回复|回头|停了|转身|坐下|拿起|发|回去|找|道歉|承认)/u;
const sentences=(text)=>text.split(/[。！？；\n]/u).map(s=>s.trim()).filter(Boolean);
const size=(s,max)=>Array.from(s).length>=5&&Array.from(s).length<=max;
const valid=(s,max)=>size(s,max)&&!sensitive.test(s)&&!hypothetical.test(s)&&!correction.test(s);
export function selectLatestGroundedExperience({scope,current,previous}={}){
 if(scope?.active!==true||scope?.capture!==true||!current?.source||current.source!=='user'||
  current.active!==true||!sameScope(scope,current)||typeof current.text!=='string'||!current.text||
  current.text.length>340||optedOut(current.text)||hypothetical.test(current.text)||correction.test(current.text)||
  current.topicChanged===true||!current.id)return null;
 const clauses=sentences(current.text);
 const proposedReaction=clauses.find(s=>valid(s,68)&&responseCue.test(s)&&action.test(s));
 if(!proposedReaction)return null;
 const index=clauses.indexOf(proposedReaction);
 const validEvent=s=>valid(s,72)&&eventCue.test(s)&&concrete.test(s);
 let event=clauses.slice(0,index).find(validEvent);
 let sourceId=current.id;
 if(!event&&previous?.shown===true&&previous.source==='user'&&sameScope(scope,previous)&&previous.id&&
    typeof previous.text==='string'&&previous.text.length<=340&&!optedOut(previous.text)&&!hypothetical.test(previous.text)&&
    !correction.test(previous.text)&&previous.topicChanged!==true){
    event=sentences(previous.text).find(validEvent);
    sourceId=previous.id;
 }
 if(!event||event===proposedReaction)return null;
 return Object.freeze({sourceId,reactionSourceId:current.id,event,reaction:proposedReaction});
}
function sameScope(a,b){return ['owner','session','thread'].every(k=>typeof a[k]==='string'&&a[k]&&a[k]===b[k]);}
