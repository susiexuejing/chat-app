import React, {useEffect,useMemo,useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {createAccountComposer} from './accountComposer';

type Message={requestId:string;text:string;reply:string;relatedHint?:true};
type ComposerState={draft:string;messages:Message[];status:string};
export type AccountFreeformSend=((input:{text:string;requestId:string;consent:boolean},signal:AbortSignal)=>
  Promise<{status:string;requestId?:string;reply?:string;pathStatus?:string;hint?:{anchor:string}|null}>)
  & {acknowledgeShown?:(requestId:string,signal:AbortSignal)=>Promise<boolean>};
const empty:ComposerState={draft:'',messages:[],status:'idle'};
export function AccountFreeformPanel({send,newId,pathConsent}:{
  send:AccountFreeformSend;newId:()=>string;pathConsent:boolean;
}) {
  const [state,setState]=useState<ComposerState>(empty);
  const composer=useMemo(()=>createAccountComposer({send,newId,update:setState}),[send,newId]);
  useEffect(()=>()=>composer.dispose(),[composer]);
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
  const notice=state.status==='failed'?'没发出去，草稿还在。':
    state.status==='login-required'?'请重新登录，草稿还在。':
    state.status==='complete-path-not-saved'?'回复已收到，这条路径没有保存。':
    state.status==='pending'?'正在回复…':confirmation?.id===last&&confirmation?.ok===false?'上一条回复未能加入对话上下文。':'';
  return <View testID="account-freeform-panel" className="gap-3">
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
      disabled={busy||!state.draft.trim()} onPress={()=>{void composer.submit(pathConsent);}}>
      <Text>发送</Text>
    </Pressable>
    {!!notice&&<Text accessibilityLiveRegion="polite">{notice}</Text>}
  </View>;
}
