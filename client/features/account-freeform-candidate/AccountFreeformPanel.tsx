import React, {useEffect,useMemo,useRef,useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {createAccountComposer} from './accountComposer';

type Message={requestId:string;text:string;reply:string;relatedHint?:true};
type ComposerState={draft:string;messages:Message[];status:string};
export type AccountFreeformSend=((input:{text:string;requestId:string;consent:boolean},signal:AbortSignal)=>
  Promise<{status:string;requestId?:string;reply?:string;pathStatus?:string;hint?:{anchor:string}|null}>)
  & {startConversation?:(signal:AbortSignal)=>Promise<boolean>;
    acknowledgeShown?:(requestId:string,signal:AbortSignal)=>Promise<boolean>;
    readCapturePreference?:(signal:AbortSignal)=>Promise<boolean|null>;
    setCapturePreference?:(captureEnabled:boolean,signal:AbortSignal)=>Promise<boolean|null>;
  };
const empty:ComposerState={draft:'',messages:[],status:'idle'};
export function AccountFreeformPanel({send,newId}:{
  send:AccountFreeformSend;newId:()=>string;
}) {
  const [state,setState]=useState<ComposerState>(empty);
  const composer=useMemo(()=>createAccountComposer({send,newId,update:setState}),[send,newId]);
  useEffect(()=>()=>composer.dispose(),[composer]);
  const [startRetry,setStartRetry]=useState(0);
  const [openingResult,setOpeningResult]=useState<{client:AccountFreeformSend;attempt:number;ok:boolean}|null>(null);
  const opening=!send.startConversation?'ready':
    openingResult?.client===send&&openingResult?.attempt===startRetry?(openingResult.ok?'ready':'failed'):'starting';
  useEffect(()=>{
    if(!send.startConversation)return;
    const controller=new AbortController();
    const finish=(ok:boolean)=>{
      if(!controller.signal.aborted)setOpeningResult({client:send,attempt:startRetry,ok});
    };
    void send.startConversation(controller.signal).then(finish,()=>finish(false));
    return ()=>controller.abort();
  },[send,startRetry]);
  type Preference = {client:AccountFreeformSend;value:boolean|null;retry:boolean|null;pending:boolean};
  const [preference,setPreference]=useState<Preference|null>(null);
  const verified=preference?.client===send?preference:null;
  const capture=verified?.value??null;
  const syncing=verified?.pending??Boolean(send.readCapturePreference);
  const retryCapture=verified?.retry??null;
  const preferenceRequest=useRef<AbortController|null>(null);
  useEffect(()=>{
    if(!send.readCapturePreference)return;
    const controller=new AbortController();
    preferenceRequest.current=controller;
    const finish=(value:boolean|null)=>{
      if(controller.signal.aborted||preferenceRequest.current!==controller)return;
      preferenceRequest.current=null;
      setPreference({client:send,value,retry:null,pending:false});
    };
    void send.readCapturePreference(controller.signal).then(finish,()=>finish(null));
    return ()=>{preferenceRequest.current?.abort();preferenceRequest.current=null;};
  },[send]);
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
  const last=state.messages[state.messages.length-1]?.requestId;
  const [confirmation,setConfirmation]=useState<{id:string;ok:boolean}|null>(null);
  // Runs only after React commits the response element; the request never
  // resends a turn. Cleanup discards acknowledgments for obsolete mounts.
  useEffect(()=>{
    if(!last||!send.acknowledgeShown)return;
    const controller=new AbortController();
    void send.acknowledgeShown(last,controller.signal).then(ok=>{
      if(!controller.signal.aborted)setConfirmation({id:last,ok});
    },()=>{if(!controller.signal.aborted)setConfirmation({id:last,ok:false});});
    return ()=>controller.abort();
  },[last,send]);
  const awaitingDisplayAck=Boolean(last&&send.acknowledgeShown&&confirmation?.id!==last);
  const busy=state.status==='pending'||awaitingDisplayAck;
  const canSend=!busy&&opening==='ready'&&!!state.draft.trim();
  const notice=state.status==='failed'?'没发出去，草稿还在。':
    state.status==='login-required'?'请重新登录，草稿还在。':
    state.status==='complete-path-not-saved'?'回复已收到，这条路径没有保存。':
    state.status==='pending'?'正在回复…':confirmation?.id===last&&confirmation?.ok===false?'上一条回复未能加入对话上下文。':'';
  return <View testID="account-freeform-panel" className="gap-3">
    {send.setCapturePreference&&<View className="gap-1">
      <Pressable testID="account-freeform-capture" accessibilityRole="checkbox"
        accessibilityState={{checked:capture===true&&!syncing,disabled:syncing}} disabled={syncing} onPress={updateCapture}>
        <Text>{syncing?'正在核对整理设置…':retryCapture===false?'重试关闭整理路径':retryCapture===true?'重试开启整理路径':capture===true?'整理路径：已开启':'允许整理路径（可选）'}</Text>
      </Pressable>
      {capture===null&&!syncing&&<Text className="text-xs text-stone-600">未确认整理设置。你仍可以聊天，这次不会保存路径。</Text>}
    </View>}
    {opening==='starting'&&<Text accessibilityLiveRegion="polite">正在开启对话…</Text>}
    {opening==='failed'&&<Pressable testID="account-freeform-start-retry" accessibilityRole="button"
      onPress={()=>setStartRetry(i=>i+1)}><Text>重试开启对话</Text></Pressable>}
    {state.messages.map(item=><View key={item.requestId} className="gap-2">
      <Text testID="account-freeform-user">{item.text}</Text>
      <Text testID="account-freeform-reply">{item.reply}</Text>
      {item.relatedHint&&<Text testID="account-freeform-related-hint" className="text-xs text-stone-600">
        待观察：另一次经历里，你也提到过类似的反应。
      </Text>}
    </View>)}
    <TextInput testID="account-freeform-input" accessibilityLabel="写下你想说的"
      editable={!busy} value={state.draft} onChangeText={composer.edit}
      placeholder="写下你想说的" multiline maxLength={1000} />
    <Pressable testID="account-freeform-send" accessibilityRole="button" accessibilityLabel="发送"
      disabled={!canSend} onPress={()=>{if(canSend)void composer.submit(!preferenceRequest.current&&capture===true);}}>
      <Text>发送</Text>
    </Pressable>
    {!!notice&&<Text accessibilityLiveRegion="polite">{notice}</Text>}
  </View>;
}
