import React, {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Modal,Pressable,ScrollView,Text,TextInput,View} from 'react-native';
import {ProductBrandMark, PRODUCT_BRAND} from '@/features/product-entry/ProductBrandMark';
import {DevVisualIcon} from '@/features/dev-journey/DevConversation';
import {canRetryAccountSend,createAccountComposer,type ComposerState} from './accountComposer';
import {PendingExperienceCard} from './PendingExperienceCard';
import type {ChatHistoryClient,ChatHistoryCursor,ChatHistorySummary} from './accountFreeformClient';
import {restoreAccountThread} from './restoreAccountThread';

type PathPreview={previewId:string;replyId:string;conversation:string;event:string;reaction:string;status:'unsaved'};
type PreviewWrite='saved'|'check-saved'|'not-current';
type PreviewStatus='unsaved'|'saving'|PreviewWrite;
type ChatOpenResult='ready'|'login-required'|'not-permitted'|'not-available'|'not-current'|'try-again'|'cancelled';
type PanelOpenResult=ChatOpenResult|'read-only';
const openingNotices: Partial<Record<ChatOpenResult,string>>={
  'login-required':'请先登录 DEV 测试账号，再回来重试。',
  'not-permitted':'这次请求未获允许，暂时无法开启聊天。',
  'not-available':'当前无法开启 DEV 自由聊天。',
  'not-current':'这段对话已失效，可以重试开启。',
  'try-again':'暂时没能开启对话，可以稍后重试。',
};
export type AccountFreeformSend=((input:{text:string;requestId:string;consent:boolean;retryOfRequestId?:string},signal:AbortSignal)=>
  Promise<{status:string;requestId?:string;reply?:string;pathStatus?:string;historyStatus?:'not-saved';hint?:{anchor:string}|null;pathPreview?:PathPreview}>)
  & {history?:ChatHistoryClient; cognitionRetryEnabled?:boolean; derivedReceiptRecoveryEnabled?:boolean;
    startConversation?:(signal:AbortSignal)=>Promise<boolean>;
    startConversationStatus?:(signal:AbortSignal)=>Promise<ChatOpenResult>;
    acknowledgeShown?:(requestId:string,signal:AbortSignal)=>Promise<boolean>;
    acknowledgePreview?:(previewId:string,signal:AbortSignal)=>Promise<boolean>;
    confirmPreview?:(previewId:string,signal:AbortSignal)=>Promise<PreviewWrite>;
    skipPreview?:(previewId:string)=>void;
    readCapturePreference?:(signal:AbortSignal)=>Promise<boolean|null>;
    setCapturePreference?:(captureEnabled:boolean,signal:AbortSignal)=>Promise<boolean|null>;
  };
