import React, {useEffect,useState} from 'react';
import {Pressable,Text,View} from 'react-native';

type PreviewStatus='unsaved'|'saving'|'saved'|'check-saved'|'not-current';
type Props={
  card:{id:string;event:string;reaction:string}|null;
  currentId:string|null;
  status:PreviewStatus;
  allowed:boolean;
  canConfirmPreview?:boolean;
  onShown?:(previewId:string,signal:AbortSignal)=>Promise<boolean>;
  onSave:()=>void;
  onSkip:()=>void;
  onOpenOwnPaths?:()=>void;
};
const notice:Record<PreviewStatus,string>={
  unsaved:'还没保存。',saving:'正在确认这条路径…',saved:'已保存到待观察。',
  'check-saved':'还不能确认有没有保存。可以去路径里看一下。',
  'not-current':'这份预览已失效。可以继续聊。',
};

// Optional surface inside the existing chat panel. Never called on render
// to write or navigate; safety checks also live independently on the server.
export function PendingExperienceCard({card,currentId,status,allowed,canConfirmPreview=true,onShown,onSave,onSkip,onOpenOwnPaths}:Props){
 const renderId=allowed&&card?.id===currentId?card?.id:null;
 const receiptId=status==='unsaved'?renderId:null;
 const [attempt,setAttempt]=useState(0);
 const [receiptResult,setReceiptResult]=useState<{id:string;attempt:number;ok:boolean}|null>(null);
 const receiptFailed=Boolean(receiptId&&receiptResult?.id===receiptId&&receiptResult.attempt===attempt&&!receiptResult.ok);
 useEffect(()=>{
   if(!receiptId||!onShown)return;
   const controller=new AbortController();
   const finish=(ok:boolean)=>{
     if(!controller.signal.aborted)setReceiptResult({id:receiptId,attempt,ok});
   };
   void onShown(receiptId,controller.signal).then(finish,()=>finish(false));
   return ()=>controller.abort();
 },[receiptId,onShown,attempt]);
 if(!renderId||!card)return null;
 const canConfirm=status==='unsaved';
 return <View testID="account-path-preview" className="gap-2 rounded-xl border border-stone-200 p-3">
   <Text accessibilityRole="header">只留这段经历？</Text>
   <Text testID="account-path-preview-event">{card.event}</Text>
   <Text testID="account-path-preview-reaction">{card.reaction}</Text>
   <Text accessibilityLiveRegion="polite" testID="account-path-preview-status">{receiptFailed?'还没保存，刚才没能确认这份预览。你可以重试，或先不记。':notice[status]}</Text>
   {receiptFailed&&<Pressable testID="account-path-preview-retry" accessibilityRole="button" onPress={()=>setAttempt(previous=>previous+1)}>
     <Text>重试确认预览</Text>
   </Pressable>}
   {canConfirm&&<View className="flex-row gap-3">
     <Pressable testID="account-path-preview-confirm" accessibilityRole="button" accessibilityState={{disabled:!canConfirmPreview||receiptFailed}} disabled={!canConfirmPreview||receiptFailed} onPress={onSave}>
       <Text>记下这一段</Text>
     </Pressable>
     <Pressable testID="account-path-preview-skip" accessibilityRole="button" onPress={onSkip}>
       <Text>先不记</Text>
     </Pressable>
   </View>}
   {(status==='saved'||status==='check-saved')&&onOpenOwnPaths&&
    <Pressable testID="account-path-preview-open" accessibilityRole="button" onPress={onOpenOwnPaths}>
     <Text>查看我的路径</Text>
    </Pressable>}
 </View>;
}
