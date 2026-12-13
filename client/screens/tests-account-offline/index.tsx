import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Screen } from '@/components/Screen';
import KindnessQuiz from '@/features/kindness-quiz/KindnessQuiz';
import type { KindnessLetter, KindnessReport } from '@/features/quiz-account/api';
import { createQuizRequestId, isQuizAuthPhoneAllowed, noSmsQuizPreview, protectedQuizAccountDev, publicQuizAccountReal, quizAccount } from '@/features/quiz-account/api';
import { presentQuizDimension } from '@/features/quiz-account/report-interpretation';
import { clearQuizReportVeil, useReportVisibility } from '@/features/quiz-account/useReportVisibility';

type Option = 'A' | 'B';
type Question = { id: string; prompt: string; options: Record<Option, string> };
type SavePayload = { submissionId: string; choices: ReadonlyArray<{ id: string; option: Option }> };
type Report = NonNullable<Awaited<ReturnType<typeof quizAccount.read>>['report']>;
type State = {
  view: 'list' | 'report' | 'answering' | 'completed' | 'login';
  signedIn: boolean; savedReport: Report | null; answers: Record<string,Option> | null;
  attempt: { stage: 'sending' | 'uncertain' | 'rejected' | 'reauth-needed'; requestId: number } | null;
  sequence: number; loginId: number | null; notice: string | null;
};
type Event = { type: string; id?: string; option?: Option; requestId?: number; reply?: unknown; loginId?: number | null };
type Effect = { requestId: number; body: SavePayload };
const questions: ReadonlyArray<Question> = require('./approved-quiz93-prompts.json');
// This shared reducer has no Node dependencies. The browser receives prompts/options, not the server scoring key.
const { createOfflineQuizUi } = require('../../../server/qa/ef394-pnvs-offline/quiz-ui-offline.mjs') as {
  createOfflineQuizUi(config: { questionIds: string[]; makeSubmissionId: () => string }): {
    initialState(config?: { signedIn: boolean; savedReport: Report | null }): State;
    transition(state: State, event: Event): { state: State; effect: Effect | null };
  }
};
const ctl = createOfflineQuizUi({ questionIds: questions.map(q=>q.id), makeSubmissionId: createQuizRequestId });
// This interval is a UI guard only; production backend and provider limits remain authoritative.
const productionRecovery=publicQuizAccountReal &&
  process.env.EXPO_PUBLIC_TESTS_ACCOUNT_PUBLIC_TARGET==='production' &&
  process.env.EXPO_PUBLIC_APP_ENV==='production';
const RECOVERY_COOLDOWN_MS=60_000;
// This build's two public routes are pinned by the server release manifest.
const productionPolicyLinks=[
  {id:'privacy',label:'隐私政策',href:'/ceshi/legal/privacy.html'},
  {id:'terms',label:'使用条款',href:'/ceshi/legal/terms.html'},
] as const;
const consentLabel=publicQuizAccountReal
  ? '我同意使用此手机号接收验证码并登录查看报告'
  : protectedQuizAccountDev
  ? '我同意使用指定合成身份进行本次测试登录'
  : '我同意使用演示身份进行本机登录验证';
const normalizePhone = (input: string) => {
  const value = input.trim().replace(/[\s-]/g, '');
  return /^1[3-9]\d{9}$/.test(value) ? '+86'+value : /^\+861[3-9]\d{9}$/.test(value) ? value : null;
};

