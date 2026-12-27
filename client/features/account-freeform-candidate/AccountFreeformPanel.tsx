import React, {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Modal,Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {DevVisualFox,DevVisualIcon} from '@/features/dev-journey/DevConversation';
import {createAccountComposer} from './accountComposer';
import {PendingExperienceCard} from './PendingExperienceCard';
import type {ProductSession} from './productSession';

type PathPreview={previewId:string;replyId:string;conversation:string;event:string;reaction:string;status:'unsaved'};
type PreviewWrite='saved'|'check-saved'|'not-current';
type PreviewStatus='unsaved'|'saving'|PreviewWrite;
type Message={requestId:string;text:string;reply:string;relatedHint?:true;pathPreview?:PathPreview};
type ComposerState={draft:string;messages:Message[];status:string};
type ChatOpenResult='ready'|'login-required'|'not-permitted'|'not-available'|'not-current'|'try-again'|'cancelled';
const openingNotices: Partial<Record<ChatOpenResult,string>>={
  'login-required':'请先登录 DEV 测试账号，再回来重试。',
  'not-permitted':'这次请求未获允许，暂时无法开启聊天。',
  'not-available':'当前无法开启 DEV 自由聊天。',
  'not-current':'这段对话已失效，可以重试开启。',
  'try-again':'暂时没能开启对话，可以稍后重试。',
};
export type AccountFreeformSend=((input:{text:string;requestId:string;consent:boolean},signal:AbortSignal)=>
  Promise<{status:string;requestId?:string;reply?:string;pathStatus?:string;hint?:{anchor:string}|null;pathPreview?:PathPreview}>)
  & {startConversation?:(signal:AbortSignal)=>Promise<boolean>;
    startConversationStatus?:(signal:AbortSignal)=>Promise<ChatOpenResult>;
    acknowledgeShown?:(requestId:string,signal:AbortSignal)=>Promise<boolean>;
    acknowledgePreview?:(previewId:string,signal:AbortSignal)=>Promise<boolean>;
    confirmPreview?:(previewId:string,signal:AbortSignal)=>Promise<PreviewWrite>;
    skipPreview?:(previewId:string)=>void;
    readCapturePreference?:(signal:AbortSignal)=>Promise<boolean|null>;
    setCapturePreference?:(captureEnabled:boolean,signal:AbortSignal)=>Promise<boolean|null>;
  };
const empty:ComposerState={draft:'',messages:[],status:'idle'};
export function AccountFreeformPanel({send,newId,renderOwnPaths,foxLayout=false,onOpenLogin,productSession,onRetrySession}:{
  send:AccountFreeformSend;newId:()=>string;foxLayout?:boolean;renderOwnPaths?:(close:()=>void)=>React.ReactNode;
  onOpenLogin?:()=>void;productSession?:ProductSession;onRetrySession?:()=>void;
}) {
  const [state,setState]=useState<ComposerState>(empty);
  const [pathsOpen,setPathsOpen]=useState(false);
  const [menuOpen,setMenuOpen]=useState(false);
  const scroll=useRef<ScrollView>(null);
  const closePaths=()=>setPathsOpen(false);
  const composer=useMemo(()=>createAccountComposer({send,newId,update:setState}),[send,newId]);
  useEffect(()=>()=>composer.dispose(),[composer]);
  const [startRetry,setStartRetry]=useState(0);
  const [openingResult,setOpeningResult]=useState<{client:AccountFreeformSend;attempt:number;result:ChatOpenResult}|null>(null);
  const allowStart=productSession===undefined||productSession==='signed-in';
  const opening=productSession==='signed-out'?'login-required':productSession==='checking'?'starting':productSession==='unavailable'?'not-available':!send.startConversationStatus&&!send.startConversation?'ready':
    openingResult?.client===send&&openingResult?.attempt===startRetry?openingResult.result:'starting';
  useEffect(()=>{
    if(!allowStart||(!send.startConversationStatus&&!send.startConversation))return;
    const controller=new AbortController();
    const finish=(result:ChatOpenResult)=>{
      if(!controller.signal.aborted)setOpeningResult({client:send,attempt:startRetry,result});
    };
    const started=send.startConversationStatus?.(controller.signal)??send.startConversation?.(controller.signal)
      .then((ok):ChatOpenResult=>ok?'ready':'try-again');
    void started?.then(finish,()=>finish('try-again'));
    return ()=>controller.abort();
  },[send,startRetry,allowStart]);
  const showCapture = !foxLayout || opening==='ready';
  type Preference = {client:AccountFreeformSend;value:boolean|null;retry:boolean|null;pending:boolean};
  const [preference,setPreference]=useState<Preference|null>(null);
  const verified=preference?.client===send?preference:null;
  const capture=verified?.value??null;
  const syncing=verified?.pending??Boolean(send.readCapturePreference);
  const retryCapture=verified?.retry??null;
  const preferenceRequest=useRef<AbortController|null>(null);
  useEffect(()=>{
    if(!showCapture||!send.readCapturePreference)return;
    const controller=new AbortController();
    preferenceRequest.current=controller;
    const finish=(value:boolean|null)=>{
      if(controller.signal.aborted||preferenceRequest.current!==controller)return;
      preferenceRequest.current=null;
      setPreference({client:send,value,retry:null,pending:false});
    };
    void send.readCapturePreference(controller.signal).then(finish,()=>finish(null));
    return ()=>{preferenceRequest.current?.abort();preferenceRequest.current=null;};
  },[send,showCapture]);
  function updateCapture() {
    if(preferenceRequest.current||!send.setCapturePreference)return;
    const wanted=retryCapture??(capture!==true);
    const controller=new AbortController();
    preferenceRequest.current=controller;
    setPreference({client:send,value:capture,retry:null,pending:true});
    const finish=(value:boolean|null)=>{
      if(controller.signal.aborted||preferenceRequest.current!==controller)return;
      preferenceRequest.current=null;
      setPreference({client:send,value,retry:value===null?wanted:null,pending:false});
    };
    void send.setCapturePreference(wanted,controller.signal).then(finish,()=>finish(null));
  }
  const newest=state.messages[state.messages.length-1];
  const last=newest?.requestId;
  const [displayAttempt,setDisplayAttempt]=useState(0);
  const [confirmation,setConfirmation]=useState<{id:string;attempt:number;ok:boolean}|null>(null);
  const displayReceipt=confirmation&&confirmation.id===last&&confirmation.attempt===displayAttempt?confirmation:null;
  // Runs only after React commits the response element; the request never
  // resends a turn. Cleanup discards acknowledgments for obsolete mounts.
  useEffect(()=>{
    if(!last||!send.acknowledgeShown)return;
    const controller=new AbortController();
    void send.acknowledgeShown(last,controller.signal).then(ok=>{
      if(!controller.signal.aborted)setConfirmation({id:last,attempt:displayAttempt,ok});
    },()=>{if(!controller.signal.aborted)setConfirmation({id:last,attempt:displayAttempt,ok:false});});
    return ()=>controller.abort();
  },[last,send,displayAttempt]);
  // Bind the card to its own received turn, never to an external guessed ID.
  const offer=send.acknowledgePreview&&send.confirmPreview&&capture===true&&!syncing?newest?.pathPreview:null;
  const previewId=offer?.previewId??null;
  const [previewState,setPreviewState]=useState<{client:AccountFreeformSend;id:string;status:PreviewStatus|'skip';shown:boolean}|null>(null);
  const localPreview=previewState?.client===send&&previewState?.id===previewId?previewState:null;
  const previewRequest=useRef<AbortController|null>(null);
  useEffect(()=>()=>{previewRequest.current?.abort();previewRequest.current=null;},[send,previewId]);
  const onPreviewShown=useCallback(async(id:string,signal:AbortSignal)=>{
    if(id!==previewId||!send.acknowledgePreview)return false;
    const ok=await send.acknowledgePreview(id,signal);
    if(ok&&!signal.aborted)setPreviewState(prev=>prev?.client===send&&prev.id===id?prev:{client:send,id,status:'unsaved',shown:true});
    return ok;
  },[send,previewId]);
  function skipPreview(){
    if(!previewId)return;
    send.skipPreview?.(previewId);
    setPreviewState({client:send,id:previewId,status:'skip',shown:false});
  }
  const replyDisplayReady=!send.acknowledgeShown||displayReceipt?.ok===true;
  function confirmPreview(){
    if(!previewId||!replyDisplayReady||!send.confirmPreview||localPreview?.shown!==true||localPreview.status!=='unsaved'||previewRequest.current)return;
    const controller=new AbortController();
    previewRequest.current=controller;
    setPreviewState({client:send,id:previewId,status:'saving',shown:true});
    const finish=(status:PreviewWrite)=>{
      if(controller.signal.aborted||previewRequest.current!==controller)return;
      previewRequest.current=null;
      setPreviewState({client:send,id:previewId,status,shown:true});
    };
    void send.confirmPreview(previewId,controller.signal).then(finish,()=>finish('check-saved'));
  }
  const awaitingDisplayAck=Boolean(last&&send.acknowledgeShown&&!displayReceipt);
  const busy=state.status==='pending'||awaitingDisplayAck;
  const canSend=!busy&&opening==='ready'&&!!state.draft.trim();
  const notice=state.status==='failed'?'没发出去，草稿还在。':
    state.status==='login-required'?'请重新登录，草稿还在。':
    state.status==='complete-path-not-saved'?'回复已收到，这条路径没有保存。':
    state.status==='pending'?'正在回复…':'';
  const canRestart=opening==='ready'&&!busy&&localPreview?.status!=='saving'&&Boolean(send.startConversationStatus||send.startConversation);
  function restartChat(){
    if(!canRestart||previewRequest.current)return;
    composer.reset();
    setConfirmation(null);
    setPreviewState(null);
    setStartRetry(attempt=>attempt+1);
  }
  const conversation = <>
    <View className="flex-row items-center justify-between">
      {!foxLayout&&<Text accessibilityRole="header" className="font-semibold text-stone-900">聊天</Text>}
      {!foxLayout&&canRestart&&(state.messages.length>0||state.draft.length>0)&&
        <Pressable testID="account-freeform-new-chat" accessibilityRole="button" onPress={restartChat}>
          <Text>新对话</Text>
        </Pressable>}
    </View>
    {showCapture&&send.setCapturePreference&&<View className="gap-1">
      <Pressable testID="account-freeform-capture" accessibilityRole="checkbox"
        accessibilityState={{checked:capture===true&&!syncing,disabled:syncing}} disabled={syncing} onPress={updateCapture}>
        <Text>{syncing?'正在核对整理设置…':retryCapture===false?'重试关闭整理路径':retryCapture===true?'重试开启整理路径':capture===true?'整理路径：已开启':'允许整理路径（可选）'}</Text>
      </Pressable>
      {capture===null&&!syncing&&<Text className="text-xs text-stone-600">未确认整理设置，这次不会保存路径。</Text>}
    </View>}
    {opening==='starting'&&<Text accessibilityLiveRegion="polite">{productSession==='checking'?'正在确认登录状态…':'正在开启对话…'}</Text>}
    {opening!=='starting'&&opening!=='ready'&&<View className="gap-1">
      <Text accessibilityLiveRegion="polite">{foxLayout&&opening==='not-available'?'聊天暂时不可用，消息未发送。':openingNotices[opening]??'暂时没能开启对话。'}</Text>
      {opening==='login-required'&&onOpenLogin
        ? <Pressable testID="account-freeform-open-login" accessibilityRole="link" onPress={onOpenLogin}>
          <Text>登录 / 注册</Text>
        </Pressable>
        : <Pressable testID="account-freeform-start-retry" accessibilityRole="button"
          onPress={productSession==='unavailable'?onRetrySession:()=>setStartRetry(i=>i+1)}><Text>{productSession==='unavailable'?'重试确认登录状态':'重试开启对话'}</Text></Pressable>}
    </View>}
    {foxLayout&&state.messages.length===0&&opening==='ready'&&<Text className="py-7 text-center text-stone-600">这是一个新对话。想说什么，都可以从这里开始。</Text>}
    {state.messages.map(item=><View key={item.requestId} className="gap-2">
      <Text testID="account-freeform-user" className={foxLayout?'self-end rounded-2xl border px-3 py-3 text-base':undefined}
        style={foxLayout?{maxWidth:'94%',backgroundColor:'#fae9d8',borderColor:'#f1e7de',color:'#30241d'}:undefined}>{item.text}</Text>
      {foxLayout?<View className="flex-row items-start gap-2" style={{maxWidth:'94%'}}>
        <DevVisualFox /><Text testID="account-freeform-reply" className="shrink rounded-2xl border px-3 py-3 text-base"
          style={{backgroundColor:'#fffcf9',borderColor:'#f1e7de',color:'#30241d'}}>{item.reply}</Text>
      </View>:<Text testID="account-freeform-reply">{item.reply}</Text>}
      {item.relatedHint&&<Text testID="account-freeform-related-hint" className="text-xs text-stone-600">
        待观察：另一次经历里，你也提到过类似的反应。
      </Text>}
    </View>)}
    {offer&&localPreview?.status!=='skip'&&<PendingExperienceCard key={offer.previewId}
      card={{id:offer.previewId,event:offer.event,reaction:offer.reaction}} currentId={previewId} allowed={true}
      status={localPreview?.status??'unsaved'} canConfirmPreview={replyDisplayReady&&localPreview?.shown===true}
      onShown={onPreviewShown} onSave={confirmPreview} onSkip={skipPreview} onOpenOwnPaths={renderOwnPaths?()=>setPathsOpen(true):undefined}/>}
  </>;
  const input = <TextInput testID="account-freeform-input" accessibilityLabel="写下你想说的"
      editable={!busy} value={state.draft} onChangeText={composer.edit}
      placeholder="写下你想说的" multiline maxLength={1000}
      className={foxLayout?"flex-1 rounded-full border px-4 py-2 text-base":undefined}
      style={foxLayout?{minHeight:42,maxHeight:100,borderColor:"#efe4d9",color:"#30241d"}:undefined} />;
  const submit = <Pressable testID="account-freeform-send" accessibilityRole="button" accessibilityLabel="发送"
      disabled={!canSend} onPress={()=>{if(canSend)void composer.submit(!preferenceRequest.current&&capture===true);}}
      className={foxLayout?'items-center justify-center rounded-full':undefined}
      style={foxLayout?{backgroundColor:'#a7461b',width:44,height:44,opacity:canSend?1:0.65}:undefined}>
      {foxLayout?<DevVisualIcon name="send" size={17} color="#fff" />:<Text>发送</Text>}
    </Pressable>;
  const status = <>
    {!!notice&&<Text accessibilityLiveRegion="polite">{notice}</Text>}
    {awaitingDisplayAck&&<Text accessibilityLiveRegion="polite">正在确认上一条回复…</Text>}
    {displayReceipt?.ok===false&&<View className="gap-1">
      <Text accessibilityLiveRegion="polite">上一条回复已显示，但未能确认下一轮会记得它。</Text>
      <Pressable testID="account-freeform-retry-context" accessibilityRole="button"
        disabled={busy} onPress={()=>setDisplayAttempt(attempt=>attempt+1)}>
        <Text>重试接续对话</Text>
      </Pressable>
    </View>}
  </>;
  return <View testID="account-freeform-panel" className={foxLayout?"flex-1":"gap-3"} style={foxLayout?{backgroundColor:'#faf6f1'}:undefined}>
    {foxLayout?<><View className="gap-2 px-4 pb-2">
      <View className="flex-row items-center justify-between gap-1">
        <Pressable testID="dev-chat-history" accessibilityRole="button" accessibilityLabel="对话列表" accessibilityState={{expanded:menuOpen}} onPress={()=>setMenuOpen(v=>!v)}
          className="items-center justify-center" style={{width:44,height:44}}>
          <DevVisualIcon name="menu-outline" size={24} color="#69574b" />
        </Pressable>
        <Text accessibilityRole="header" className="flex-1 font-bold" style={{color:'#30241d',fontSize:22,fontFamily:'Georgia'}}>EmotionFlow</Text>
        <DevVisualFox />
      </View>
      <Text className="self-start rounded-full px-2 py-1 text-xs" style={{backgroundColor:'#f0e9e1',color:'#51433a'}}>AI 陪伴 · 非诊断 ⓘ</Text>
      {menuOpen&&<View className="gap-2 rounded-2xl border border-stone-200 p-3">
        <Text>当前对话</Text>
        <Pressable accessibilityRole="button" disabled={!canRestart} onPress={()=>{restartChat();setMenuOpen(false);}}><Text>新对话</Text></Pressable>
      </View>}
    </View>
    <ScrollView ref={scroll} className="flex-1" keyboardShouldPersistTaps="handled" onContentSizeChange={()=>scroll.current?.scrollToEnd({animated:false})}
      contentContainerStyle={{paddingHorizontal:16,paddingTop:14,gap:12,paddingBottom:20}}>
      {conversation}
    </ScrollView>
    <View className="gap-1 px-4 py-2">
      {status}
      <View className="flex-row items-center gap-2">
        <Pressable accessibilityRole="button" accessibilityLabel="聊天选项" onPress={()=>setMenuOpen(v=>!v)}
          className="items-center justify-center rounded-full border" style={{width:36,height:36,borderColor:'#e2d7cc'}}>
          <DevVisualIcon name="add" size={22} color="#69574b" />
        </Pressable>{input}{submit}
      </View>
    </View></>:<>{conversation}{input}{submit}{status}</>}
    {pathsOpen&&renderOwnPaths&&<Modal animationType="none" onRequestClose={closePaths}>
      <ScrollView className="flex-1 bg-stone-50" keyboardShouldPersistTaps="handled"
        contentContainerStyle={{padding:16,gap:16,width:'100%',maxWidth:430,alignSelf:'center'}}>
        {renderOwnPaths(closePaths)}
      </ScrollView>
    </Modal>}
  </View>;
}