const empty:ComposerState={draft:'',messages:[],outgoing:null,status:'idle'};
export function AccountFreeformPanel({send,newId,renderOwnPaths,foxLayout=false,onSessionExpired,initialConversation}:{
  send:AccountFreeformSend;newId:()=>string;foxLayout?:boolean;onSessionExpired?:()=>void;initialConversation?:string;renderOwnPaths?:(close:()=>void)=>React.ReactNode;
}) {
  const [state,setState]=useState<ComposerState>(empty);
  const [pathsOpen,setPathsOpen]=useState(false);
  const [menuOpen,setMenuOpen]=useState(false);
  useEffect(()=>{
    if(!menuOpen||typeof window==='undefined')return;
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')setMenuOpen(false);};
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[menuOpen]);
  const scroll=useRef<ScrollView>(null);
  const closePaths=()=>setPathsOpen(false);
  const [startRetry,setStartRetry]=useState(0);
  const [conversationGeneration,setConversationGeneration]=useState(0);
  const composer=useMemo(()=>createAccountComposer({send,newId,update:setState,cognitionRetryEnabled:()=>send.cognitionRetryEnabled===true}),[send,newId,conversationGeneration]);
  const parked=useRef(new Map<typeof composer,string>());
  useEffect(()=>()=>{if(!parked.current.has(composer))composer.dispose();},[composer]);
  // Parked work belongs to this authenticated account/session only.
  useEffect(()=>()=>{for(const old of parked.current.keys())old.dispose();parked.current.clear();},[send]);
  const [chosen,setChosen]=useState<string|null>(initialConversation??null);
  const [current,setCurrent]=useState<string|null>(null);
  const [title,setTitle]=useState('新对话');
  const [historyItems,setHistoryItems]=useState<ChatHistorySummary[]>([]);
  const [nextHistory,setNextHistory]=useState<ChatHistoryCursor|null>(null);
  const [historyNotice,setHistoryNotice]=useState('');
  const [historyReload,setHistoryReload]=useState(0);
  const [historyProof,setHistoryProof]=useState<ChatHistoryClient|null>(null);
  const historyRequest=useRef<AbortController|null>(null);
  const renameRequest=useRef<AbortController|null>(null);
  const titleEditVersion=useRef(0);
  const [renaming,setRenaming]=useState<{id:string;value:string}|null>(null);
  const [renamingBusy,setRenamingBusy]=useState(false);
  const history=send.history;
  const durableHistory=Boolean(history&&historyProof===history);
  const authExpired=useRef(onSessionExpired);
  useEffect(()=>{authExpired.current=onSessionExpired;},[onSessionExpired]);
  const fetchHistory=useCallback(async(before:ChatHistoryCursor|null)=>{
    if(!history)return;
    historyRequest.current?.abort();
    const controller=new AbortController();
    historyRequest.current=controller;
    setHistoryNotice('正在加载聊天记录…');
    try{
      const page=await history.list(before,controller.signal);
      if(controller.signal.aborted)return;
      if(page.status!=='history'){
        setHistoryProof(null);
        setHistoryNotice('暂时无法读取聊天记录。');
        if(page.status==='login-required')authExpired.current?.();
        return;
      }
      setHistoryProof(history);
      setHistoryNotice('');
      setNextHistory(page.next);
      setHistoryItems(items=>before?[...items,...page.items.filter(row=>!items.some(old=>old.conversation===row.conversation))]:page.items);
    }catch{if(!controller.signal.aborted)setHistoryNotice('暂时无法读取聊天记录。');}
    finally{if(historyRequest.current===controller)historyRequest.current=null;}
  },[history]);
  useEffect(()=>{
    if(menuOpen)void fetchHistory(null);
    return ()=>historyRequest.current?.abort();
  },[fetchHistory,menuOpen,historyReload]);
  useEffect(()=>()=>renameRequest.current?.abort(),[send]);
  const [openingResult,setOpeningResult]=useState<{client:AccountFreeformSend;attempt:number;result:PanelOpenResult}|null>(null);
  const opening=!send.startConversationStatus&&!send.startConversation?'ready':
    openingResult?.client===send&&openingResult?.attempt===startRetry?openingResult.result:'starting';
  useEffect(()=>{
    if(!send.startConversationStatus&&!send.startConversation)return;
    const controller=new AbortController();
    const finish=(result:PanelOpenResult)=>{
      if(!controller.signal.aborted)setOpeningResult({client:send,attempt:startRetry,result});
    };
    if(chosen&&history){
      void restoreAccountThread(history,chosen,controller.signal).then(result=>{
        if(controller.signal.aborted)return;
        if(result.status==='ready'||result.status==='read-only'){
          composer.restore(result.messages);
          setCurrent(chosen);
          setTitle(result.title);
        }
        finish(result.status==='invalid-request'?'try-again':result.status);
      },()=>finish('try-again'));
    }else{
      const started=send.startConversationStatus?.(controller.signal)??send.startConversation?.(controller.signal)
        .then((ok):ChatOpenResult=>ok?'ready':'try-again');
      void started?.then(result=>{
        if(!controller.signal.aborted&&result==='ready'){setCurrent(history?.current()??null);setTitle('新对话');}
        finish(result);
      },()=>finish('try-again'));
    }
    return ()=>controller.abort();
  },[send,startRetry,chosen,history,composer]);
  useEffect(() => {
    if (opening === 'login-required' || state.status === 'login-required') onSessionExpired?.();
  }, [opening, state.status, onSessionExpired]);
  type Preference = {client:AccountFreeformSend;value:boolean|null;retry:boolean|null;pending:boolean};
  const [preference,setPreference]=useState<Preference|null>(null);
  // Path capture stays in the dedicated rehearsal until product scope is approved.
  const showCapture=!foxLayout&&opening!=='read-only';
  const verified=showCapture&&preference?.client===send?preference:null;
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
    if(!showCapture||preferenceRequest.current||!send.setCapturePreference)return;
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
  const last=!newest?.restored?newest?.requestId:undefined;
  // An unnamed conversation only gets its permanent title after the reply is stored.
  useEffect(()=>{
    if(!foxLayout||!history||!current||!last||title!=='新对话'||state.status==='pending'||state.status==='complete-history-not-saved')return;
    const controller=new AbortController();
    const revision=titleEditVersion.current;
    void history.read(current,null,controller.signal).then(page=>{
      if(controller.signal.aborted||revision!==titleEditVersion.current||page.status!=='transcript'||page.conversation!==current)return;
      setTitle(previous=>previous==='新对话'?page.title:previous);
    },()=>undefined);
    return ()=>controller.abort();
  },[foxLayout,history,current,last,title,state.status]);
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
  // Independent recovery receipt, only after the actual restored reply is
  // rendered and the active server negotiated this explicit feature. Read-only
  // history and prefetch do not acknowledge or restart derived work.
  const recoveredLast=opening==='ready'&&newest?.restored===true&&send.derivedReceiptRecoveryEnabled===true?newest.requestId:undefined;
  useEffect(()=>{
    if(!recoveredLast||!send.acknowledgeShown)return;
    const controller=new AbortController();
    void send.acknowledgeShown(recoveredLast,controller.signal).catch(()=>undefined);
    return ()=>controller.abort();
  },[recoveredLast,send]);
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
  const canSend=!busy&&!renamingBusy&&!state.outgoing&&opening==='ready'&&!!state.draft.trim();
  const notice=state.status==='failed'?'没收到回复。原消息已保留，可以重试。':
    state.status==='timed-out'?'等了一会儿，还没收到回复。原消息已保留。':
    state.status==='login-required'?'请重新登录后再聊天。原消息仍在当前页面。':
    state.status==='limited'?'暂时无法继续发送，原消息已保留。':
    state.status==='not-current'?'这段对话已失效，原消息仍在当前页面。':
    (state.status==='not-permitted'||state.status==='not-available')?'暂时无法发送，原消息已保留，可以手动重试。':
    state.status==='complete-history-not-saved'?'回复已收到，但本轮未能保存到聊天记录。':
    state.status==='complete-path-not-saved'?'回复已收到，这条路径没有保存。':
    state.status==='pending'?'正在回复…':'';
  // Only park a send when the authenticated server confirms durable history.
  const canPark=durableHistory&&state.status==='pending'&&Boolean(current)&&parked.current.size<4;
  // A product draft is usable as a blank screen even when DEV cannot open a
  // send session. The explicit New Chat control never falls back to history.
  const canStartThread=Boolean(send.startConversationStatus||send.startConversation);
  const canOfferNewChat=foxLayout?canStartThread&&opening!=='login-required':opening==='ready'||opening==='read-only';
  const canRestart=canOfferNewChat&&opening!=='starting'&&(!busy||canPark)&&localPreview?.status!=='saving'&&canStartThread;
  const canRead=canRestart||(durableHistory&&!busy&&!renamingBusy&&
    (opening==='read-only'||opening==='not-available'||opening==='not-permitted'||opening==='not-current'||opening==='try-again'));
  const parkedThread=(id:string)=>[...parked.current.values()].includes(id);
  function changeChat(id:string|null){
    if(id!==null&&id===current){setMenuOpen(false);return;}
    if(!(id===null?canRestart:canRead)||previewRequest.current||renamingBusy||(id!==null&&parkedThread(id)))return;
    if(canPark&&current){
      if(!composer.park(settled=>{
        if(!parked.current.delete(composer))return;
        composer.dispose();
        if(settled==='login-required')authExpired.current?.();
        setHistoryReload(reload=>reload+1);
      }))return;
      parked.current.set(composer,current);
      setState(empty);
    }else composer.reset();
    setConfirmation(null);
    setPreviewState(null);
    setRenaming(null);
    setCurrent(null);
    setTitle(id===null?'新对话':historyItems.find(row=>row.conversation===id)?.title??'聊天记录');
    setChosen(id);
    setMenuOpen(false);
    setConversationGeneration(generation=>generation+1);
    setStartRetry(attempt=>attempt+1);
  }
  const restartChat=()=>changeChat(null);
  async function saveTitle(){
    const selection=renaming;
    if(opening!=='ready'||!history||!selection||!selection.value.trim()||renameRequest.current)return;
    const controller=new AbortController();
    titleEditVersion.current+=1;
    renameRequest.current=controller;
    setRenamingBusy(true);
    try{
      const result=await history.rename(selection.id,selection.value,controller.signal);
      if(controller.signal.aborted)return;
      if(result.status==='renamed'){
        if(current===selection.id)setTitle(result.title);
        setHistoryItems(items=>items.map(row=>row.conversation===selection.id?{...row,title:result.title}:row));
        setRenaming(null);
      }else{
        setHistoryNotice('暂时无法修改名称，请重试。');
        if(result.status==='login-required')authExpired.current?.();
      }
    }catch{if(!controller.signal.aborted)setHistoryNotice('暂时无法修改名称，请重试。');}
    finally{
      if(renameRequest.current===controller){renameRequest.current=null;if(!controller.signal.aborted)setRenamingBusy(false);}
    }
  }
  const conversation = <>
    <View className="flex-row items-center justify-between">
      {!foxLayout&&<Text accessibilityRole="header" className="font-semibold text-stone-900">聊天</Text>}
      {!foxLayout&&canRestart&&(state.messages.length>0||state.draft.length>0||state.outgoing)&&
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
    {opening==='starting'&&<Text accessibilityLiveRegion="polite">正在开启对话…</Text>}
    {!foxLayout&&opening==='read-only'&&<Text accessibilityLiveRegion="polite">聊天暂不可用，你仍可以查看已保存的对话。</Text>}
    {(!foxLayout||chosen!==null)&&opening!=='starting'&&opening!=='ready'&&opening!=='read-only'&&<View className="gap-1">
      <Text accessibilityLiveRegion="polite">{foxLayout?'暂时无法打开这段对话。':openingNotices[opening]??'暂时没能开启对话。'}</Text>
      <Pressable testID="account-freeform-start-retry" accessibilityRole="button"
        onPress={()=>setStartRetry(i=>i+1)}><Text>重试开启对话</Text></Pressable>
    </View>}
    {[...state.messages,...(state.outgoing?[{id:state.outgoing.id,text:state.outgoing.text,reply:null,relatedHint:false}]:[])].map(item=><View key={item.id} className="gap-2">
      <Text testID="account-freeform-user" className={foxLayout?'self-end rounded-2xl border px-3 py-3 text-base':undefined}
        style={foxLayout?{maxWidth:'94%',backgroundColor:'#fae9d8',borderColor:'#f1e7de',color:'#30241d'}:undefined}>{item.text}</Text>
      {item.reply!==null&&(foxLayout?<View className="flex-row items-start gap-2" style={{maxWidth:'94%'}}>
        <ProductBrandMark /><Text testID="account-freeform-reply" className="shrink rounded-2xl border px-3 py-3 text-base"
          style={{backgroundColor:'#fffcf9',borderColor:'#f1e7de',color:'#30241d'}}>{item.reply}</Text>
      </View>:<Text testID="account-freeform-reply">{item.reply}</Text>)}
      {item.relatedHint&&<Text testID="account-freeform-related-hint" className="text-xs text-stone-600">
        待观察：另一次经历里，你也提到过类似的反应。
      </Text>}
    </View>)}
    {offer&&localPreview?.status!=='skip'&&<PendingExperienceCard key={offer.previewId}
      card={{id:offer.previewId,event:offer.event,reaction:offer.reaction}} currentId={previewId} allowed={true}
      status={localPreview?.status??'unsaved'} canConfirmPreview={replyDisplayReady&&localPreview?.shown===true}
      onShown={onPreviewShown} onSave={confirmPreview} onSkip={skipPreview} onOpenOwnPaths={renderOwnPaths?()=>setPathsOpen(true):undefined}/>}
  </>;
  const input = <TextInput testID="account-freeform-input" accessibilityLabel="聊天消息"
      editable={!busy&&!state.outgoing} value={state.draft} onChangeText={composer.edit}
      placeholder="说不清也没关系，说一句就行。" multiline maxLength={1000}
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
    {opening==='ready'&&!busy&&canRetryAccountSend(state.status)&&
      <Pressable testID="account-freeform-retry-send" accessibilityRole="button" onPress={()=>void composer.retry()}>
        <Text>重试</Text>
      </Pressable>}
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
    {foxLayout?<><View testID="account-freeform-header" className="px-4 pb-2">
      <View className="flex-row items-center gap-2">
        <Pressable testID="dev-chat-history" accessibilityRole="button" accessibilityLabel="对话列表" accessibilityState={{expanded:menuOpen}} onPress={()=>setMenuOpen(v=>!v)}
          className="items-center justify-center" style={{width:44,height:44,flexShrink:0}}>
          <DevVisualIcon name="menu-outline" size={22} color="#69574b" />
        </Pressable>
        <View className="flex-1 flex-row items-center justify-end gap-1.5" style={{minWidth:0}}>
          <ProductBrandMark size={24} />
          <Text testID="account-freeform-wordmark" numberOfLines={1} className="font-bold"
            style={{color:'#51433a',fontSize:14,lineHeight:20,fontFamily:'Georgia',flexShrink:1}}>{PRODUCT_BRAND}</Text>
        </View>
      </View>
      <Text testID="account-freeform-title" accessibilityRole="header" numberOfLines={1} className="font-bold"
        style={{color:'#30241d',fontSize:22,lineHeight:28}}>{title}</Text>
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
      <Text testID="account-freeform-disclaimer"
        style={{color:'#69574b',fontSize:11,lineHeight:15,textAlign:'center'}}>AI 陪伴 · 非诊断 ⓘ</Text>
    </View></>:<>{conversation}{opening!=='read-only'&&<>{input}{submit}</>}{status}</>}
    {foxLayout&&menuOpen&&<View testID="dev-chat-history-overlay"
      style={{position:'absolute',top:0,bottom:0,left:0,right:0,zIndex:30,flexDirection:'row'}}>
      <Pressable testID="dev-chat-history-backdrop" accessibilityRole="button" accessibilityLabel="点击遮罩关闭聊天记录"
        onPress={()=>setMenuOpen(false)} style={{position:'absolute',top:0,bottom:0,left:0,right:0,backgroundColor:'rgba(48,36,29,0.30)'}} />
      <View testID="dev-chat-history-drawer" accessibilityViewIsModal className="gap-2 px-4 py-5"
        style={{width:'86%',maxWidth:340,height:'100%',backgroundColor:'#faf6f1',borderRightWidth:1,borderRightColor:'#e2d7cc'}}>
        <View className="flex-row items-center justify-between">
          <Text accessibilityRole="header" className="font-semibold text-stone-900">聊天记录</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="关闭聊天记录" onPress={()=>setMenuOpen(false)}><Text>关闭</Text></Pressable>
        </View>
        {canOfferNewChat&&<Pressable testID="dev-chat-new" accessibilityRole="button" accessibilityLabel="＋ 新对话"
          disabled={!canRestart} onPress={restartChat} className="flex-row items-center gap-2 rounded-xl px-3"
          style={{minHeight:44,backgroundColor:canRestart?'#a7461b':'#8a6757'}}>
          <View aria-hidden><DevVisualIcon name="add" size={19} color="#fff" /></View>
          <Text className="font-semibold" style={{color:'#fff'}}>新对话</Text>
        </Pressable>}
        {!!historyNotice&&<Text accessibilityLiveRegion="polite">{historyNotice}</Text>}
        {historyNotice==='暂时无法读取聊天记录。'&&
          <Pressable accessibilityRole="button" onPress={()=>setHistoryReload(v=>v+1)}><Text>重新加载</Text></Pressable>}
        {durableHistory&&current&&!state.messages.length&&!state.outgoing&&opening==='ready'&&
          <Pressable accessibilityRole="button" disabled={renamingBusy}
            onPress={()=>setRenaming({id:current,value:title})}><Text>命名当前新对话</Text></Pressable>}
        {durableHistory&&!historyNotice&&!historyItems.length&&<Text>还没有聊天记录。</Text>}
        <ScrollView style={{flexGrow:0,flexShrink:1}} keyboardShouldPersistTaps="handled">
          {durableHistory&&historyItems.map(row=><View key={row.conversation} className="mb-1 flex-row items-center rounded-xl"
            style={{backgroundColor:current===row.conversation?'#f8e7d5':'transparent'}}>
            <Pressable testID="dev-chat-history-entry" accessibilityRole="button" accessibilityLabel={row.title}
              accessibilityState={{selected:current===row.conversation}} className="flex-1 flex-row items-center gap-2 px-3"
              style={{minWidth:0,minHeight:44}}
              disabled={parkedThread(row.conversation)||(row.conversation!==current&&!canRead)} onPress={()=>changeChat(row.conversation)}>
              <View testID="dev-chat-history-entry-icon" aria-hidden><DevVisualIcon name="chatbubble-outline" size={17}
                color={current===row.conversation?'#94401b':'#69574b'} /></View>
              <Text numberOfLines={1} className={current===row.conversation?'font-semibold':undefined}
                style={{color:'#30241d',flexShrink:1}}>{row.title}</Text>
            </Pressable>
            {opening==='ready'&&<Pressable accessibilityRole="button" accessibilityLabel={'重命名 '+row.title} disabled={renamingBusy}
              className="items-center justify-center" style={{width:44,height:44}}
              onPress={()=>setRenaming({id:row.conversation,value:row.title})}><Text style={{color:'#69574b'}}>⋯</Text></Pressable>}
          </View>)}
        </ScrollView>
        {durableHistory&&nextHistory&&<Pressable accessibilityRole="button" disabled={!!historyRequest.current}
          onPress={()=>void fetchHistory(nextHistory)}><Text>加载更多</Text></Pressable>}
        {renaming&&<View className="gap-2">
          <Text>重命名对话</Text>
          <TextInput accessibilityLabel="对话名称" testID="account-freeform-rename-input" value={renaming.value} editable={!renamingBusy}
            maxLength={80} onChangeText={value=>setRenaming(old=>old?{...old,value}:null)} />
          <View className="flex-row gap-3">
            <Pressable accessibilityRole="button" disabled={renamingBusy||!renaming.value.trim()} onPress={()=>void saveTitle()}><Text>保存</Text></Pressable>
            <Pressable accessibilityRole="button" disabled={renamingBusy} onPress={()=>setRenaming(null)}><Text>取消</Text></Pressable>
          </View>
        </View>}
      </View>
    </View>}
    {pathsOpen&&renderOwnPaths&&<Modal animationType="none" onRequestClose={closePaths}>
      <ScrollView className="flex-1 bg-stone-50" keyboardShouldPersistTaps="handled"
        contentContainerStyle={{padding:16,gap:16,width:'100%',maxWidth:430,alignSelf:'center'}}>
        {renderOwnPaths(closePaths)}
      </ScrollView>
    </Modal>}
  </View>;
}