function Button({label,action,secondary=false,disabled=false,testID,selected,compact=false}:{
  label:string;action:()=>void;secondary?:boolean;disabled?:boolean;testID?:string;selected?:boolean;compact?:boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityState={{disabled, selected}} aria-pressed={selected} testID={testID}
    onPress={action} disabled={disabled} style={[styles.button,secondary&&styles.secondary,compact&&styles.compact,selected&&styles.chosen,disabled&&styles.disabled]}>
    <Text style={[styles.buttonText,secondary&&styles.secondaryText]}>{label}</Text>
  </Pressable>;
}

type EntryProps = {
  standalone?: boolean;
  restoreAfterStandalone?: boolean;
  onStandaloneComplete?: () => void;
  onStandaloneCancel?: () => void;
};
export default function QuizAccountOfflineScreen({
  standalone=false, restoreAfterStandalone=false, onStandaloneComplete, onStandaloneCancel,
}: EntryProps = {}) {
  const [state,setState]=useState(()=>ctl.initialState());
  const stateRef=useRef(state);
  const [questionIndex,setQuestionIndex]=useState(0);
  const [intro,setIntro]=useState(false);
  const [confirmAbandon,setConfirmAbandon]=useState(false);
  const [latestLogin,setLatestLogin]=useState(false);
  const [kindness,setKindness]=useState(false);
  const [kindnessResult,setKindnessResult]=useState<KindnessReport|null>(null);
  const [kindnessHistory,setKindnessHistory]=useState<KindnessReport[]|null>(null);
  const [kindnessLogin,setKindnessLogin]=useState<'result'|'history'|null>(null);
  const kindnessSaveUnconfirmed=useRef(false);
  const kindnessPending=useRef<{submissionId:string;answers:KindnessLetter[]}|null>(null);
  const [masked,setMasked]=useState(true);
  const maskedRef=useRef(true);
  const hiddenEpoch=useRef(0);
  const [busy,setBusy]=useState(false);
  const busyRef=useRef(false);
  const [notice,setNotice]=useState('');
  const [returning,setReturning]=useState(standalone);
  const restoredAfterStandalone=useRef(false);
  const [logoutUnconfirmed,setLogoutUnconfirmed]=useState(false);
  const [phoneInput,setPhoneInput]=useState('');
  const [code,setCode]=useState('');
  const [challenge,setChallenge]=useState<{id:string;phone:string}|null>(null);
  const [sendTried,setSendTried]=useState(false);
  const [verifyTried,setVerifyTried]=useState(false);
  const [consent,setConsent]=useState(false);
  const nextUserSendAt=useRef(0);
  const setModel=(m:State)=>{stateRef.current=m;setState(m);};
  const apply=(event:Event)=>{
    const r=ctl.transition(stateRef.current,event);
    setModel(r.state);
    return r.effect;
  };
  const begin=()=>{
    if(busyRef.current)return false;
    busyRef.current=true;setBusy(true);return true;
  };
  const end=()=>{busyRef.current=false;setBusy(false);};
  const mask=()=>{
    hiddenEpoch.current++;
    if(kindnessResult||kindnessHistory!==null){setKindness(false);kindnessPending.current=null;kindnessSaveUnconfirmed.current=false;}
    setKindnessResult(null);setKindnessHistory(null);
    maskedRef.current=true;setMasked(true);
    if(typeof document!=='undefined') document.documentElement.dataset.efQuizReportMasked='1';
  };
  const reveal=(epoch:number)=>{
    if(epoch!==hiddenEpoch.current||typeof document!=='undefined'&&document.visibilityState==='hidden')return;
    clearQuizReportVeil();maskedRef.current=false;setMasked(false);
  };
  const resetLogin=()=>{
    setPhoneInput('');setCode('');setChallenge(null);setSendTried(false);setVerifyTried(false);setConsent(false);
  };
  const adoptRead=(report:Report|null,epoch:number,openReport=true)=>{
    const previous=stateRef.current;
    const m={...ctl.initialState({signedIn:true,savedReport:report}),sequence:previous.sequence};
    setModel(openReport&&report?ctl.transition(m,{type:'view-saved'}).state:m);
    if(openReport&&report)reveal(epoch);
    else if(!openReport)setNotice('已登录。可开始测试，也可在对应的测试卡片查看已保存结果。');
    else setNotice('这个账号还没有保存过「人格测试」的报告。');
  };
  const requestRead=async(automatic=false, showReport=true, latest=false)=>{
    const current=stateRef.current;
    if(logoutUnconfirmed||current.attempt||current.answers||!begin())return;
    const epoch=hiddenEpoch.current;
    setNotice('');
    try{
      const r=await quizAccount.read();
      if(epoch!==hiddenEpoch.current)return;
      if(r.status==='signed-in')adoptRead(r.report??null,epoch,showReport);
      else if(r.status==='login-required'){
        mask();
        setModel({...ctl.initialState(),sequence:stateRef.current.sequence});
        if(automatic)setNotice('登录已失效，请重新登录后回看报告。');
        else {resetLogin();setLatestLogin(latest);setReturning(!latest);}
      }else setNotice('暂时无法读取已保存报告，请稍后重试。');
    }catch{setNotice('暂时无法读取已保存报告，请稍后重试。');}
    finally{end();}
  };
  useEffect(()=>{
    if(noSmsQuizPreview||!restoreAfterStandalone||restoredAfterStandalone.current)return;
    restoredAfterStandalone.current=true;
    // The URL is only a UI hint. The server still verifies the session;
    // never reveal or save a report when confirming the returned session.
    void requestRead(true,false);
  // One check per arrival; re-renders must not repeat the request.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[restoreAfterStandalone]);
  useReportVisibility({
    hasProtectedReport:!!state.savedReport||!!kindnessResult||kindnessHistory!==null,
    onHide:()=>{
      if(kindnessResult||kindnessHistory!==null){
        setNotice('为了保护隐私，已隐藏五题测试记录。可在「你是哪种懂事」卡片点击「历史结果」继续查看。');
      }
      mask();
    },
    onResume:()=>{if(maskedRef.current&&stateRef.current.view==='report')void requestRead(true);},
  });

  const performSave=async(effect:Effect)=>{
    if(!begin())return;
    const epoch=hiddenEpoch.current;
    setNotice('');
    try{
      const reply=await quizAccount.save(effect.body);
      if(stateRef.current.attempt?.requestId!==effect.requestId)return;
      apply({type:'save-response',requestId:effect.requestId,reply});
      if(reply.status==='saved'&&stateRef.current.view==='report')reveal(epoch);
      if(reply.status==='login-required')mask();
    }catch{apply({type:'save-response',requestId:effect.requestId});}
    finally{end();}
  };
  const viewResult=()=>{
    if(busyRef.current||logoutUnconfirmed)return;
    setNotice('');
    try{
      const effect=apply({type:'view-result'});
      if(effect)void performSave(effect);
      else if(stateRef.current.view==='login')resetLogin();
    }catch{setNotice('无法准备提交，请重试。');}
  };
  const start=()=>{
    if(busyRef.current||logoutUnconfirmed)return;
    setIntro(false);setConfirmAbandon(false);setQuestionIndex(0);setNotice('');apply({type:'start'});
  };
  const submitPhone=async(recovery=false)=>{
    const phone=normalizePhone(phoneInput);
    if(!phone||!isQuizAuthPhoneAllowed(phone)||(publicQuizAccountReal&&!consent)||
       (sendTried&&(!recovery||!productionRecovery))||logoutUnconfirmed||busyRef.current)return;
    if(productionRecovery&&recovery&&Date.now()<nextUserSendAt.current){
      setNotice('请稍等，再重新获取验证码。');
      return;
    }
    if(!begin())return;
    if(productionRecovery)nextUserSendAt.current=Date.now()+RECOVERY_COOLDOWN_MS;
    if(recovery){setChallenge(null);setCode('');setVerifyTried(false);}
    setSendTried(true);setNotice('');
    try{
      const r=await quizAccount.sendChallenge(phone,createQuizRequestId(),consent);
      if(r.status==='pending'&&r.challengeId)setChallenge({id:r.challengeId,phone});
      else setNotice('未能确认验证码发送。本页不会自动重发。');
    }catch{setNotice('未能确认验证码发送。本页不会自动重发。');}
    finally{end();}
  };
  const finishKindness=async(intent:'result'|'history', afterVerify=false)=>{
    if(!publicQuizAccountReal||logoutUnconfirmed||!begin())return;
    setNotice('');
    const epoch=hiddenEpoch.current;
    try {
      const pending=kindnessPending.current;
      let r;
      if(intent==='result'&&pending){
        if(!afterVerify&&!stateRef.current.signedIn){
          r=await quizAccount.readKindness();
          if(epoch!==hiddenEpoch.current)return;
          if(r.status==='signed-in')r=await quizAccount.saveKindness(pending);
        }else r=await quizAccount.saveKindness(pending);
      }else r=await quizAccount.readKindness();
      if(intent==='result'&&r.status==='try-again'&&(afterVerify||stateRef.current.signedIn))kindnessSaveUnconfirmed.current=true;
      if(epoch!==hiddenEpoch.current||typeof document!=='undefined'&&document.visibilityState==='hidden')return;
      if(r.status==='login-required'){
        mask();setModel({...ctl.initialState(),sequence:stateRef.current.sequence});
        if(intent==='result'&&kindnessSaveUnconfirmed.current){
          kindnessPending.current=null;kindnessSaveUnconfirmed.current=false;setKindness(false);
          setNotice('未能确认保存。请用原手机号登录，先查看历史结果。');return;
        }
        if(afterVerify){setNotice('未能确认登录。请重新打开登录后再试。');return;}
        resetLogin();setKindnessLogin(intent);
      }else if(intent==='result'&&r.status==='saved'&&r.kindnessReport){
        if(!stateRef.current.signedIn)setModel({...ctl.initialState({signedIn:true,savedReport:null}),sequence:stateRef.current.sequence});
        reveal(epoch);kindnessSaveUnconfirmed.current=false;setKindnessHistory(null);setKindnessResult(r.kindnessReport);
      }else if(intent==='history'&&r.status==='signed-in'&&r.kindnessHistory){
        if(!stateRef.current.signedIn)setModel({...ctl.initialState({signedIn:true,savedReport:null}),sequence:stateRef.current.sequence});
        reveal(epoch);setKindnessResult(null);setKindnessHistory(r.kindnessHistory);
      }else setNotice('暂时无法读取或保存结果。请重试，本次答案仍保留。');
    }finally{end();}
  };
  const submitKindness=(answers:KindnessLetter[])=>{
    if(busyRef.current||logoutUnconfirmed)return;
    try{
      if(kindnessPending.current?.answers.join('')!==answers.join(''))kindnessPending.current={submissionId:createQuizRequestId(),answers};
      void finishKindness('result');
    }catch{setNotice('无法准备提交，请重试。');}
  };
  const exitKindness=()=>{
    if(busyRef.current)return;
    kindnessPending.current=null;kindnessSaveUnconfirmed.current=false;setKindness(false);setKindnessResult(null);setKindnessHistory(null);setNotice('');
  };
  const verify=async()=>{
    if(!challenge||!/^\d{6}$/.test(code)||!consent||verifyTried||!begin())return;
    let nextSave:Effect|null=null;
    let nextKindness:typeof kindnessLogin=null;
    setVerifyTried(true);setNotice('');
    try{
      const r=await quizAccount.verify(challenge.phone,code,challenge.id,consent);
      setCode('');
      if(r.status!=='verified'){
        setNotice('验证码无效、过期或核验未确认。本次验证码不能再次提交。');return;
      }
      resetLogin();
      if(standalone&&onStandaloneComplete){
        onStandaloneComplete();
      }else if(kindnessLogin){
        nextKindness=kindnessLogin;setKindnessLogin(null);
        if(!stateRef.current.signedIn)adoptRead(null,hiddenEpoch.current,false);
      }else if(returning||latestLogin){
        setReturning(false);setLatestLogin(false);
        const epoch=hiddenEpoch.current;
        const read=await quizAccount.read();
        if(epoch!==hiddenEpoch.current)return;
        if(read.status==='signed-in'){setIntro(false);adoptRead(read.report??null,epoch,latestLogin);}
        else setNotice('暂时无法读取报告，请返回测试首页重试。');
      }else{
        apply({type:'login-confirmed',loginId:stateRef.current.loginId});
        // The guest already chose 查看结果, then explicitly confirmed that intent
        // with 验证并查看结果. Login by itself never starts a save.
        nextSave=apply({type:'view-result'});
      }
    }catch{setCode('');setNotice('核验或读取尚未确认，请返回再试。');}
    finally{end();}
    if(nextSave)void performSave(nextSave);
    if(nextKindness)void finishKindness(nextKindness,true);
  };
  const cancelLogin=()=>{
    if(busyRef.current)return;
    resetLogin();setNotice('');
    if(standalone&&onStandaloneCancel){onStandaloneCancel();return;}
    if(kindnessLogin){setKindnessLogin(null);return;}
    setReturning(false);setLatestLogin(false);
    apply({type:'cancel-login'});
  };
  const logout=async()=>{
    if(!begin())return;
    mask();kindnessPending.current=null;kindnessSaveUnconfirmed.current=false;setKindness(false);setKindnessLogin(null);apply({type:'signed-out'});resetLogin();setReturning(false);setLatestLogin(false);setConfirmAbandon(false);setIntro(false);setNotice('');
    try{
      const r=await quizAccount.logout();
      setLogoutUnconfirmed(r.status!=='signed-out');
      if(r.status!=='signed-out')setNotice('已隐藏报告，但服务器尚未确认退出，请重试退出。');
    }catch{
      setLogoutUnconfirmed(true);setNotice('已隐藏报告，但服务器尚未确认退出，请重试退出。');
    }finally{end();}
  };

  if (noSmsQuizPreview && standalone) {
    return <Screen backgroundColor="#faf9f3"><View style={styles.page}>
      <Text accessibilityRole="header" style={styles.heading}>测试预览</Text>
      <Text style={styles.copy}>此预览不发短信、不保存报告。可以返回测试列表直接体验。</Text>
      {onStandaloneCancel&&<Button label="返回测试列表" action={onStandaloneCancel}/>}
    </View></Screen>;
  }
  const viewingLogin=returning||latestLogin||state.view==='login'||kindnessLogin!==null;
  const viewingPrior=latestLogin||kindnessLogin==='history';
  const exitAnswers=()=>{
    if(busyRef.current)return;
    if(Object.keys(stateRef.current.answers??{}).length>0)setConfirmAbandon(true);
    else apply({type:'abandon'});
  };
  const report=!masked&&state.view==='report'?state.savedReport:null;
  const locked=!!state.attempt&&state.attempt.stage!=='rejected';
  const q=questions[questionIndex];
  const normalizedInput=normalizePhone(phoneInput);
  const consentControl=(
        <Pressable accessibilityRole="checkbox" accessibilityLabel={consentLabel}
          accessibilityState={{checked:consent,disabled:busy||verifyTried}} aria-checked={consent} testID="quiz-account-consent"
          disabled={busy||verifyTried} onPress={()=>setConsent(previous=>!previous)} style={styles.consentRow}>
          <View style={[styles.consentBox,consent&&styles.consentSelected]}>{consent&&<Text style={styles.consentMark}>✓</Text>}</View>
          <Text style={styles.consentLabel}>{consentLabel}</Text>
        </Pressable>
  );
  const displayNotice=notice||({
    'save-unconfirmed':'保存尚未确认。可以重试原提交，旧报告不会在界面上被替换。',
    'invalid-submission':'这次提交未被接受，旧报告仍保留。',
    'submission-conflict':'提交状态有冲突，旧报告暂不替换。',
    'login-required':'登录已失效。请重新登录后查询已保存的报告。',
  } as Record<string,string>)[state.notice??''];
  return <Screen backgroundColor="#faf9f3"><View style={styles.page}>
    <Text style={styles.kicker}>{noSmsQuizPreview?'EmotionFlow · DEV 测试预览':publicQuizAccountReal?'EmotionFlow · 测试':protectedQuizAccountDev?'EmotionFlow · 受保护 DEV 合成验收':'EmotionFlow · 本机离线验收'}</Text>
    {noSmsQuizPreview&&<Text testID="EF_QUIZ_EXISTING_DEV_CESHI_BUILD" accessibilityLabel="DEV 测试预览：https://dev.douhaoyu.cn。无需登录，不发送短信，不保存报告。" style={styles.copy}>测试预览：无需登录，不发送短信，不保存报告。</Text>}
    {kindness && <View nativeID={kindnessResult?'ef-quiz-protected-report':undefined} style={viewingLogin?{display:'none'}:undefined}>
      <KindnessQuiz onBack={kindnessHistory!==null&&kindnessResult?()=>{setKindness(false);setKindnessResult(null);setNotice('');}:exitKindness}
        backLabel={kindnessHistory!==null&&kindnessResult?'返回历史结果':undefined} onSubmit={publicQuizAccountReal?submitKindness:undefined} result={kindnessResult?.winners} busy={busy}/>
    </View>}
    {kindness&&!viewingLogin ? null : viewingLogin ? <>
      <Text accessibilityRole="header" style={styles.heading}>{returning?'登录 / 注册':viewingPrior?'验证手机号，查看已保存结果':'验证手机号，查看免费结果'}</Text>
      <Text style={styles.copy}>{kindnessLogin==='history'?'验证后回到「你是哪种懂事」的历史结果。':latestLogin?'验证后打开「人格测试」最近一次保存的报告。':returning?'无需答题。新手机号首次验证即注册，已有账号直接登录。':'答题已完成。验证后查看并保存本次结果，返回修改不会丢失答案。'}</Text>
      {!publicQuizAccountReal&&<Text style={styles.copy}>{protectedQuizAccountDev?'仅用指定合成身份，不发真实短信。':'仅用本机演示身份，不发真实短信。'}</Text>}
      <TextInput accessibilityLabel="中国大陆手机号" testID="quiz-account-phone"
        placeholder="中国大陆手机号" inputMode="tel" autoComplete="off" value={phoneInput}
        onChangeText={setPhoneInput} editable={!sendTried&&!busy} maxLength={18} style={styles.input}/>
      {productionRecovery&&Platform.OS==='web'&&<View style={styles.policyLinks}>
        {productionPolicyLinks.map(({id,label,href})=>React.createElement('a',{
          key:id,href,target:'_blank',rel:'noopener noreferrer','data-testid':`quiz-account-policy-${id}`,
          style:{color:'#315844',textDecoration:'underline',fontSize:16,paddingBlock:8},
        },label))}
      </View>}
      {publicQuizAccountReal&&consentControl}
      <Button label={challenge?'验证码已发送':'获取验证码'} testID="quiz-account-send" action={()=>void submitPhone()}
        disabled={!!challenge||busy||sendTried||(publicQuizAccountReal&&!consent)||!normalizedInput||!isQuizAuthPhoneAllowed(normalizedInput)}/>
      {challenge&&<>
        <TextInput accessibilityLabel="六位验证码" testID="quiz-account-code" placeholder="输入 6 位验证码"
          inputMode="numeric" autoComplete="sms-otp" value={code}
          onChangeText={setCode} editable={!verifyTried&&!busy} maxLength={6} style={styles.input}/>
        {publicQuizAccountReal?<Text style={styles.copy}>验证码请勿转发。</Text>:consentControl}
        <Button label={returning?'登录 / 注册':kindnessLogin==='history'?'查看历史结果':latestLogin?'查看最近一次结果':'查看免费结果'} testID="quiz-account-verify" action={()=>void verify()}
          disabled={busy||verifyTried||!consent||!/^\d{6}$/.test(code)}/>
      </>}
      {productionRecovery&&sendTried&&<Button label="重新获取验证码" testID="quiz-account-resend" secondary
        action={()=>void submitPhone(true)} disabled={busy||!consent}/>}
      <Button label={returning||viewingPrior?'返回测试列表':'返回修改答案'} testID="quiz-account-cancel-login" action={cancelLogin} secondary disabled={busy}/>
    </> : kindnessHistory!==null ? <View nativeID="ef-quiz-protected-report" style={styles.catalog}>
      <Text accessibilityRole="header" style={styles.heading}>历史结果：你是哪种懂事</Text>
      {kindnessHistory.length===0&&<Text style={styles.copy}>这个账号还没有已保存的五题测试结果。</Text>}
      {kindnessHistory.map(item=><Button key={item.id} label={new Date(item.createdAt).toLocaleString('zh-CN')+' · 查看结果'} action={()=>{setKindnessResult(item);setKindness(true);}} secondary/>)}
      <Button label="返回测试列表" action={exitKindness} secondary/>
    </View> : state.view==='list' ? <>
      {intro ? <>
        <Text accessibilityRole="header" style={styles.heading}>测试说明</Text>
        <Text style={styles.copy}>93 道二选一题。没有标准答案，请选择更接近你的选项。</Text>
        <Text style={styles.copy}>先答题，完成后再选择是否登录并保存报告。结果仅供自我探索，不构成诊断。</Text>
        <Text testID="quiz-account-plus86-note" style={styles.copy}>查看和保存报告时才需要验证，当前流程仅支持中国大陆 +86 手机号格式。</Text>
        <Button label="开始测试" testID="quiz-account-start" action={start} disabled={busy||logoutUnconfirmed}/>
        <Button label="返回测试列表" testID="quiz-account-intro-return" action={()=>setIntro(false)} secondary/>
      </> : <View testID="quiz-test-catalog" style={styles.catalog}>
        {productionRecovery&&<Text testID="quiz-production-brand" style={styles.copy}>逗号鱼</Text>}
        <View style={styles.catalogHeader}>
          <Text accessibilityRole="header" style={styles.heading}>测试列表</Text>
          {!noSmsQuizPreview&&!state.signedIn&&<Button label="登录 / 注册" testID="quiz-account-read" action={()=>void requestRead(false,false)} compact secondary disabled={busy||logoutUnconfirmed}/>}
        </View>
        <Text style={styles.copy}>答题不用登录，查看结果免费。</Text>
        <View style={styles.card} testID="quiz-kindness-card">
          <Text accessibilityRole="header" style={styles.question}>你是哪种懂事</Text>
          <Text style={styles.copy}>5 题 · 约 30 秒 · 看看你在人际关系里的第一反应</Text>
          <Button label="开始测试" testID="quiz-kindness-start" action={()=>{setNotice('');setKindness(true);}} disabled={busy}/>
          {publicQuizAccountReal&&<Button label="历史结果" testID="quiz-kindness-history" action={()=>void finishKindness('history')} secondary disabled={busy||logoutUnconfirmed}/>}
        </View>
        <View style={styles.card} testID="quiz-personality-card">
          <Text accessibilityRole="header" style={styles.question}>人格测试｜16 型性格偏好测试</Text>
          <Text style={styles.copy}>{noSmsQuizPreview?'93 道题 · 预览不生成报告':'93 道题 · 免费查看结果'}</Text>
          <Button label="查看测试说明" testID="quiz-account-intro" action={()=>setIntro(true)} disabled={busy||logoutUnconfirmed}/>
          {(publicQuizAccountReal||state.signedIn)&&<Button label="查看最近一次结果" testID="quiz-account-latest" action={()=>void requestRead(false,true,true)} secondary disabled={busy||logoutUnconfirmed}/>}
        </View>
      </View>}
    </> : confirmAbandon ? <View style={styles.card}>
      <Text accessibilityRole="header" style={styles.heading}>要退出这次测试吗？</Text>
      <Text style={styles.copy}>退出后，本次答案不会保留。</Text>
      <Button label="继续答题" testID="quiz-account-keep-answering" action={()=>setConfirmAbandon(false)}/>
      <Button label="退出并清除本次答案" testID="quiz-account-discard" secondary action={()=>{setConfirmAbandon(false);apply({type:'abandon'});}}/>
    </View> : state.view==='answering' ? <>
      <Text accessibilityRole="header" style={styles.heading}>人格测试</Text>
      <Text testID="quiz-account-progress" style={styles.kicker}>{questionIndex+1} / {questions.length}</Text>
      <Text style={styles.question}>{q.prompt}</Text>
      {(['A','B'] as const).map(option=><Button key={option} label={q.options[option]} testID={`quiz-account-answer-${option}`}
        action={()=>apply({type:'answer',id:q.id,option})} secondary selected={state.answers?.[q.id]===option}/>)}
      <Button label={questionIndex===92?'完成测试':'下一题'} testID="quiz-account-next"
        disabled={!state.answers?.[q.id]} action={()=>questionIndex===92?apply({type:'complete'}):setQuestionIndex(questionIndex+1)}/>
      <Button label="上一题" action={()=>setQuestionIndex(Math.max(0,questionIndex-1))} disabled={questionIndex===0} secondary/>
      <Button label="退出答题" testID="quiz-account-exit-answers" action={exitAnswers} secondary/>
    </> : state.view==='completed' ? <>
      <Text accessibilityRole="header" style={styles.heading}>测试已完成</Text>
      <Text style={styles.copy}>{noSmsQuizPreview?'已答完 93 题。此预览不生成或保存报告。':'已答完 93 题。尚未确认保存本次报告。'}</Text>
      {noSmsQuizPreview ? <Button label="返回测试列表" testID="quiz-nosms-complete" action={()=>apply({type:'abandon'})}/> : state.attempt?.stage==='uncertain' ? <Button label="重试本次保存" testID="quiz-account-retry-save" disabled={busy} action={()=>{
        if(busyRef.current)return;
        const effect=apply({type:'retry-save'});if(effect)void performSave(effect);
      }}/> : state.attempt?.stage==='reauth-needed' ? <>
        <Text style={styles.copy}>无法确认本次保存，不能使用其他账号重试。退出后请用原账号回看。</Text>
        <Button label="退出并结束本次重试" action={()=>void logout()} disabled={busy}/>
      </> : <Button label="查看结果" testID="quiz-account-view-result" action={viewResult} disabled={busy||!!state.attempt}/>}
      {!locked&&<><Button label="返回修改答案" testID="quiz-account-edit" secondary action={()=>{
        setQuestionIndex(92);apply({type:'edit'});
      }}/><Button label="退出答题" testID="quiz-account-abandon" secondary action={exitAnswers}/></>}
    </> : <>
      <Text accessibilityRole="header" style={styles.heading}>我的性格偏好报告</Text>
      {report ? <View nativeID="ef-quiz-protected-report" testID="quiz-account-report" style={styles.card}>
        <Text style={styles.question}>{report.type??'本次包含无明显偏好的维度'}</Text>
        <Text style={styles.copy}>试着挑一个维度，想想最近哪件事让你用到了这种方式。</Text>
        {report.sides.map(side=>{
          const dimension=presentQuizDimension(side);
          if(!dimension)return null;
          return <View key={side.dimension} style={styles.dimension} testID={`quiz-account-dimension-${side.dimension}`}>
            <Text accessibilityRole="header" style={styles.dimensionHeading}>{dimension.title}</Text>
            <Text style={styles.copy} testID={`quiz-account-score-${side.dimension}`}>{dimension.score}</Text>
            <Text style={styles.copy} testID={`quiz-account-interpretation-${side.dimension}`}>{dimension.interpretation}</Text>
          </View>;
        })}
        <Text style={styles.copy}>已保存 · 仅供自我探索，不构成诊断。</Text>
      </View> : <Button label="重新确认登录并回看" action={()=>void requestRead()} disabled={busy} testID="quiz-account-report-refresh"/>}
      <Button label="返回测试列表" action={()=>{if(!busyRef.current){setNotice('');setModel({...stateRef.current,view:'list'});}}} secondary disabled={busy} testID="quiz-account-return-list"/>
      <Button label="重新测试" action={start} secondary disabled={busy||!report} testID="quiz-account-retake"/>
    </>}
    {!!displayNotice&&<Text accessibilityRole="alert" style={styles.notice}>{displayNotice}</Text>}
    {!viewingLogin&&(state.signedIn||logoutUnconfirmed)&&<Button label={logoutUnconfirmed?'重试退出':'退出登录'} testID="quiz-account-logout"
      action={()=>void logout()} secondary disabled={busy}/>}
  </View></Screen>;
}

const styles=StyleSheet.create({
  page:{width:'100%',maxWidth:540,alignSelf:'center',padding:24,gap:12},
  kicker:{fontSize:14,color:'#51664c',fontWeight:'600'},
  heading:{fontSize:27,color:'#1e3020',fontWeight:'700'},
  copy:{fontSize:16,lineHeight:24,color:'#455342'},
  dimension:{gap:4,paddingVertical:8},
  dimensionHeading:{fontSize:17,fontWeight:'700',color:'#263a29'},
  question:{fontSize:19,lineHeight:28,color:'#263a29',fontWeight:'600'},
  button:{minHeight:48,padding:12,borderRadius:10,backgroundColor:'#315844',justifyContent:'center'},
  buttonText:{color:'#fff',fontSize:16,textAlign:'center',fontWeight:'600'},
  secondary:{backgroundColor:'#fff',borderWidth:1,borderColor:'#b6c6b7'},
  secondaryText:{color:'#244432'},chosen:{backgroundColor:'#e2eddf',borderColor:'#315844'},
  disabled:{opacity:0.46},
  input:{color:'#1f3425',backgroundColor:'#fff',borderColor:'#9eae99',borderWidth:1,borderRadius:10,minHeight:48,padding:12,fontSize:16},
  compact:{minHeight:44,paddingHorizontal:10},
  catalogHeader:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'},
  policyLinks:{flexDirection:'row',flexWrap:'wrap',columnGap:16},
  consentRow:{minHeight:44,flexDirection:'row',alignItems:'center',gap:10},
  consentBox:{height:22,width:22,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:'#51664c',borderRadius:4},
  consentSelected:{backgroundColor:'#315844',borderColor:'#315844'},
  consentMark:{color:'#fff',fontSize:16,fontWeight:'700'},
  consentLabel:{flex:1,color:'#263a29',fontSize:16},
  catalog:{gap:12},
  card:{padding:16,backgroundColor:'#fff',borderRadius:12,gap:8},
  notice:{color:'#85491e',fontSize:15,lineHeight:22},
});
