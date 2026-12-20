import React, {useEffect,useMemo,useState} from 'react';
import {Pressable,Text,TextInput,View} from 'react-native';
import {createAccountComposer} from './accountComposer.mjs';

type Message={requestId:string;text:string;reply:string};
type ComposerState={draft:string;messages:Message[];status:string};
export type AccountFreeformSend=(input:{text:string;requestId:string;consent:boolean},signal:AbortSignal)=>
  Promise<{status:string;requestId?:string;reply?:string;pathStatus?:string}>;
const empty:ComposerState={draft:'',messages:[],status:'idle'};
export function AccountFreeformPanel({send,newId,pathConsent}:{
  send:AccountFreeformSend;newId:()=>string;pathConsent:boolean;
}) {
  const [state,setState]=useState<ComposerState>(empty);
  const composer=useMemo(()=>createAccountComposer({send,newId,update:setState}),[send,newId]);
  useEffect(()=>()=>composer.dispose(),[composer]);
  const busy=state.status==='pending';
  const notice=state.status==='failed'?'没发出去，草稿还在。':
    state.status==='login-required'?'请重新登录，草稿还在。':
    state.status==='complete-path-not-saved'?'回复已收到，这条路径没有保存。':
    busy?'正在回复…':'';
  return <View testID="account-freeform-panel" className="gap-3">
    {state.messages.map(item=><View key={item.requestId} className="gap-2">
      <Text testID="account-freeform-user">{item.text}</Text>
      <Text testID="account-freeform-reply">{item.reply}</Text>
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
