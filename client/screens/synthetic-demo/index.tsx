import { CognitionPatternPanel } from '@/features/cognition-pattern/CognitionPatternPanel';
import { ProductBrandMark, PRODUCT_BRAND } from '@/features/product-entry/ProductBrandMark';
import { readProductSession, signOutProductSession, type ProductSession } from '@/features/product-entry/productSession';
import { AccountFreeformPanel } from '@/features/account-freeform-candidate/AccountFreeformPanel';
import { type ChatHistorySummary, createBrowserAccountFreeform } from '@/features/account-freeform-candidate/accountFreeformClient';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useRouter } from 'expo-router';
import { createBrowserAccountPathRehearsal, type AccountPathRow, type AccountPendingPathRow } from '@/features/account-path-dev/accountPathRehearsalClient';
import {
  DEMO_NUMBER, STORAGE_KEY, LEGACY_STORAGE_KEY, createDemoRepository, canSavePracticeSuggestionTarget,
  type SyncStorage, type Decision, type DemoRepository, type Pattern, type PatternState, type PathEntry, type RecordPayload, type Snapshot,
} from '@/features/synthetic-demo/repository';
import { PracticeCandidateCard, type PracticeCandidateCardHandle } from '@/features/dev-journey/PracticeCandidateCard';
import type { DevPracticeCandidate } from '@/features/dev-journey/realRequestController';
import { DevConversation, DevVisualFox, DevVisualIcon, type DevPatternExample, type DevUnderstandingDraft } from '@/features/dev-journey/DevConversation';

type Page = 'chat' | 'me' | 'patterns' | 'detail' | 'practice' | 'checkin';
type Scope = { accountId: string; patternId: string };
type CorrectionTarget = { patternId: string; version: number; name: string; understanding: string };
type Draft =
  | { kind: 'candidate'; accountId: string; text: string; input: string; requestId: string; mode: 'new' | 'correct' | null; target: CorrectionTarget | null; choices: Pattern[] | null; readError: string }
  | (Scope & { kind: 'mode'; name: string; understanding: string; decision: Decision; decisionExplicit: boolean; version: number })
  | (Scope & { kind: 'practice'; cue: string; action: string; version: number })
  | (Scope & { kind: 'record'; payload: RecordPayload; version: number; operationId: string; occurredChosen: boolean })
  | (Scope & { kind: 'path'; entry: PathEntry; explanation: string; feeling: string })
  | (Scope & { kind: 'unlink'; entry: PathEntry });
type ProductLatestChat = { status: 'loading' | 'empty' | 'not-available' | 'retry' }
  | { status: 'ready'; thread: ChatHistorySummary };
type Notice = { kind: 'success' | 'error'; text: string } | null;
const CHAT_STORAGE_RESET_NOTICE = '检测到本地演示数据或登录状态变化，当前对话已重置。此 Demo 请只保留一个聊天标签页；需要继续时，请重新输入并明确发送。重置不会自动改写已保存的模式和历史。';
type ReadState<T> = { status: 'idle' | 'loading'; data: null } | { status: 'error'; data: null; error: string } | { status: 'ready'; data: T };
const feelings = [ ['helped', '有帮助'], ['unchanged', '没有变化'], ['worse', '更难受'], ['not_recorded', '暂不记录'] ] as const;
const actions = [ ['agreed', '做了约定动作'], ['other', '做了其他动作'], ['none', '没有行动'] ] as const;
const decisionLabels: Record<Decision, string> = { candidate: '未判断', confirmed: '已确认', uncertain: '暂不确定', rejected: '不符合' };
const decisionChoices = [ ['confirmed', '符合我的体验'], ['rejected', '不符合'], ['uncertain', '还不确定'] ] as const;
const typeLabels = { event: '事件', correction: '理解修正', practice: '练习记录', exception: '例外' };
const clueLabels = { situation: '情境', thought: '想法', feeling: '感受', behavior: '行为', exception: '例外' };
const errorText = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback;

function Button({ title, onPress, secondary = false, green = false, disabled = false, testID }: { testID?: string; title: string; onPress: () => void; secondary?: boolean; green?: boolean; disabled?: boolean }) {
  return <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    className={`rounded-xl px-4 py-3 ${secondary ? 'bg-stone-100' : green ? 'bg-green-800' : 'bg-orange-700'} ${disabled ? 'opacity-40' : ''}`} style={{ minHeight: 44 }}>
    <Text className={`text-center font-medium ${secondary ? 'text-stone-800' : 'text-white'}`}>{title}</Text>
  </Pressable>;
}
function Card({ children, testID }: { children: React.ReactNode; testID?: string }) {
  return <View testID={testID} className="rounded-2xl bg-white p-5 gap-4 border border-stone-200">{children}</View>;
}
function Field({ label, value, onChange, multiline = false, testID, maxLength = 1000 }: { testID?: string; label: string; value: string; onChange: (text: string) => void; multiline?: boolean; maxLength?: number }) {
  return <View className="gap-2"><Text className="text-sm font-medium text-stone-700">{label}</Text>
    <TextInput testID={testID} accessibilityLabel={label} value={value} onChangeText={onChange} multiline={multiline} maxLength={maxLength}
      className="rounded-xl border border-stone-300 bg-white p-3 text-base text-stone-900" style={{ minHeight: multiline ? 88 : 48, textAlignVertical: 'top' }} />
  </View>;
}
function Choices<T extends string>({ label, options, value, onChange, testID }: { testID?: string; label: string; options: readonly (readonly [T, string])[]; value: T | null; onChange: (value: T) => void }) {
  return <View className="gap-2"><Text className="font-medium text-stone-800">{label}</Text><View className="flex-row flex-wrap gap-2">
    {options.map(([key, title]) => <Pressable testID={`${testID}-${key}`} key={key} accessibilityRole="radio" accessibilityLabel={title} accessibilityState={{ checked: value === key }}
      onPress={() => onChange(key)} className={`rounded-xl border px-3 py-3 ${value === key ? 'bg-orange-50 border-orange-700' : 'bg-white border-stone-300'}`}>
      <Text className="text-stone-800">{value === key ? '● ' : '○ '}{title}</Text>
    </Pressable>)}
  </View></View>;
}
function Choice({ testID, title, selected, onPress }: { testID: string; title: string; selected: boolean; onPress: () => void }) {
  return <Pressable testID={testID} accessibilityRole="radio" accessibilityLabel={title} accessibilityState={{ checked: selected }} onPress={onPress}
    className={`rounded-xl border p-3 ${selected ? 'bg-orange-50 border-orange-700' : 'bg-white border-stone-300'}`}>
    <Text className="text-stone-800">{selected ? '● ' : '○ '}{title}</Text>
  </Pressable>;
}

const soft = { backgroundColor: '#faf6f1', borderColor: '#eee5db', color: '#30241d' };
const accent = '#aa4f24';
const visualRecordTitle = (entry: PathEntry) =>
  entry.source === '来自虚构聊天示例' && entry.fact === '说完最后一句，会场很安静。' ? '会后没人接话' : entry.fact;
function DemoTop({ title, back, backLabel, id }: { title: string; back: () => void; backLabel: string; id: string }) {
  return <View className="flex-row items-center justify-between">
    <Pressable testID={id} accessibilityRole="button" accessibilityLabel={backLabel} onPress={back} style={{ width: 44, height: 44, justifyContent: 'center' }}><DevVisualIcon name="chevron-back" color={soft.color} size={22} /></Pressable>
    <Text className="text-2xl font-bold" style={{ color: soft.color }}>{title}</Text><View style={{ width: 44 }} />
  </View>;
}
function DemoTabs({ current, change }: { current: Page; change: (page: Page) => void }) {
  return <View className="flex-row border-t" style={{ backgroundColor: soft.backgroundColor, borderColor: soft.borderColor }}>
    {(['chat', 'me'] as const).map(item => <Pressable key={item} testID={`nav-${item}`} accessibilityRole="button" accessibilityState={{ selected: item === current }} accessibilityLabel={item === 'chat' ? '聊天' : '我的'} onPress={() => change(item)} className="flex-1 items-center gap-1 py-2" style={{ minHeight: 54 }}>
      <DevVisualIcon name={item === 'chat' ? (item === current ? 'chatbubble-ellipses' : 'chatbubble-ellipses-outline') : (item === current ? 'person' : 'person-outline')} size={23} color={item === current ? accent : '#74675d'} />
      <Text style={{ color: item === current ? accent : '#74675d', fontSize: 13 }}>{item === 'chat' ? '聊天' : '我的'}</Text>
    </Pressable>)}
  </View>;
}
/** Explicit page-local storage, never a browser profile or a separate server account. */
function createTemporaryStorage(): SyncStorage {
  const values = new Map<string, string>();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } };
}

export default function SyntheticDemoScreen({ visualOnly = false, productChat = false }: { visualOnly?: boolean; productChat?: boolean } = {}) {
  const [temporary, setTemporary] = useState(false);
  const [temporaryStorage] = useState<SyncStorage>(createTemporaryStorage);
  // This URL selects a preview screen only. It does not authenticate or import data.
  const [visualStorage, setVisualStorage] = useState<SyncStorage | null>(() =>
    visualOnly || (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.search === '?preview=chat')
      ? createTemporaryStorage() : null);
  const [rehearsal] = useState(() => visualOnly && Platform.OS === 'web' && typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('rehearsal') : null);
  // Opt-in build + visual selector only. This does not grant server permission.
  const devFreeformQa = visualOnly && rehearsal === 'freeform-chat'
    && process.env.EXPO_PUBLIC_APP_ENV === 'DEV' && process.env.EXPO_PUBLIC_EF399_FREEFORM_QA === '1';
  const consentRehearsal = rehearsal === 'path-consent';
  const pathRehearsal = rehearsal === 'path' || consentRehearsal;
  const accountPathRehearsal = visualOnly && rehearsal === 'account-path' && process.env.EXPO_PUBLIC_APP_ENV === 'DEV';
  // UI selector only. The server keeps this mode closed unless an operator arms one DEV turn.
  const liveResponseRehearsal = visualOnly && rehearsal === 'live-response'
    && process.env.EXPO_PUBLIC_APP_ENV === 'DEV';
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || window.location?.search !== '?preview=chat') return;
    window.history.replaceState(window.history.state, '', '/demo');
  }, []);
  // Changing the key destroys every old draft, request controller and repository handle.
  return <DemoWorkspace key={visualStorage ? 'visual' : temporary ? 'temporary' : 'browser'} temporary={Boolean(visualStorage) || temporary}
    temporaryStorage={visualStorage ?? temporaryStorage} onChangeSpace={setTemporary} visual={Boolean(visualStorage)} productChat={productChat} devFreeformQa={devFreeformQa} pathRehearsal={pathRehearsal} consentRehearsal={consentRehearsal} liveResponseRehearsal={liveResponseRehearsal} accountPathRehearsal={accountPathRehearsal}
    openVisual={() => setVisualStorage(createTemporaryStorage())} closeVisual={visualOnly ? undefined : () => setVisualStorage(null)} />;
}

// In this explicit QA mode account rows never enter the browser demo repository.
type DisplayAccountPathRow = AccountPathRow | AccountPendingPathRow;
const EmbeddedModeUiPreview = React.lazy(() => import('@/features/mode-ui-preview/ModeUiPreview'));
function isExplicitModeExample(){
  if(typeof window==='undefined'||process.env.EXPO_PUBLIC_APP_ENV!=='DEV'||window.location.pathname!=='/')return false;
  const qa=new URLSearchParams(window.location.search).getAll('qa');return qa.length===1&&qa[0]==='ef404';
}

function AccountPathPanel({back, freeform, backLabel='返回我的', product=false, allowModeExample=false}: {back: () => void; freeform: boolean; backLabel?: string; product?: boolean; allowModeExample?: boolean}) {
  const [showModeExample]=useState(() => {
    return product && allowModeExample && isExplicitModeExample();
  });
  const [rows,setRows]=useState<readonly DisplayAccountPathRow[]>([]);
  const [partial,setPartial]=useState(false);
  const [modeDetail,setModeDetail]=useState<"pattern"|"pending"|null>(null);
  const [selected,setSelected]=useState<DisplayAccountPathRow|null>(null);
  const [status,setStatus]=useState(freeform?'loading':'idle');
  const [draft,setDraft]=useState<string|null>(null);
  const [askUnlink,setAskUnlink]=useState(false);
  const [notice,setNotice]=useState('');
  const [saving,setSaving]=useState(false);
  const active=useRef<AbortController|null>(null);
  const pick=(row:DisplayAccountPathRow|null)=>{setSelected(row);setDraft(null);setAskUnlink(false);setNotice('');};
  useEffect(()=>{
    if (showModeExample || !freeform||typeof window==='undefined'||process.env.EXPO_PUBLIC_APP_ENV!=='DEV') return;
    const request=new AbortController();
    active.current=request;
    const client=createBrowserAccountPathRehearsal({enabled:true,environment:process.env.EXPO_PUBLIC_APP_ENV,browser:window});
    void client.list(request.signal).then(result=>{
      if (request.signal.aborted||active.current!==request) return;
      if(result.status==='signed-in') {
        setRows([...result.records,...(result.pendingRecords??[])]);
        setPartial(result.partial===true||result.pendingPartial===true);
      }
      setStatus(result.status);
    },()=>{
      if (!request.signal.aborted&&active.current===request) setStatus('try-again');
    });
    return () => { request.abort(); };
  },[freeform,showModeExample]);
  useEffect(()=>()=>{active.current?.abort();},[]);
  async function load() {
    if (typeof window==='undefined'||process.env.EXPO_PUBLIC_APP_ENV!=='DEV') return;
    active.current?.abort();
    const request=new AbortController();
    active.current=request;
    pick(null); setModeDetail(null); setRows([]); setPartial(false); setStatus('loading');
    const client=createBrowserAccountPathRehearsal({enabled:true,environment:process.env.EXPO_PUBLIC_APP_ENV,browser:window});
    const result=await client.list(request.signal);
    if (request.signal.aborted||active.current!==request) return;
    if(result.status==='signed-in') { setRows([...result.records,...(result.pendingRecords??[])]); setPartial(result.partial===true||result.pendingPartial===true); }
    setStatus(result.status);
  }
  async function save(which:'note'|'unlink') {
    const row=selected;
    if (saving||!row||typeof window==='undefined'||process.env.EXPO_PUBLIC_APP_ENV!=='DEV'
      ||(which==='note'&&(draft===null||(row.unlinked&&!('createdAt' in row))))||(which==='unlink'&&(row.unlinked||!askUnlink))) return;
    active.current?.abort();
    const request=new AbortController();
    active.current=request;
    setSaving(true); setNotice('');
    const client=createBrowserAccountPathRehearsal({enabled:true,environment:process.env.EXPO_PUBLIC_APP_ENV,browser:window});
    const key={id:row.id,revision:row.revision};
    const result=which==='note'?await client.editNote({...key,note:draft??''},request.signal):await client.unlink(key,request.signal);
    if (request.signal.aborted||active.current!==request) return;
    setSaving(false);
    if(result.status==='updated'||result.status==='unlinked') {
      const revised={...row,revision:result.revision,note:result.status==='updated'?(draft??'').trim():row.note,
        unlinked:row.unlinked||result.status==='unlinked'};
      setRows(current=>current.map(r=>r.id===row.id?revised:r));
      pick(revised);
      setNotice(result.status==='updated'?'已保存你的理解。':'已取消关联，原记录仍保留。');
    } else if(result.status==='login-required'||result.status==='not-available'||result.status==='not-permitted') {
      pick(null);setModeDetail(null);setRows([]);setStatus(result.status);
    } else {
      setNotice(result.status==='not-current'?'记录有更新，未覆盖。请返回路径列表重新读取。':'操作未完成，没有自动重试。');
    }
  }
  if (product && allowModeExample && showModeExample && status!=='login-required') return <React.Suspense fallback={<Text>正在打开模式体验…</Text>}>
    <EmbeddedModeUiPreview onExit={back} />
  </React.Suspense>;
  const isPending=(row:DisplayAccountPathRow):row is AccountPendingPathRow=>'state' in row&&row.state==='pending';
  if(selected) return <>
    <DemoTop id="account-qa-path-back" title="路径记录" backLabel="返回路径列表" back={()=>{if(!saving)pick(null);}} />
    <Card testID={`account-qa-record-${selected.id}`}>
      <Text className="font-semibold text-stone-900">发生了什么</Text><Text>{selected.summary.event}</Text>
      <Text className="font-semibold text-stone-900">我的回应</Text><Text>{selected.summary.response}</Text>
      {selected.summary.followThrough!==null&&<><Text className="font-semibold text-stone-900">后来我试了什么</Text><Text>{selected.summary.followThrough}</Text></>}
      {!!selected.note&&<><Text className="font-semibold text-stone-900">我的理解</Text><Text>{selected.note}</Text></>}
      {selected.unlinked&&<Text>已取消关联，记录仍保留。</Text>}
      {isPending(selected)&&selected.unlinked?null:draft===null?<Button testID="account-qa-edit" title="编辑我的理解" secondary disabled={saving||askUnlink} onPress={()=>setDraft(selected.note)} />:<>
        <Field testID="account-qa-note" label="我的理解" value={draft} onChange={value=>{if(!saving)setDraft(value);}} multiline maxLength={500} />
        <Button testID="account-qa-note-save" title="保存" disabled={saving} onPress={()=>void save('note')} />
        <Button title="取消编辑" secondary disabled={saving} onPress={()=>setDraft(null)} />
      </>}
      {!selected.unlinked&&draft===null&&!askUnlink&&<Button testID="account-qa-unlink" title="取消关联" secondary disabled={saving} onPress={()=>setAskUnlink(true)} />}
      {askUnlink&&<><Text>{isPending(selected)?'只把这条经历从待观察移开，不删除记录。':'只取消这条记录与模式的关联，不删除记录。'}</Text>
        <Button testID="account-qa-unlink-confirm" title="确认取消关联" disabled={saving} onPress={()=>void save('unlink')} />
        <Button title="返回" secondary disabled={saving} onPress={()=>setAskUnlink(false)} />
      </>}
      {notice!==''&&<Text accessibilityLiveRegion="polite">{notice}</Text>}
    </Card>
  </>;
  const linkedRows=rows.filter(row=>!row.unlinked&&!isPending(row));
  const pendingRows=rows.filter(row=>!row.unlinked&&isPending(row));
  const displayed=modeDetail==='pending'?pendingRows:linkedRows;
  const linkedTitle=freeform?'已关联的路径':'回应没有到来时，先怀疑自己的表达';
  const detailTitle=modeDetail==='pending'?'待观察':linkedTitle;
  if(modeDetail&&status==='signed-in') return <View testID="account-qa-mode-detail" className="gap-4">
    <DemoTop id="account-qa-mode-back" title={freeform&&modeDetail==='pattern'?'路径记录':'模式详情'} backLabel="返回模式列表" back={()=>setModeDetail(null)} />
    <Card><Text className="font-semibold text-stone-900">{detailTitle}</Text><Text>{modeDetail==='pending'?'还没有归入模式':freeform?'暂未提供对应的模式名称':'待观察 · 不是诊断'}</Text></Card>
    <Card><Text className="font-semibold text-stone-900">路径记录</Text>
      {displayed.length===0&&<Text>这里还没有路径记录。</Text>}
      {partial&&<Text className="text-sm text-stone-600">这里先显示最近的记录，其他记录仍保留。</Text>}
      {displayed.map(row=><Button key={row.id} testID="account-qa-path-entry" title={row.summary.event} secondary onPress={()=>pick(row)} />)}
    </Card>
  </View>;
  return <>
    <DemoTop id="account-qa-patterns-back" title="我的模式" backLabel={backLabel} back={back} />
    {!product && <Text className="text-sm text-stone-600">仅显示已授权 DEV 测试账号的记录，不会混入本地演示。</Text>}
    <Button testID="account-qa-load" title={product?'重新读取模式':freeform?'重新读取路径':'读取测试账号路径'} secondary disabled={status==='loading'} onPress={()=>void load()} />
    {status==='loading'&&<Text>正在读取…</Text>}
    {status==='login-required'&&<Text>请先用现有的手机号登录入口登录 DEV 测试账号，再回来读取。</Text>}
    {(status==='not-available'||status==='not-permitted')&&<Text>{product?'暂时无法读取模式。':'当前未开启账号路径演练，或此账号不在测试范围内。'}</Text>}
    {status==='try-again'&&<Text>暂时无法读取。没有用演示数据替代，你可以重试。</Text>}
    {status==='signed-in'&&<Card>
      {linkedRows.length===0&&pendingRows.length===0&&<Text testID="account-qa-empty">{product?'暂时还没有可显示的模式。':'还没有路径记录。'}</Text>}
      {linkedRows.length>0&&<Button testID="account-qa-mode-open" title={linkedTitle} secondary onPress={()=>setModeDetail("pattern")} />}
      {pendingRows.length>0&&<Button testID="account-qa-pending-open" title={freeform&&!partial?`待观察（${pendingRows.length} 条）`:'待观察'} secondary onPress={()=>setModeDetail("pending")} />}
      {partial&&<Text className="text-sm text-stone-600">这里先显示最近的记录，其他记录仍保留。</Text>}
      {rows.some(row=>row.unlinked)&&<><Text>已取消关联的记录</Text>{rows.filter(row=>row.unlinked).map(row=><Button key={row.id} testID="account-qa-unlinked-entry" title={row.summary.event} secondary onPress={()=>pick(row)} />)}</>}
    </Card>}
  </>;
}

/** DEV only. Local journey state stays separate from explicit real chat transport. */
function DemoWorkspace({ temporary, temporaryStorage, onChangeSpace, visual, productChat, openVisual, closeVisual, pathRehearsal, consentRehearsal, liveResponseRehearsal, accountPathRehearsal, devFreeformQa }: {
  temporary: boolean; temporaryStorage: SyncStorage; onChangeSpace: (temporary: boolean) => void; visual: boolean; productChat: boolean; openVisual: () => void; closeVisual?: () => void; pathRehearsal: boolean; consentRehearsal: boolean; liveResponseRehearsal: boolean; accountPathRehearsal: boolean; devFreeformQa: boolean;
}) {
  const router = useRouter();
  const repository = useRef<DemoRepository | null>(null);
  const mounted = useRef(false);
  const navigation = useRef(0);
  const [viewToken, setViewToken] = useState(0);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [initialError, setInitialError] = useState('');
  const [page, setPage] = useState<Page>(() => productChat && typeof window !== 'undefined' &&
    window.location.pathname === '/' && window.location.search === '?view=me' ? 'me' : 'chat');
  useEffect(() => {
    if (productChat && typeof window !== 'undefined' && window.location.pathname === '/' &&
        window.location.search === '?view=me') {
      // One-shot presentation marker; never used for auth or private data.
      window.history?.replaceState(window.history.state, '', '/');
    }
  }, [productChat]);
  const [productAccount, setProductAccount] = useState<ProductSession>({ status: 'checking' });
  const productSession = productAccount.status;
  const [productStarted, setProductStarted] = useState(false);
  const [productLatest, setProductLatest] = useState<ProductLatestChat>({ status: 'loading' });
  const [latestAttempt, setLatestAttempt] = useState(0);
  const latestRequest = useRef<AbortController | null>(null);
  const clearProductLatest = useCallback(() => {
    latestRequest.current?.abort();
    setProductStarted(false);
    setProductLatest({ status: 'loading' });
  }, []);
  const retryProductLatest = useCallback(() => {
    clearProductLatest();
    setLatestAttempt(value => value + 1);
  }, [clearProductLatest]);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [logoutError, setLogoutError] = useState(false);
  const logoutRequest = useRef<AbortController | null>(null);
  const sessionRequest = useRef<AbortController | null>(null);
  const refreshProductSession = useCallback(() => {
    clearProductLatest();
    setProductAccount({ status: 'checking' });
    setSessionAttempt(value => value + 1);
  }, [clearProductLatest]);
  const onProductSessionExpired = useCallback(() => {
    sessionRequest.current?.abort();
    clearProductLatest();
    setProductAccount({ status: 'signed-out' });
  }, [clearProductLatest]);
  const openProductLogin = useCallback((entry: 'chat' | 'me') => {
    if (typeof window !== 'undefined') window.location.assign(entry === 'me' ? '/ceshi/login/?entry=me' : '/ceshi/login/?entry=chat');
  }, []);
  useEffect(() => {
    if (!productChat || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const conceal = () => {
      sessionRequest.current?.abort();
      clearProductLatest();
      setProductAccount({ status: 'checking' });
    };
    const check = () => {
      if (logoutRequest.current) return;
      conceal();
      const controller = new AbortController();
      sessionRequest.current = controller;
      const timeout = setTimeout(() => {
        controller.abort();
        setProductAccount({ status: 'unavailable' });
      }, 8000);
      controller.signal.addEventListener('abort', () => clearTimeout(timeout), { once: true });
      void readProductSession(window, controller.signal).then(account => {
        clearTimeout(timeout);
        if (controller.signal.aborted) return;
        if (account.status !== 'signed-in') setProductStarted(false);
        setProductAccount(account);
      });
    };
    const visibility = () => document.hidden ? conceal() : check();
    const restored = (event: PageTransitionEvent) => { if (event.persisted) check(); };
    check();
    window.addEventListener('pagehide', conceal);
    window.addEventListener('pageshow', restored);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      sessionRequest.current?.abort();
      window.removeEventListener('pagehide', conceal);
      window.removeEventListener('pageshow', restored);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [productChat, sessionAttempt, clearProductLatest]);
  useEffect(() => () => logoutRequest.current?.abort(), []);
  async function logoutProduct() {
    if (logoutRequest.current || typeof window === 'undefined') return;
    sessionRequest.current?.abort();
    const controller = new AbortController();
    logoutRequest.current = controller;
    setShowVisualAccount(false);
    setLogoutError(false);
    clearProductLatest();
    setProductAccount({ status: 'checking' });
    const timeout = setTimeout(() => controller.abort(), 8000);
    const ok = await signOutProductSession(window, controller.signal);
    clearTimeout(timeout);
    // Do not present a successful logout until verified by the server.
    if (logoutRequest.current !== controller) return;
    logoutRequest.current = null;
    if (ok) {
      setPage('chat');
      setProductAccount({ status: 'signed-out' });
    } else {
      setLogoutError(true);
      refreshProductSession();
    }
  }

  const [selectedPatternId, setSelectedPatternId] = useState<string | null>(null);
  const [pathEntryId, setPathEntryId] = useState<string | null>(null);
  const [list, setList] = useState<ReadState<PatternState[]>>({ status: 'idle', data: null });
  const [detail, setDetail] = useState<ReadState<PatternState>>({ status: 'idle', data: null });
  const [captureExamples, setCaptureExamples] = useState(false);
  const [showVisualAccount, setShowVisualAccount] = useState(false);
  const [cluesExpanded, setCluesExpanded] = useState(false);
  const [understandingExpanded, setUnderstandingExpanded] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [code, setCode] = useState('');
  const [enteredCode, setEnteredCode] = useState('');
  const [chatGeneration, setChatGeneration] = useState(0);
  // The temporary fixture survives only navigation within this mounted workspace.
  const [chatExample, setChatExample] = useState<DevPatternExample | null>(null);
  const previewNextId = useRef(2);
  const [preview, setPreview] = useState<{ activeId: number; rows: { id: number; example: DevPatternExample }[] }>({
    activeId: 1, rows: pathRehearsal ? [{ id: 1, example: { kind: 'empty', followups: [] } }] : [{ id: 1, example: { kind: 'similar', followups: [] } },
      { id: 0, example: { kind: 'different', followups: [] } }],
  });
  const previewExample = preview.rows.find(row => row.id === preview.activeId)?.example ?? null;
  const updatePreviewExample: React.Dispatch<React.SetStateAction<DevPatternExample | null>> = change => setPreview(current => ({
    ...current,
    rows: current.rows.map(row => {
      if (row.id !== current.activeId) return row;
      const next = typeof change === 'function' ? change(row.example) : change;
      return next ? { ...row, example: next } : row;
    }),
  }));
  function addPreviewConversation(kind: DevPatternExample['kind']) {
    const id = previewNextId.current++;
    setPreview(current => ({ activeId: id, rows: [{ id, example: { kind, followups: [] } }, ...current.rows] }));
  }
  // The server still enforces a real account session, test window and budget.
  const accountFreeformEnabled = Platform.OS === 'web' && process.env.EXPO_PUBLIC_APP_ENV === 'DEV'
    && (productChat || (accountPathRehearsal && process.env.EXPO_PUBLIC_EF399_FREEFORM_QA === '1'));
  const accountFreeformClient = useMemo(() => createBrowserAccountFreeform({
    enabled: accountFreeformEnabled, environment: process.env.EXPO_PUBLIC_APP_ENV, threadAware:true,
    previewsEnabled: accountFreeformEnabled,
    cognitionRetryEnabled: accountFreeformEnabled && process.env.EXPO_PUBLIC_EF421_COGNITION === '1',
    browser: typeof window === 'undefined' ? undefined : window,
  }), [accountFreeformEnabled]);
  useEffect(() => {
    if (!productChat || productSession !== 'signed-in') return;
    const history = accountFreeformClient.history;
    if (!history) {
      setProductLatest({ status: 'not-available' });
      return;
    }
    const controller = new AbortController();
    latestRequest.current = controller;
    const timeout = setTimeout(() => {
      controller.abort();
      setProductLatest({ status: 'retry' });
    }, 8000);
    const finish = (value: ProductLatestChat) => {
      clearTimeout(timeout);
      if (!controller.signal.aborted && latestRequest.current === controller) setProductLatest(value);
    };
    void history.latest(controller.signal).then(result => {
      if (controller.signal.aborted || latestRequest.current !== controller) return;
      if (result.status === 'login-required') {
        onProductSessionExpired();
      } else if (result.status === 'latest') {
        finish(result.thread ? { status: 'ready', thread: result.thread } : { status: 'empty' });
      } else {
        finish({ status: result.status === 'not-available' ? 'not-available' : 'retry' });
      }
    }, () => finish({ status: 'retry' }));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [productChat, productSession, latestAttempt, accountFreeformClient, onProductSessionExpired]);

  const newAccountTurnId = useCallback(() => window.crypto.randomUUID(), []);
  const [draft, setDraft] = useState<Draft | null>(null);
  const accountSession = useRef<object>({});
  const practiceCard = useRef<PracticeCandidateCardHandle | null>(null);
  const practiceCandidateRef = useRef<DevPracticeCandidate | null>(null);
  const lastPracticeReceipt = useRef<string | null>(null);
  const [practiceCandidate, setPracticeCandidate] = useState<DevPracticeCandidate | null>(null);
  const invalidatePractice = useCallback(() => {
    practiceCard.current?.invalidate();
    practiceCandidateRef.current = null;
    setPracticeCandidate(null);
  }, []);
  // Only the current successful check-in can show the worse follow-up.
  const [savedWorseRecord, setSavedWorseRecord] = useState<Scope | null>(null);
  // Both scope and exact draft identity are checked synchronously. A queued
  // callback cannot revive a dismissed draft, target a newer one, or cross pages.
  const draftRef = useRef<Draft | null>(null);
  const writing = useRef(false);
  const recordSequence = useRef(0);

  const initialize = useCallback(() => {
    if (!mounted.current) return;
    setInitialError('');
    invalidatePractice(); accountSession.current = {};
    try {
      if (Platform.OS !== 'web' || typeof window === 'undefined') {
        throw new Error('此 DEV 演示仅支持网页浏览器的本地存储。当前环境不可用，不会连接真实聊天。');
      }
      const repo = temporary ? createDemoRepository(temporaryStorage, { allowPathExamples: true, allowPathRehearsal: pathRehearsal }) : createDemoRepository(window.localStorage);
      let next = repo.snapshot();
      if (visual && !productChat && !next.session) {
        repo.login(repo.requestCode(DEMO_NUMBER));
        next = repo.snapshot();
        if (next.session && !pathRehearsal) repo.loadPathExamples(next.session, 'visual');
        next = repo.snapshot();
      }
      repository.current = repo;
      setSnapshot(next);
    } catch (error) {
      repository.current = null;
      setSnapshot(null);
      setInitialError(errorText(error, '本地演示无法初始化。'));
    }
  }, [invalidatePractice, temporary, temporaryStorage, visual, productChat, pathRehearsal]);
  useEffect(() => {
    let active = true;
    mounted.current = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      // StrictMode replays setup after cleanup has invalidated old handlers.
      // Only this setup's microtask may initialize and publish its current epoch.
      setViewToken(navigation.current);
      initialize();
    });
    return () => {
      active = false;
      mounted.current = false;
      practiceCard.current?.invalidate(); practiceCandidateRef.current = null; accountSession.current = {};
      navigation.current += 1;
      repository.current?.cancelCode();
      repository.current = null;
      draftRef.current = null;
    };
  }, [initialize]);

  useEffect(() => {
    if (temporary || typeof window === 'undefined' || typeof window.addEventListener !== 'function' || typeof window.removeEventListener !== 'function') return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== STORAGE_KEY && event.key !== LEGACY_STORAGE_KEY) return;
      const identity = (raw: string | null) => {
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { accountId?: unknown; session?: unknown };
        return JSON.stringify([parsed.accountId, parsed.session]);
      };
      try {
        if (event.key !== null && identity(event.oldValue) === identity(event.newValue)) return;
      } catch { /* Corrupt/replaced account data fails closed. */ }
      if (!mounted.current) return;
      repository.current?.cancelCode();
      invalidatePractice(); accountSession.current = {};
      draftRef.current = null; setDraft(null); setNotice(null); setSavedWorseRecord(null);
      navigation.current += 1; setViewToken(navigation.current); setChatGeneration(value => value + 1);
      setCode(''); setEnteredCode(''); setPage('chat');
      setSelectedPatternId(null); setList({ status: 'idle', data: null }); setDetail({ status: 'idle', data: null });
      initialize();
      setNotice({ kind: 'error', text: CHAT_STORAGE_RESET_NOTICE });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [initialize, invalidatePractice, temporary]);

  function currentView() { return mounted.current && navigation.current === viewToken; }
  function beforeChatSend() {
    if (!currentView() || !repository.current || !snapshot?.session) return false;
    try {
      const current = repository.current.snapshot();
      if (current.session === snapshot.session && current.revision === snapshot.revision) return true;
    } catch { /* Do not send under an unreadable/stale account. */ }
    changeDraft(null); invalidateView(); setChatExample(null); setChatGeneration(value => value + 1); initialize();
    setNotice({ kind: 'error', text: CHAT_STORAGE_RESET_NOTICE });
    return false;
  }
  function invalidateView(practiceTargets?: Snapshot) {
    if (practiceTargets) practiceCard.current?.refreshTargets(practiceTargets); else invalidatePractice();
    navigation.current += 1; setViewToken(navigation.current);
  }
  function changeDraft(next: Draft | null) {
    setNotice(null);
    draftRef.current = next;
    setDraft(next);
  }
  function editDraft(previous: Draft, next: Draft | null) {
    if (currentView() && draftRef.current === previous) changeDraft(next);
  }
  function loadList() {
    setList({ status: 'loading', data: null });
    try {
      if (!repository.current) throw new Error('本地演示尚未就绪，请重试。');
      const next = repository.current.snapshot();
      if (!next.session || next.session !== snapshot?.session) throw new Error('账户已变化，请退出后重新登录。');
      setSnapshot(next);
      setList({ status: 'ready', data: next.patterns });
    } catch (error) { setList({ status: 'error', data: null, error: errorText(error, '模式列表未能加载。') }); }
  }
  function loadDetail(patternId: string) {
    // Always remove the previous detail before reading the next ID.
    setDetail({ status: 'loading', data: null });
    try {
      if (!repository.current || !snapshot?.session) throw new Error('请先登录演示账号。');
      const next = repository.current.snapshot();
      if (next.session !== snapshot.session) throw new Error('账户已变化，请退出后重新登录。');
      const selected = repository.current.getPattern(next.session, patternId);
      if (selected.pattern.accountId !== next.session || selected.pattern.patternId !== patternId) throw new Error('找不到这条模式，或它不属于当前账户。');
      setSnapshot(next);
      setDetail({ status: 'ready', data: selected });
    } catch (error) { setDetail({ status: 'error', data: null, error: errorText(error, '模式详情未能加载。') }); }
  }
  function navigate(next: Page, patternId: string | null = null) {
    if (!currentView()) return;
    repository.current?.cancelCode();
    changeDraft(null);
    invalidateView();
    setPage(next);
    setPathEntryId(null);
    setSavedWorseRecord(null);
    setSelectedPatternId(patternId);
    setDetail({ status: 'idle', data: null });
    setList({ status: 'idle', data: null });
    setCluesExpanded(false);
    setUnderstandingExpanded(false);
    setChatGeneration(value => value + 1);
    setCode('');
    setEnteredCode('');
    if (next === 'patterns' && snapshot?.session) loadList();
    if (patternId && snapshot?.session) loadDetail(patternId);
  }
  function retryList() { if (currentView()) { changeDraft(null); invalidateView(); loadList(); } }
  function retryDetail() { if (currentView() && selectedPatternId) { changeDraft(null); invalidateView(); loadDetail(selectedPatternId); } }
  function write(operation: (repo: DemoRepository) => Snapshot, message: string, onSuccess?: () => void, newPatternRequestId?: string) {
    if (!currentView() || writing.current || !repository.current) return;
    setNotice(null);
    writing.current = true;
    try {
      const next = operation(repository.current);
      setSnapshot(next);
      changeDraft(null);
      // Creating a pattern does not consume its same-turn practice suggestion.
      // Keep edited content only; all target handles and confirmations are renewed.
      invalidateView(newPatternRequestId && practiceCard.current
        && practiceCandidateRef.current?.source.requestId === newPatternRequestId && next.session === snapshot?.session ? next : undefined);
      if (selectedPatternId) {
        const selected = next.patterns.find(item => item.pattern.patternId === selectedPatternId && item.pattern.accountId === next.session);
        setDetail(selected ? { status: 'ready', data: selected } : { status: 'error', data: null, error: '找不到这条模式，或它不属于当前账户。' });
      }
      if (page === 'patterns') setList({ status: 'ready', data: next.patterns });
      if (next.session !== snapshot?.session) {
        accountSession.current = {}; lastPracticeReceipt.current = null;
        setPage('chat');
        setSelectedPatternId(null);
        setList({ status: 'idle', data: null });
        setDetail({ status: 'idle', data: null });
        setChatGeneration(value => value + 1);
        setCode(''); setEnteredCode('');
      }
      setNotice({ kind: 'success', text: message });
      onSuccess?.();
    } catch (error) {
      // Keep exact scope, versions and operationId for a safe retry, not old success.
      setNotice({ kind: 'error', text: errorText(error, '保存失败，草稿已保留。') });
    } finally { writing.current = false; }
  }
  function saveDraft(expected: Draft) {
    if (!currentView() || draftRef.current !== expected || expected.kind === 'unlink') return;
    const current = expected;
    write(repo => {
      if (current.kind === 'candidate') {
        if (!current.mode || current.choices === null || (current.mode === 'correct' && !current.target)) throw new Error('请明确选择保存为新模式，或选择要修正的模式；不会自动关联。');
        return repo.saveDevDiscovery(current.accountId, {
          text: current.text, input: current.input, requestId: current.requestId,
          relation: current.mode === 'new' ? 'create-new' : 'correct-current',
        }, current.mode === 'new' ? 0 : current.target!.version, current.mode === 'new' ? undefined : current.target!.patternId);
      }
      if (current.patternId !== selectedPatternId || current.accountId !== snapshot?.session) throw new Error('模式选择已变化，请重新打开后再编辑。');
      if (current.kind === 'mode') return repo.updatePattern(current.accountId, current.patternId, { name: current.name, currentUnderstanding: current.understanding, ...(current.decisionExplicit ? { decision: current.decision } : {}) }, current.version);
      if (current.kind === 'practice') return repo.savePractice(current.accountId, current.patternId, { ifCue: current.cue, thenAction: current.action }, current.version);
      if (current.kind === 'record') {
        if (!current.occurredChosen) throw new Error('请先选择触发情境是否发生，草稿尚未保存。');
        return repo.saveRecord(current.accountId, current.patternId, current.payload, current.version, current.operationId);
      }
      return repo.updatePath(current.accountId, current.patternId, current.entry.entryId, { explanation: current.explanation, feeling: current.feeling }, current.entry.version);
    }, temporary ? '已保存到本页临时测试空间，刷新后不保留。' : '已保存到此浏览器的演示空间。', () => {
      if (current.kind === 'record') setSavedWorseRecord(current.payload.feeling === 'worse'
        ? { accountId: current.accountId, patternId: current.patternId } : null);
    }, current.kind === 'candidate' && current.mode === 'new' ? current.requestId : undefined);
  }
  function startRecord() {
    if (!currentView() || detail.status !== 'ready' || !snapshot?.session || !selectedPatternId) return;
    const practice = detail.data.practice;
    if (!canSavePracticeSuggestionTarget(detail.data.pattern) || !practice || practice.paused || snapshot.activePracticePatternId !== selectedPatternId) return;
    navigate('checkin', selectedPatternId);
    recordSequence.current += 1;
    changeDraft({ kind: 'record', accountId: snapshot.session, patternId: selectedPatternId, occurredChosen: false, version: practice.version,
      operationId: `record-${Date.now()}-${recordSequence.current}-${Math.random().toString(36).slice(2)}`,
      payload: { occurred: false, action: null, feeling: null, note: '' } });
  }
  function candidate(result: DevUnderstandingDraft) {
    if (!currentView() || page !== 'chat' || !snapshot?.session) return;
    const next: Draft = { kind: 'candidate', ...result, accountId: snapshot.session, mode: null, target: null, choices: null, readError: '' };
    try {
      if (!repository.current) throw new Error('本地演示尚未就绪。');
      const fresh = repository.current.snapshot();
      if (fresh.session !== next.accountId) throw new Error('账户已变化，请退出后重新登录。');
      next.choices = fresh.patterns.map(item => item.pattern);
      setSnapshot(fresh);
    } catch (error) { next.readError = errorText(error, '未能读取模式，请重试。'); }
    changeDraft(next);
  }
  function retryCandidate(previous: Extract<Draft, { kind: 'candidate' }>) {
    if (!currentView() || draftRef.current !== previous) return;
    candidate({ text: previous.text, input: previous.input, requestId: previous.requestId });
  }
  function receivePracticeCandidate(result: DevPracticeCandidate) {
    if (!currentView() || page !== 'chat' || !snapshot?.session || !repository.current || practiceCandidateRef.current) return false;
    const identity = JSON.stringify(result.source);
    if (lastPracticeReceipt.current === identity) return false;
    try {
      const fresh = repository.current.snapshot();
      if (fresh.session !== snapshot.session) return false;
      if (fresh.revision !== snapshot.revision) {
        setNotice({ kind: 'error', text: '本地数据已变化，本轮 AI 练习建议未显示，也未保存。请核对本地模式后再继续。' });
        return;
      }
      lastPracticeReceipt.current = identity;
      practiceCandidateRef.current = result; setPracticeCandidate(result);
      return true;
    } catch {
      invalidatePractice();
      setNotice({ kind: 'error', text: '未能核验本地模式，本轮 AI 练习建议未显示，也未保存。请检查本地存储后再继续。' });
    }
  }
  function renderPracticeCandidate() {
    if (!practiceCandidate || !repository.current || !snapshot?.session) return null;
    const expected = practiceCandidate;
    return <PracticeCandidateCard key={JSON.stringify(expected.source)} ref={practiceCard} candidate={expected}
      repository={repository.current} accountId={snapshot.session} accountSession={accountSession.current}
      onDismiss={() => { if (practiceCandidateRef.current === expected) invalidatePractice(); }}
      onSaved={next => {
        if (!currentView() || practiceCandidateRef.current !== expected) return;
        invalidatePractice(); setSnapshot(next);
        setNotice({ kind: 'success', text: temporary ? '已保存到本页临时测试空间中你选择的模式。刷新后不保留；保存不会开启或暂停练习。' : '已保存到此浏览器中你选择的模式。保存不会开启或暂停练习。' });
      }} />;
  }
  function discardChatDraft() {
    if (!currentView()) return;
    changeDraft(null);
    invalidateView();
  }
  function saveButtons(current: Exclude<Draft, { kind: 'unlink' }>, label = '保存') {
    const prefix = current.kind === 'mode' ? 'pattern' : current.kind;
    const incomplete = (current.kind === 'candidate' && (!current.mode || current.choices === null || (current.mode === 'correct' && !current.target)))
      || (current.kind === 'record' && (!current.occurredChosen || (current.payload.occurred && (!current.payload.action || (current.payload.action !== 'none' && !current.payload.feeling)))));
    return <View className="gap-2"><Button testID={`${prefix}-save`} disabled={incomplete} title={label} onPress={() => saveDraft(current)} />
      <Button testID={`${prefix}-cancel`} title="取消 · 丢弃草稿" secondary onPress={() => editDraft(current, null)} /></View>;
  }
  const selected = detail.status === 'ready' && detail.data.pattern.patternId === selectedPatternId && detail.data.pattern.accountId === snapshot?.session ? detail.data : null;
  const pattern = selected?.pattern;
  const practice = selected?.practice;
  const signedIn = Boolean(snapshot?.session);
  const sampleRows = temporary && Boolean(snapshot?.patterns.some(item => item.path.some(entry => entry.source === '来自虚构聊天示例')));
  const compactJourney = signedIn && temporary && (Boolean(visual ? previewExample : chatExample) || sampleRows) && (page !== 'chat' || Boolean(visual ? previewExample : chatExample));

  function renderDraft() {
    if (!draft || draft.kind === 'unlink') return null;
    const current = draft;
    return <Card testID="draft-editor"><Text className="text-lg font-semibold text-stone-900">{current.kind === 'record' ? '记录这一次' : current.kind === 'candidate' ? '预览要保存的发现' : '编辑草稿'}</Text>
      <Text className="text-sm text-stone-600">只有点击保存才会写入；取消、切换页面或退出会丢弃草稿。</Text>
      {current.kind === 'candidate' && <>
        <Text testID="candidate-input-preview" className="text-sm text-stone-700">随发现保存的本轮输入（来源）：{current.input}</Text>
        <Text className="text-sm text-stone-600">只保存下方文字与这条输入，不保存整段聊天。若不想留下这条输入，可以取消并继续聊天。</Text>
        <Field testID="candidate-text" label="要保存的发现（可修改）" value={current.text} maxLength={2000} multiline onChange={text => editDraft(current, { ...current, text })} />
        <Text className="text-sm text-stone-600">来源：本次 DEV 服务端 Deep 回复。请留下你想保留的文字；保存不表示 AI 推断已被核实，也不是诊断；新发现或修改过的已认可发现会标为“未判断”；已有“不符合”或“还不确定”判断会保留。实际供应商和模型未核验。</Text>
        {current.choices === null ? <><Text className="text-red-800">{current.readError || '未能读取模式。'}</Text><Button testID="candidate-retry" title="重试读取模式" secondary onPress={() => retryCandidate(current)} /></> : <>
          <Text className="font-medium text-stone-800">这次发现要保存在哪里？</Text>
          <Choice testID="candidate-new-choice" title="保存为一个新模式" selected={current.mode === 'new'} onPress={() => editDraft(current, { ...current, mode: current.mode === 'new' ? null : 'new', target: null })} />
          <Text className="text-sm text-stone-600">新模式单独保存，不覆盖已有模式，也不自动开启练习。</Text>
          {current.choices.length > 0 && <>
            <Choice testID="candidate-correction-choice" title="修正一个已有模式，保留它的练习与历史" selected={current.mode === 'correct'} onPress={() => editDraft(current, { ...current, mode: current.mode === 'correct' ? null : 'correct', target: null })} />
            {current.mode === 'correct' && <View className="gap-3"><Text className="text-stone-700">请选择要修正的模式：</Text>
              {current.choices.map(item => <Choice key={item.patternId} testID={`candidate-target-${item.patternId}`} title={`${item.name}：${item.currentUnderstanding}`}
                selected={current.target?.patternId === item.patternId} onPress={() => editDraft(current, { ...current, target: current.target?.patternId === item.patternId ? null : {
                  patternId: item.patternId, version: item.version, name: item.name, understanding: item.currentUnderstanding,
                } })} />)}
              {current.target && <Text testID="candidate-target-summary" className="text-sm text-stone-700">仅修正「{current.target.name}」。原理解：{current.target.understanding}</Text>}
            </View>}
          </>}
        </>}
      </>}
      {current.kind === 'mode' && <>
        <Field testID="pattern-name" label="模式名称" value={current.name} maxLength={80} onChange={name => editDraft(current, { ...current, name })} />
        <Field testID="pattern-understanding" label="当前理解" value={current.understanding} maxLength={2000} multiline onChange={understanding => editDraft(current, understanding.trim() === current.understanding.trim() ? { ...current, understanding } : { ...current, understanding, decisionExplicit: false, decision: pattern?.decision === 'confirmed' && understanding.trim() !== pattern.currentUnderstanding.trim() ? 'candidate' : pattern?.decision ?? 'candidate' })} />
        <Choices<Decision> testID="pattern-decision" label="这条模式符合我的体验吗？" options={decisionChoices} value={current.decision}
          onChange={decision => editDraft(current, { ...current, decision, decisionExplicit: true })} />
        <Text className="text-sm text-stone-600">判断在保存后生效，之后仍可重新判断。修改理解文字后，旧的“符合”不沿用；若要认可新文字，请在修改后重新选择。已有“不符合”或“还不确定”会保留；仅改名字或文字未实质改变不影响原判断。</Text>
      </>}
      {current.kind === 'practice' && <>
        <Field testID="practice-cue" label="如果（触发线索）" value={current.cue} maxLength={200} onChange={cue => editDraft(current, { ...current, cue })} />
        <Field testID="practice-action" label="那么（约定动作）" value={current.action} maxLength={200} multiline onChange={action => editDraft(current, { ...current, action })} />
        <Text className="text-sm text-stone-600">只调整这个模式的练习。新练习保存后需单独开启；不会自动切换正在进行的练习。</Text>
      </>}
      {current.kind === 'record' && <>
        <Choices testID="record-occurred" label="这次触发情境发生了吗？" value={current.occurredChosen ? (current.payload.occurred ? 'yes' : 'no') : null} options={[[ 'yes', '发生了' ], [ 'no', '未发生' ]]}
          onChange={value => editDraft(current, { ...current, occurredChosen: true, payload: { ...current.payload, occurred: value === 'yes', action: null, feeling: null } })} />
        {current.occurredChosen && (current.payload.occurred ? <>
          <Choices testID="record-action" label="行动情况" options={actions} value={current.payload.action} onChange={action => editDraft(current, { ...current, payload: { ...current.payload, action, feeling: null } })} />
          {(current.payload.action === 'agreed' || current.payload.action === 'other') && <Choices testID="record-feeling" label="行动后的感受" options={feelings} value={current.payload.feeling} onChange={feeling => editDraft(current, { ...current, payload: { ...current.payload, feeling } })} />}
        </> : <Text className="text-stone-600">未发生也可以保存，不会被标记为失败或例外。</Text>)}
        {current.payload.feeling === 'worse' && <View testID="record-worse-guidance" className="gap-3 rounded-xl bg-orange-50 p-4">
          <Text className="text-stone-800">如果练习让你更难受，可以先停下来，不必继续重复。保存这次记录后，你可以选择暂停或调整练习；也可以不保存，直接前往练习页。</Text>
          <Button testID="record-worse-leave" title="不保存本次记录，去调整或暂停" secondary onPress={() => { if (draftRef.current === current) navigate('practice', current.patternId); }} />
        </View>}
        <Field testID="record-note" label="补充说明（可选，仅填写虚构内容）" value={current.payload.note ?? ''} maxLength={200} multiline onChange={note => editDraft(current, { ...current, payload: { ...current.payload, note } })} />
      </>}
      {current.kind === 'path' && <>
        <Text className="text-stone-800">不可更改的事实：{current.entry.fact}</Text>
        <Text className="text-sm text-stone-600">来源：{current.entry.source} · 类型：{typeLabels[current.entry.type]}</Text>
        <Field testID="path-explanation" label="我的解释" value={current.explanation} multiline onChange={explanation => editDraft(current, { ...current, explanation })} />
        <Field testID="path-feeling" label="我的感受" value={current.feeling} onChange={feeling => editDraft(current, { ...current, feeling })} />
      </>}
      {saveButtons(current, current.kind === 'record' ? '保存这次记录' : current.kind === 'candidate' ? '确认保存这次发现' : '保存')}
      {current.kind === 'record' && <Button testID="record-skip" title="跳过 · 不保存" secondary onPress={() => { if (draftRef.current === current) navigate('practice', current.patternId); }} />}
    </Card>;
  }

  function renderPath(state: PatternState) {
    const dateOrder = [...state.path].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const usePathList = temporary && (pathRehearsal || state.path.some(entry => entry.source === '来自虚构聊天示例'));
    const focusedEntry = usePathList && pathEntryId ? dateOrder.find(entry => entry.entryId === pathEntryId) : undefined;
    const active = dateOrder.filter(entry => entry.linked);
    if (visual && focusedEntry) {
      const entry = focusedEntry;
      const scope = { accountId: state.pattern.accountId, patternId: state.pattern.patternId };
      return <View testID="path-inline" className="gap-4">
        <DemoTop id="path-entry-back" title="路径记录" backLabel="返回路径列表" back={() => { changeDraft(null); setPathEntryId(null); }} />
        <View className="gap-3 px-1">
          <View className="flex-row items-center gap-2"><DevVisualIcon name="document-text-outline" size={23} color="#796b5e" /><Text className="flex-1 text-2xl font-bold" style={{ color: soft.color }}>{visualRecordTitle(entry)}</Text></View>
          <View className="flex-row items-center gap-2"><DevVisualIcon name="calendar-outline" size={18} color="#796b5e" /><Text className="text-sm text-stone-600">{new Date(entry.createdAt).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric' })} · 来自聊天示例</Text></View>
        </View>
        <View testID={`path-entry-${entry.entryId}`} className="gap-3">
          <View className="gap-2 rounded-2xl border p-4" style={{ borderColor: soft.borderColor }}>
            <View className="flex-row items-center gap-2"><DevVisualIcon name="leaf-outline" size={19} color="#50693e" /><Text className="text-base font-bold" style={{ color: soft.color }}>当时发生了什么</Text></View>
            <Text className="text-base" style={{ color: soft.color }}>{entry.fact}</Text>
          </View>
          {pathRehearsal && entry.type === 'event' && <View testID="path-my-response" className="gap-2 rounded-2xl border p-4" style={{ borderColor: soft.borderColor }}>
            <Text className="text-base font-bold" style={{ color: soft.color }}>我的回应</Text>
            <Text className="text-base" style={{ color: soft.color }}>{entry.explanation || '未补充'}</Text>
            {!!entry.feeling && <Text className="text-sm text-stone-600">我的感受：{entry.feeling}</Text>}
          </View>}
          <View testID={pathRehearsal ? 'path-possible-association' : undefined} className="gap-2 rounded-2xl border p-4" style={{ borderColor: soft.borderColor }}>
            <View className="flex-row items-center gap-2"><DevVisualIcon name="link-outline" size={19} color="#50693e" /><Text className="text-base font-bold" style={{ color: soft.color }}>可能的关联</Text></View>
            <Text className="text-base" style={{ color: soft.color }}>{pathRehearsal && entry.type === 'event'
              ? entry.linked && state.pattern.decision !== 'rejected' && active.filter(item => item.type === 'event').length >= 2
                ? '另一次经历也出现了相似反应，可以先留意。' : '暂不归纳为反复出现的模式。'
              : entry.explanation || '未补充'}</Text>
            {(!pathRehearsal || entry.type !== 'event') && !!entry.feeling && <Text className="text-sm text-stone-600">我的感受：{entry.feeling}</Text>}
            {!entry.linked && <Text className="text-sm text-stone-600">已解除关联 · 原始事实仍保留</Text>}
          </View>
          <View className="flex-row gap-2">
            <Pressable testID="path-edit" accessibilityRole="button" accessibilityLabel="编辑感受与解释" onPress={() => { if (currentView()) changeDraft({ kind: 'path', ...scope, entry, explanation: entry.explanation ?? '', feeling: entry.feeling ?? '' }); }} className="flex-1 flex-row items-center justify-center gap-1 rounded-xl px-2" style={{ minHeight: 44, backgroundColor: accent }}><DevVisualIcon name="create-outline" size={17} color="#fff" /><Text className="font-medium text-white">编辑记录</Text></Pressable>
            {entry.linked && <Pressable testID="path-remove" accessibilityRole="button" accessibilityLabel="解除关联" onPress={() => { if (currentView()) changeDraft({ kind: 'unlink', ...scope, entry }); }} className="flex-1 flex-row items-center justify-center gap-1 rounded-xl border px-2" style={{ minHeight: 44, borderColor: accent }}><DevVisualIcon name="trash-outline" size={17} color={accent} /><Text className="font-medium" style={{ color: accent }}>移除关联</Text></Pressable>}
          </View>
        </View>
      </View>;
    }
    return <View testID="path-inline" className="gap-4">
      {visual ? <View className="flex-row items-center gap-2"><DevVisualIcon name="analytics-outline" size={21} color={soft.color} /><Text className="text-xl font-bold text-stone-900">这条模式的路径</Text></View> : <Text className="text-xl font-semibold text-stone-900">{focusedEntry ? '路径记录' : usePathList ? '这条模式的路径' : '我的路径'}</Text>}
      {focusedEntry && <Button testID="path-entry-back" title="返回路径列表" secondary onPress={() => { changeDraft(null); setPathEntryId(null); }} />}
      {usePathList && !focusedEntry && <>
        {active.length === 0 && <Text className="text-stone-600">还没有关联的路径记录。</Text>}
        {active.map(entry => visual ? <View key={entry.entryId} className="flex-row gap-2">
          <View className="items-center"><View className="mt-2 h-3 w-3 rounded-full" style={{ backgroundColor: '#789260' }} /><View className="w-px flex-1" style={{ backgroundColor: '#e8dccc' }} /></View>
          <View className="flex-1 gap-1"><Text className="font-bold" style={{ color: soft.color }}>{new Date(entry.createdAt).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric' })}</Text>
            <Pressable accessibilityRole="button" testID={`path-open-${entry.entryId}`} onPress={() => { if (currentView()) { changeDraft(null); setPathEntryId(entry.entryId); } }} className="flex-row items-center gap-2 rounded-2xl border p-3" style={{ borderColor: soft.borderColor, minHeight: 56 }}>
              <DevVisualIcon name="document-text-outline" size={19} color="#796b5e" /><View className="flex-1 gap-1"><Text className="font-bold" style={{ color: soft.color }}>{visualRecordTitle(entry)}</Text><View className="flex-row items-center justify-end gap-1"><DevVisualIcon name="chatbubble-ellipses-outline" size={13} color="#796b5e" /><Text className="text-xs text-stone-600">来自聊天</Text></View></View><DevVisualIcon name="chevron-forward" size={18} color="#74675d" />
            </Pressable>
          </View>
        </View> : <Pressable key={entry.entryId} accessibilityRole="button" testID={`path-open-${entry.entryId}`} onPress={() => { if (currentView()) { changeDraft(null); setPathEntryId(entry.entryId); } }} className="gap-2 rounded-xl border border-stone-200 bg-white p-4">
          <Text className="text-sm text-green-800">{new Date(entry.createdAt).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric' })} · {entry.source}</Text>
          <Text className="font-semibold text-stone-900">{entry.fact} ›</Text>
        </Pressable>)}
        {dateOrder.some(entry => !entry.linked) && <Text className="text-sm text-stone-500">已解除关联的记录不再计入此路径；原始记录保留。</Text>}
      </>}
      {!visual && <Text className="text-sm text-stone-600">这里只显示这个模式已保存的事实与来源。解释和感受可以修正；解除关联不会删除原始事实。</Text>}
      {state.path.length === 0 && <Text className="text-stone-600">这个模式还没有保存的路径记录。</Text>}
      {(usePathList ? (focusedEntry ? [focusedEntry] : []) : dateOrder).map(entry => {
        const record = state.records.find(item => item.recordId === entry.recordId);
        const scope = { accountId: state.pattern.accountId, patternId: state.pattern.patternId };
        return <View key={entry.entryId} testID={`path-entry-${entry.entryId}`} className="flex-row gap-3">
          <View className="items-center"><View className="h-3 w-3 rounded-full bg-green-700 mt-1" /><View className="w-px flex-1 bg-green-200 mt-2" /></View>
          <View className="flex-1 gap-3 rounded-xl border border-stone-200 bg-white p-4">
            <Text className="font-semibold text-stone-900">{typeLabels[entry.type]} · {entry.linked ? '已关联' : '已解除关联 · 历史记录'}</Text>
            <Text className="text-xs text-stone-500">保存时间：{new Date(entry.createdAt).toLocaleString('zh-CN')}</Text>
            <Text className="text-stone-800">事实（不可改）：{entry.fact}</Text><Text className="text-sm text-stone-600">来源（不可改）：{entry.source}</Text>
            <Text className="text-sm text-stone-600">{entry.demoSource === 'dev-api-test' ? 'DEV 测试流程' : '历史合成示例'} · 用户明确保存</Text>
            {entry.oldUnderstanding !== undefined && <Text className="text-stone-700">原理解：{entry.oldUnderstanding}</Text>}
            {entry.currentUnderstanding !== undefined && <Text className="text-stone-700">新理解：{entry.currentUnderstanding}</Text>}
            {record && <View className="gap-1">
              {record.practiceSnapshot ? <View testID={`record-practice-${record.recordId}`}>
                <Text className="text-stone-700">当时的练习（版本 {record.practiceVersion}）</Text>
                <Text className="text-stone-700">当时的触发情境：{record.practiceSnapshot.ifCue}</Text>
                <Text className="text-stone-700">当时的约定动作：{record.practiceSnapshot.thenAction}</Text>
              </View> : <Text testID={`record-practice-missing-${record.recordId}`} className="text-stone-600">这条旧记录未保存当时的练习内容，不能从当前练习推断。</Text>}
              <Text className="text-stone-700">情境发生：{record.occurred ? '是' : '否'}</Text>
              <Text className="text-stone-700">原始行动：{actions.find(([key]) => key === record.action)?.[1] ?? '不适用'}</Text>
              <Text className="text-stone-700">原始感受：{feelings.find(([key]) => key === record.feeling)?.[1] ?? '不适用'}</Text>
              {!!record.note && <Text className="text-stone-700">原始补充：{record.note}</Text>}
            </View>}
            <Text className="text-stone-700">我的解释：{entry.explanation || '未补充'}</Text><Text className="text-stone-700">我的感受：{entry.feeling || '未补充'}</Text>
            <Button testID="path-edit" title="编辑感受与解释" secondary onPress={() => { if (currentView()) changeDraft({ kind: 'path', ...scope, entry, explanation: entry.explanation ?? '', feeling: entry.feeling ?? '' }); }} />
            {entry.linked && <Button testID="path-remove" title="解除关联" secondary onPress={() => { if (currentView()) changeDraft({ kind: 'unlink', ...scope, entry }); }} />}
          </View>
        </View>;
      })}
    </View>;
  }

  function renderBody() {
    if (initialError) return <Card><Text className="text-red-800">{initialError}</Text><Text className="text-stone-600">请检查浏览器本地存储后重试。不会覆盖原数据或回退到真实服务。</Text><Button testID="demo-retry" title="重试加载演示" secondary onPress={() => { if (currentView()) initialize(); }} /></Card>;
    if (!snapshot) return <Text className="text-stone-700">正在准备本地演示…</Text>;
    if (!signedIn && !productChat) return <Card>
      <Text className="text-2xl font-semibold text-stone-900">进入虚构演示账号</Text>
      <Text className="text-stone-600">临时测试空间只使用本页内存，不读取或写入原浏览器空间。刷新后临时内容消失；在本页退出或切换空间不会清空临时内容。不是独立账号或浏览器 profile；发送仍调用 DEV 服务，费用与服务端日志规则不变。仅使用虚构内容。</Text>
      <Button testID="switch-space" title={temporary ? '返回原浏览器空间' : '进入本页临时测试空间'} secondary onPress={() => {
        if (!currentView() || !repository.current) return;
        // Re-check the source, not just rendered state, before remounting.
        try {
          if (repository.current.snapshot().session) { initialize(); return; }
          repository.current.cancelCode();
          onChangeSpace(!temporary);
        } catch (error) { setNotice({ kind: 'error', text: errorText(error, '无法确认退出状态，未切换空间。') }); }
      }} />
      <Text className="text-stone-600">不发送短信，不验证真实身份。请勿输入真实手机号或私人内容。</Text>
      <TextInput testID="number" accessibilityLabel="虚构演示号码" editable={false} value={DEMO_NUMBER} className="text-lg text-stone-900" />
      <Button testID="get-code" title={code ? '重新生成演示验证码' : '获取演示验证码'} onPress={() => {
        if (!currentView()) return;
        setNotice(null); setEnteredCode(''); setCode('');
        invalidateView();
        try { setCode(repository.current?.requestCode(DEMO_NUMBER) ?? ''); }
        catch (error) { setNotice({ kind: 'error', text: errorText(error, '生成失败。') }); }
      }} />
      {code !== '' && <><Text testID="displayed-code" selectable className="text-lg font-semibold text-orange-800">本次演示验证码：{code}</Text>
        <Field testID="code" label="输入上方六位演示验证码" value={enteredCode} maxLength={6} onChange={value => { if (currentView()) { setNotice(null); setEnteredCode(value); } }} />
        <Button testID="login" title="登录演示账号" onPress={() => write(repo => repo.login(enteredCode), '已进入虚构演示账号。')} />
      </>}
    </Card>;
    if (page === 'chat' && productChat && (productSession !== 'signed-in' || (!productStarted && productLatest.status !== 'ready'))) {
      const guest = productSession === 'signed-out';
      return <View className="flex-1 px-4" style={{ backgroundColor: soft.backgroundColor }}>
        <View className="flex-row items-center justify-between py-3">
          <Text accessibilityRole="header" className="font-bold" style={{ color: soft.color, fontSize: 22, fontFamily: 'Georgia' }}>{PRODUCT_BRAND}</Text>
          <ProductBrandMark />
        </View>
        <View className="flex-1 items-center justify-center gap-5 px-2">
          {productSession === 'checking' ? <Text accessibilityLiveRegion="polite">正在确认登录状态…</Text>
            : productSession === 'unavailable' ? <>
                <Text accessibilityLiveRegion="polite">暂时无法确认登录状态。</Text>
                <Button title="重试" secondary onPress={refreshProductSession} />
              </> : !guest && productLatest.status === 'loading' ? <Text accessibilityLiveRegion="polite">正在查找最近的聊天…</Text>
              : !guest && (productLatest.status === 'retry' || productLatest.status === 'not-available') ? <>
                <Text accessibilityLiveRegion="polite">暂时无法读取最近的聊天。</Text>
                <Button testID="product-retry-history" title="重试读取聊天记录" secondary onPress={retryProductLatest} />
                {productLatest.status === 'not-available' && <Button testID="product-continue-without-history" title="开始新对话"
                  onPress={() => setProductStarted(true)} />}
              </> : <>
                <ProductBrandMark size={68} />
                <Text className="text-center text-lg font-semibold" style={{ color: soft.color }}>你好，想从哪一句说起都可以。</Text>
                <Button testID={guest ? "product-login" : "product-start-chat"} title={guest ? "登录开始聊天" : "开始聊天"}
                  onPress={guest ? () => openProductLogin('chat') : () => setProductStarted(true)} />
              </>}
        </View>
      </View>;
    }
    if (page === 'chat' && productChat && (!accountFreeformEnabled || typeof window.crypto?.randomUUID !== 'function')) {
      return <Text accessibilityLiveRegion="polite">当前浏览器无法安全开启对话，消息未发送。</Text>;
    }
    if (page === 'chat' && accountFreeformEnabled && typeof window.crypto?.randomUUID === 'function') return <>
      <AccountFreeformPanel key={chatGeneration} foxLayout={productChat} send={accountFreeformClient} newId={newAccountTurnId}
        {...(productChat && productLatest.status === 'ready' ? { initialConversation: productLatest.thread.conversation } : {})}
        onSessionExpired={productChat ? onProductSessionExpired : undefined}
        renderOwnPaths={close=><AccountPathPanel back={close} backLabel="返回聊天" freeform product={productChat} />} />
    </>;
    if (page === 'chat') return <DevConversation devFreeformQa={devFreeformQa} liveResponseRehearsal={liveResponseRehearsal} accountPathTurn={accountPathRehearsal ? async signal => {
      if (typeof window==='undefined'||!window.crypto?.randomUUID) return null;
      const client=createBrowserAccountPathRehearsal({enabled:true,environment:process.env.EXPO_PUBLIC_APP_ENV,browser:window});
      const result=await client.sendFixture('meeting',window.crypto.randomUUID(),signal);
      return result.status==='complete' ? {reply:result.reply,saved:result.pathStatus==='not-saved'?false:undefined} : null;
    } : undefined} rehearsalNotice={consentRehearsal ? (captureExamples
      ? '只记开启后发送的虚构示例摘要，刷新清空。'
      : '整理路径已关闭，仍然可以聊天。可在「我的」开启。') : undefined} rehearsePathTurn={pathRehearsal ? text => {
      const session = snapshot?.session;
      if (!session || !currentView() || !repository.current) return null;
      try {
        const { snapshot: next, reply, similar } = repository.current.rehearsePathTurn(session, text, !consentRehearsal || captureExamples);
        setSnapshot(next);
        setNotice(null);
        return { reply, similar };
      } catch {
        setNotice({ kind: 'error', text: '虚构路径未保存，原记录没有改变。' });
        return null;
      }
    } : undefined} temporaryTestSpace={temporary} example={visual ? previewExample : chatExample} visualPreview={visual} onExampleChange={visual ? updatePreviewExample : temporary ? setChatExample : undefined} previewHistory={visual ? {
      activeId: preview.activeId,
      rows: preview.rows.map(({ id, example }) => ({ id, title: example.kind === 'similar' ? '开会后一直在想' : example.kind === 'different' ? '下楼散步' : example.followups[0]?.slice(0, 32) || '新对话' })),
      select: id => setPreview(current => ({ ...current, activeId: id })),
      add: addPreviewConversation,
    } : undefined} beforeSend={beforeChatSend} resetKey={chatGeneration} onConfirm={candidate} onDraftDiscard={discardChatDraft} onPracticeCandidate={receivePracticeCandidate} onPracticeInvalidate={invalidatePractice} footer={<>{renderPracticeCandidate()}{renderDraft()}</>} />;
    if (productChat && page === 'me') return <>
      <Text accessibilityRole="header" className="text-2xl font-bold" style={{ color: soft.color }}>我的</Text>
      {productSession === 'checking' && <Text accessibilityLiveRegion="polite">正在确认登录状态…</Text>}
      {logoutError && <Text accessibilityRole="alert">暂未确认退出成功，请稍后重试。</Text>}
      {productSession === 'unavailable' && <Button title="暂时无法确认账号状态，重试" secondary onPress={refreshProductSession} />}
      {productSession === 'signed-out' && <Pressable testID="visual-open-existing-login" accessibilityRole="link"
        accessibilityLabel="登录 / 注册" onPress={() => openProductLogin('me')} className="flex-row items-center gap-3 py-2">
        <ProductBrandMark size={54} /><Text className="text-lg font-bold" style={{ color: soft.color }}>登录 / 注册</Text>
      </Pressable>}
      {productSession === 'signed-in' && <View testID="product-account-info" className="flex-row items-center gap-3 py-2">
        <ProductBrandMark size={54} /><Text className="text-lg font-bold" style={{ color: soft.color }}>{productAccount.status === 'signed-in' && (productAccount.displayName ?? '我的账号')}</Text>
      </View>}
      <Pressable testID="mode-open" accessibilityRole="button" accessibilityLabel="我的模式"
        onPress={() => navigate('patterns')} className="flex-row items-center gap-3 rounded-2xl border px-3 py-3"
        style={({pressed}) => ({minHeight:64,borderColor:soft.borderColor,backgroundColor:pressed?'#f1e7db':'#f8efe5'})}>
        <View className="rounded-full items-center justify-center" style={{width:36,height:36,backgroundColor:'#edf0e5'}}>
          <DevVisualIcon name="leaf-outline" size={20} color="#50693e" />
        </View>
        <View className="flex-1">
          <Text className="text-base font-bold" style={{color:soft.color}}>我的模式</Text>
          <Text className="text-sm" style={{color:'#6d594d'}}>回看可能反复出现的经历</Text>
        </View>
        <DevVisualIcon name="chevron-forward" size={18} color="#74675d" />
      </Pressable>
      {productSession === 'signed-in' && <Pressable testID="product-logout" accessibilityRole="button" accessibilityLabel="退出登录"
        onPress={() => void logoutProduct()} className="self-center items-center justify-center px-4"
        style={({pressed}) => ({minHeight:44,borderRadius:12,backgroundColor:pressed?'#f1e7db':'transparent'})}>
        <Text className="text-sm font-semibold" style={{color:'#6d594d'}}>退出登录</Text>
      </Pressable>}
    </>;
    if (visual && page === 'me') return <>
      <View className="flex-row items-center justify-between"><Text className="text-2xl font-bold" style={{ color: soft.color }}>我的</Text><Pressable accessibilityRole="button" accessibilityLabel="账户信息" onPress={() => setShowVisualAccount(true)} style={{ minHeight: 44, justifyContent: 'center' }}><DevVisualIcon name="settings-outline" size={21} color={soft.color} /></Pressable></View>
      {!pathRehearsal && <Pressable testID="visual-open-existing-login" accessibilityRole="link" accessibilityLabel="登录 / 注册" onPress={() => {
        if (typeof window !== 'undefined') window.location.assign('/ceshi/login/?entry=chat');
      }} className="flex-row items-center gap-3 py-2"><DevVisualFox large />
        <View><Text className="text-lg font-bold" style={{ color: soft.color }}>登录 / 注册</Text><Text style={{ color: '#74675d' }}>使用手机号验证 ›</Text></View></Pressable>}
      <Pressable testID="mode-open" accessibilityRole="button" accessibilityLabel="我的模式" onPress={() => navigate('patterns')} className="flex-row items-center gap-3 rounded-2xl border p-3" style={{ borderColor: soft.borderColor, minHeight: 64 }}>
        <View className="rounded-full items-center justify-center" style={{ width: 36, height: 36, backgroundColor: '#edf0e5' }}><DevVisualIcon name="leaf-outline" size={20} color="#50693e" /></View>
        <View className="flex-1"><Text className="text-base font-bold" style={{ color: soft.color }}>我的模式</Text><Text className="text-sm" style={{ color: '#74675d' }}>回看可能反复出现的经历</Text></View><DevVisualIcon name="chevron-forward" size={18} color="#74675d" />
      </Pressable>
      {consentRehearsal && <Card>
        <Text className="text-base font-bold text-stone-900">整理路径</Text>
        <Text className="text-sm text-stone-600">开启后，只从虚构示例里留一段经历和你的回应，不保存聊天原文。关闭不会删除已留的示例。刷新会清空演练内容。</Text>
        <button type="button" role="switch" aria-label="整理路径" aria-checked={captureExamples} data-testid="rehearsal-capture"
          onClick={() => setCaptureExamples(current => !current)}
          style={{ minHeight: 48, textAlign: 'left', font: 'inherit', color: soft.color, background: '#fffdfa',
            border: '1px solid #e5dfd6', borderRadius: 12, padding: '0 12px', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span>整理虚构示例</span>
          <span data-testid="rehearsal-capture-state" style={{ color: captureExamples ? '#50693e' : '#74675d' }}>{captureExamples ? '已开启' : '已关闭'}</span>
        </button>
      </Card>}
      <Modal visible={showVisualAccount} transparent onRequestClose={() => setShowVisualAccount(false)}>
        <View className="flex-1 items-center justify-center bg-black/30 p-5"><View className="w-full max-w-sm"><Card>
          <Text className="text-lg font-bold text-stone-900">账户信息</Text>
          <Text className="text-stone-700">虚构演示账号；仅本页可见，不连接真实账户或聊天历史。</Text>
          <Button title="关闭账户信息" secondary onPress={() => setShowVisualAccount(false)} />
        </Card></View></View>
      </Modal>
    </>;
    if (page === 'me') return <>
      <Text className="text-2xl font-semibold text-stone-900">我的</Text>
      <Card><Text className="text-lg font-semibold text-stone-900">我的模式</Text><Text className="text-stone-600">查看自己确认的理解、各自的练习和路径。</Text>
        <Button testID="mode-open" title="我的模式" secondary onPress={() => navigate('patterns')} /></Card>
      <Card><Text className="text-lg font-semibold text-stone-900">账户信息</Text><Text className="text-stone-600">虚构账号 · {DEMO_NUMBER}</Text><Text className="text-sm text-stone-600">{temporary ? '仅保存在本页内存。退出后在本页重新登录可继续查看；刷新后不保留。' : '仅保存在这个浏览器。退出后重新登录同一个演示账号可以继续查看已保存内容。'}</Text>
        <Button testID="logout" title="退出演示账号" secondary onPress={() => {
          if (!currentView()) return;
          invalidatePractice(); accountSession.current = {}; changeDraft(null); repository.current?.cancelCode(); setChatExample(null); setChatGeneration(value => value + 1); setCode(''); setEnteredCode('');
          write(repo => repo.logout(), temporary ? '已退出。已保存内容仍保留在本页临时空间，刷新后不保留。' : '已退出。已保存内容仍保留在原浏览器空间。');
        }} /></Card>
    </>;
    if (page === 'patterns' && productChat) return productSession === 'signed-in'
      ? (accountFreeformEnabled && process.env.EXPO_PUBLIC_EF427_PATTERNS === '1' && !isExplicitModeExample() ? <CognitionPatternPanel back={() => navigate('me')} /> : <AccountPathPanel back={() => navigate('me')} freeform={accountFreeformEnabled} product allowModeExample />)
      : <>
          <DemoTop id="account-qa-patterns-back" title="我的模式" backLabel="返回我的" back={() => navigate('me')} />
          {productSession === 'signed-out' && <Text>先去登录／注册，然后才能看到你的模式。</Text>}
          {productSession === 'checking' && <Text accessibilityLiveRegion="polite">正在确认登录状态…</Text>}
          {productSession === 'unavailable' && <Button title="暂时无法确认账号状态，重试" secondary onPress={refreshProductSession} />}
        </>;
    if (page === 'patterns' && accountPathRehearsal) return <AccountPathPanel back={() => navigate('me')} freeform={accountFreeformEnabled} />;

    if (page === 'patterns') return <View testID="patterns-list" className="gap-4">
      {visual ? <><DemoTop id="patterns-back" title="我的模式" backLabel="返回我的" back={() => navigate('me')} /><Text className="text-sm text-stone-600">ⓘ 这些是待观察的线索，你可以随时修改。</Text></> : <>
      <Button testID="patterns-back" title="返回我的" secondary onPress={() => navigate('me')} />
      <Text className="text-2xl font-semibold text-stone-900">我的模式</Text>
      <Text className="text-stone-600">选择一条，查看它的理解、练习和路径。这里只保留你明确保存的内容。</Text></>}
      {temporary && !pathRehearsal && list.status === 'ready' && list.data.length === 0 && snapshot.session && <Button testID="load-path-examples" title="加载两条虚构模式" secondary onPress={() => { const session = snapshot.session; if (session) write(repo => repo.loadPathExamples(session), '已加载虚构示例，仅本页可见。'); }} />}
      {list.status === 'error' ? <Card><Text className="text-red-800">模式列表未能加载：{list.error}</Text><Button testID="list-retry" title="重试读取列表" secondary onPress={retryList} /></Card>
        : list.status !== 'ready' ? <Text className="text-stone-600">正在读取模式…</Text>
          : list.data.length === 0 ? <Card testID="patterns-empty"><Text className="text-stone-700">{consentRehearsal && !captureExamples ? '还没有路径线索。你可以先聊天，也可以在「我的」开启整理路径。' : pathRehearsal ? '还没有路径线索。这里不会预填示例，试试先在聊天里发送一条虚构经历。' : '还没有保存的发现。聊天无需逐轮确认；想留下某次发现时，可选择“保存这次发现”，编辑后明确保存。'}</Text><Button title="去聊天" onPress={() => navigate('chat')} /></Card>
            : list.data.map(({ pattern: item, path }, i) => visual ? <Pressable key={item.patternId} testID={`pattern-open-${item.patternId}`} accessibilityRole="button" accessibilityLabel={`查看模式：${item.name}`} onPress={() => navigate('detail', item.patternId)} className="flex-row items-center gap-3 rounded-2xl border p-3" style={{ borderColor: soft.borderColor, minHeight: 83 }}><View className="h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: i === 0 ? '#edf0e5' : '#f8ead9' }}><DevVisualIcon name={i === 0 ? 'people' : 'laptop-outline'} size={21} color={i === 0 ? '#50693e' : accent} /></View><View className="flex-1 gap-2"><Text className="text-base font-bold" style={{ color: soft.color }}>{item.name}</Text><View className="flex-row flex-wrap items-center gap-2"><Text className="rounded-full px-2 py-1 text-xs" style={{ backgroundColor: '#edf0e5', color: '#425837' }}>{item.decision === 'uncertain' ? '待观察' : decisionLabels[item.decision]}</Text><Text className="text-sm text-stone-600">{path.filter(entry => entry.linked).length} 条路径记录</Text></View></View><DevVisualIcon name="chevron-forward" size={18} color="#74675d" /></Pressable> : <Pressable key={item.patternId} testID={`pattern-open-${item.patternId}`} accessibilityRole="button" accessibilityLabel={`查看模式：${item.name}`}
              onPress={() => navigate('detail', item.patternId)} className="rounded-2xl border border-stone-200 bg-white p-5 gap-2" style={{ minHeight: 80 }}>
              <View className="flex-row items-center gap-3"><Text className="flex-1 text-lg font-semibold text-orange-800">{item.name}</Text><Text className="text-xl text-orange-700">›</Text></View>
              <Text className="text-stone-700" numberOfLines={2}>{item.currentUnderstanding || '尚未填写当前理解'}</Text>
              <Text className="text-xs text-stone-500">{item.decision === 'uncertain' && temporary && path.some(entry => entry.source === '来自虚构聊天示例') ? '待观察' : decisionLabels[item.decision]} · {item.demoSource === 'dev-api-test' ? 'DEV 回复 · 用户保存' : '合成演示内容'}</Text>
              <Text className="text-sm text-green-800">{path.filter(entry => entry.linked).length} 条关联路径记录</Text>
            </Pressable>)}
    </View>;
    if (!selected || !pattern || !selectedPatternId) return <>
      <Button testID="pattern-back" title="返回模式列表" secondary onPress={() => navigate('patterns')} />
      <Card testID="pattern-error"><Text className="text-red-800">{detail.status === 'error' ? `模式详情未能加载：${detail.error}` : '未能加载所选模式。'}</Text>
        <Button testID="pattern-retry" title="重试读取详情" secondary onPress={retryDetail} /></Card>
    </>;
    const scope = { accountId: pattern.accountId, patternId: pattern.patternId };
    if (page === 'detail' && pathEntryId && temporary && (pathRehearsal || selected.path.some(entry => entry.source === '来自虚构聊天示例'))) {
      return <View testID="path-record-detail" className="gap-4">{renderPath(selected)}{renderDraft()}</View>;
    }
    if (page === 'detail') return <View testID="pattern-detail" className="gap-5">
      {visual ? <DemoTop id="pattern-back" title="模式详情" backLabel="返回模式列表" back={() => navigate('patterns')} /> : <View className={compactJourney ? 'self-start' : ''}><Button testID="pattern-back" title="返回模式列表" secondary onPress={() => navigate('patterns')} /></View>}
      {visual ? <View className="gap-3">
        <View className="flex-row items-center gap-2"><View className="h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: '#edf0e5' }}><DevVisualIcon name="people-outline" size={21} color="#50693e" /></View><Text className="flex-1 text-xl font-bold" style={{ color: soft.color }}>{pattern.name}</Text></View>
        <View className="flex-row items-center justify-between gap-2 pl-11">
          <Text className="rounded-full px-3 py-1 text-sm" style={{ backgroundColor: '#edf0e5', color: '#425837' }}>{pattern.decision === 'uncertain' ? '待观察' : decisionLabels[pattern.decision]}</Text>
          <Pressable testID="pattern-edit" accessibilityRole="button" accessibilityLabel="编辑模式" onPress={() => { if (currentView()) changeDraft({ kind: 'mode', ...scope, name: pattern.name, understanding: pattern.currentUnderstanding, decision: pattern.decision, decisionExplicit: false, version: pattern.version }); }} className="flex-row items-center gap-1 rounded-full border px-3" style={{ borderColor: accent, minHeight: 40 }}><DevVisualIcon name="create-outline" size={17} color={accent} /><Text style={{ color: accent }}>编辑模式</Text></Pressable>
        </View>
      </View> : <View className="gap-2"><Text className="text-sm text-stone-600">模式详情</Text><Text className="text-2xl font-semibold text-orange-800">{pattern.name}</Text>
        <Text className="text-sm text-stone-600">{pattern.decision === 'uncertain' && temporary && selected.path.some(entry => entry.source === '来自虚构聊天示例') ? '待观察' : decisionLabels[pattern.decision]} · {pattern.demoSource === 'dev-api-test' ? 'DEV 回复 · 用户保存' : '历史合成示例'} · 不是诊断</Text></View>}
      <Card>{visual ? <View className="flex-row items-center gap-2"><DevVisualIcon name="book-outline" size={19} color="#796b5e" /><Text className="text-lg font-bold text-stone-900">当前理解</Text></View> : <Text className="text-lg font-semibold text-stone-900">我的当前理解</Text>}
        <Text testID="pattern-understanding-current" className="text-base text-stone-800">{!understandingExpanded && pattern.currentUnderstanding.length > 180 ? `${pattern.currentUnderstanding.slice(0, 180)}…` : pattern.currentUnderstanding || '尚未填写当前理解。'}</Text>
        {pattern.currentUnderstanding.length > 180 && <Button testID="understanding-toggle" title={understandingExpanded ? '收起理解' : '展开完整理解'} secondary onPress={() => { if (currentView()) setUnderstandingExpanded(value => !value); }} />}
        {!visual && <Button testID="pattern-edit" title="编辑理解与重新判断" secondary onPress={() => { if (currentView()) changeDraft({ kind: 'mode', ...scope, name: pattern.name, understanding: pattern.currentUnderstanding, decision: pattern.decision, decisionExplicit: false, version: pattern.version }); }} />}
        {(!visual || pattern.clues.length > 0) && <Pressable testID="clues-toggle" accessibilityRole="button" accessibilityState={{ expanded: cluesExpanded }} onPress={() => { if (currentView()) setCluesExpanded(value => !value); }} className="py-3" style={{ minHeight: 44 }}>
          <Text className="font-medium text-green-800">{cluesExpanded ? '收起线索' : `了解更多 · 已有线索（${pattern.clues.length}）`}</Text>
        </Pressable>}
        {cluesExpanded && <View testID="pattern-clues" className="gap-3">{pattern.clues.length === 0 ? <Text className="text-sm text-stone-600">暂无单独保存的线索。下方路径仅呈现已保存的事实，不补充推测。</Text>
          : pattern.clues.map(clue => <View key={clue.clueId} className="gap-1"><Text className="font-medium text-stone-800">{clueLabels[clue.kind]}</Text><Text className="text-stone-700">{clue.fact}</Text>
            <Text className="text-xs text-stone-500">来源：{clue.source?.trim() || '未提供'} · {clue.userConfirmed === true ? '用户已确认' : clue.userConfirmed === false ? '用户未确认' : '确认状态未知'}</Text></View>)}</View>}
      </Card>
      {renderDraft()}
      {renderPath(selected)}
      {(!compactJourney || practice) && <Card><Text className="text-lg font-semibold text-stone-900">我的练习</Text>
        {practice ? <><Text className="text-stone-800">如果：{practice.ifCue}</Text><Text className="text-stone-800">那么：{practice.thenAction}</Text><Text className="text-sm text-green-800">{practice.paused ? '尚未开始或已暂停' : '进行中'}</Text></> : <Text className="text-stone-600">还没有为这个模式保存练习。</Text>}
        <Button testID="practice-open" title="调整这个模式的练习" green onPress={() => navigate('practice', pattern.patternId)} />
      </Card>}
    </View>;
    if (page === 'practice') return <>
      <Button testID="practice-back" title="返回模式详情" secondary onPress={() => navigate('detail', pattern.patternId)} />
      <Card><Text className="text-sm text-orange-800">{pattern.name}</Text><Text className="text-2xl font-semibold text-stone-900">我的练习</Text>
        {practice ? <><Text className="text-stone-800">如果：{practice.ifCue}</Text><Text className="text-stone-800">那么：{practice.thenAction}</Text></> : <Text className="text-stone-700">请自行填写一个触发线索与动作。</Text>}
        {practice?.candidateOrigin && <Text testID="practice-suggestion-source" className="text-sm text-stone-600">来源：AI 建议 · 经你编辑或核对后明确保存</Text>}
        <Text className="text-sm text-stone-600">{!practice ? '尚未保存' : practice.paused ? '已保存 · 尚未开始或已暂停' : '已保存 · 进行中'}</Text>
        {!canSavePracticeSuggestionTarget(pattern) && <Text testID="practice-unavailable" className="text-sm text-stone-600">这条模式目前暂不能填写、编辑或开启练习。已保存的练习和记录仍可查看；已开启的练习仍可手动暂停。无需为了使用练习而改变自己的判断。</Text>}
        <Button testID="practice-edit" title={practice ? '编辑练习' : '填写这个模式的练习'} green disabled={!canSavePracticeSuggestionTarget(pattern)} onPress={() => { if (currentView() && canSavePracticeSuggestionTarget(pattern)) changeDraft({ kind: 'practice', ...scope, cue: practice?.ifCue ?? '', action: practice?.thenAction ?? '', version: practice?.version ?? 0 }); }} />
        {practice && <>{!canSavePracticeSuggestionTarget(pattern) && <Text testID="record-unavailable" className="text-sm text-stone-600">这条模式目前是「{decisionLabels[pattern.decision]}」，暂不能新增练习记录。已有记录会保留，练习仍开启时可手动暂停。</Text>}
          <Button testID="record-open" title="记录这一次" green disabled={!canSavePracticeSuggestionTarget(pattern) || practice.paused || snapshot.activePracticePatternId !== pattern.patternId} onPress={startRecord} />
          {!practice.paused ? <Button testID="practice-pause" title="暂停练习" secondary onPress={() => { if (currentView()) { changeDraft(null); write(repo => repo.pausePractice(scope.accountId, scope.patternId, practice.version), '这个模式的练习已暂停。'); } }} />
            : <><Text className="text-sm text-stone-600">同一账户最多开启一个练习。开启这一个不会自动暂停或更改其他模式。</Text>
              {snapshot.activePracticePatternId && snapshot.activePracticePatternId !== pattern.patternId && <Text testID="practice-active-conflict" className="text-sm text-orange-800">另一个模式的练习正在进行。请返回列表，主动暂停它后再开启这里的练习。</Text>}
              <Button testID="practice-activate" title="开启这个练习" green disabled={!canSavePracticeSuggestionTarget(pattern) || Boolean(snapshot.activePracticePatternId && snapshot.activePracticePatternId !== pattern.patternId)} onPress={() => { if (currentView() && canSavePracticeSuggestionTarget(pattern) && (!snapshot.activePracticePatternId || snapshot.activePracticePatternId === pattern.patternId)) { changeDraft(null); write(repo => repo.activatePractice(scope.accountId, scope.patternId, practice.version), '这个模式的练习已开启。'); } }} /></>}
        </>}
      </Card>{renderDraft()}
    </>;
    const showWorseFollowup = savedWorseRecord?.accountId === scope.accountId && savedWorseRecord.patternId === scope.patternId;
    return <><Button testID="record-back" title={draft ? '返回练习 · 丢弃草稿' : '返回练习'} secondary onPress={() => navigate('practice', pattern.patternId)} />
      {draft ? renderDraft() : <Card>
        {showWorseFollowup ? <View testID="record-worse-followup" className="gap-3">
          <Text className="text-stone-800">这次记录已保存。如果练习让你更难受，可以先暂停，或调整动作，不必继续重复。</Text>
          {practice && <>
            {!practice.paused ? <Button testID="record-worse-pause" title="暂停这个练习" secondary onPress={() => {
              if (currentView()) write(repo => repo.pausePractice(scope.accountId, scope.patternId, practice.version), '这个模式的练习已暂停。');
            }} /> : <Text testID="record-worse-paused" className="text-stone-700">这个模式的练习已暂停。</Text>}
            <Button testID="record-worse-edit" title="调整这个练习" secondary disabled={!canSavePracticeSuggestionTarget(pattern)} onPress={() => {
              if (!currentView() || !canSavePracticeSuggestionTarget(pattern)) return;
              navigate('practice', pattern.patternId);
              changeDraft({ kind: 'practice', ...scope, cue: practice.ifCue, action: practice.thenAction, version: practice.version });
            }} />
          </>}
        </View> : <><Text className="text-stone-800">本次编辑已结束。</Text><Button testID="record-new" title="记录新的一次" green onPress={startRecord} /></>}
        <Button testID="path-open" title="查看这个模式的路径" secondary onPress={() => navigate('detail', pattern.patternId)} />
      </Card>}
    </>;
  }

  return <Screen backgroundColor="#fafaf9" statusBarStyle="dark">
    <View className="flex-1 bg-stone-50" testID={visual ? "visual-demo" : undefined} style={visual ? { width: "100%", maxWidth: 430, alignSelf: "center", backgroundColor: soft.backgroundColor } : undefined}>
      {visual ? (closeVisual ? <View testID="visual-preview-banner" className="flex-row items-center justify-between px-4" style={{ minHeight: 32 }}><Text className="text-xs text-stone-600">DEV · 纯本地虚构示例</Text><Pressable accessibilityRole="button" testID="close-visual-demo" accessibilityLabel="退出预览" onPress={closeVisual} className="justify-center px-2" style={{ minHeight: 32 }}><Text className="text-xs" style={{ color: accent }}>退出预览</Text></Pressable></View> : null) : compactJourney ? <View className="border-b border-stone-200 bg-stone-50 px-5 py-2"><Text className="text-xs text-stone-600">DEV · 虚构示例 · 刷新重置</Text></View> : <View className="border-b border-orange-200 bg-orange-50 px-5 py-3"><Text className="font-semibold text-orange-900">DEV · 真实聊天与本地体验流程</Text>
        <Text className="text-xs text-orange-900">{temporary ? '本页临时测试空间 · 模式、练习和路径仅存于本页内存，刷新后不保留。' : '原浏览器空间 · 模式、练习和路径保存在本浏览器。'}虚构账号，无短信；聊天仅在点击发送后调用现有 DEV API。</Text>
        <Button testID="open-visual-demo" title="预览手机界面（仅虚构示例）" onPress={openVisual} />
        <Button testID="return-live-chat" title="返回原聊天与历史" secondary onPress={() => { if (currentView()) { navigate('chat'); router.replace('/'); } }} />
      </View>}
      {notice && <View accessibilityLiveRegion="polite" className={`rounded-xl p-4 ${notice.kind === 'error' ? 'bg-red-50' : 'bg-green-50'}`}><Text className={notice.kind === 'error' ? 'text-red-800' : 'text-green-800'}>{notice.text}</Text></View>}
      {(signedIn || productChat) && page === 'chat' && !initialError ? renderBody() : <ScrollView className="flex-1" keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: visual ? 16 : 20, gap: visual ? 14 : 16, maxWidth: 720, width: '100%', alignSelf: 'center', paddingBottom: 32 }}>
        {renderBody()}
      </ScrollView>}
      {visual ? (page === 'chat' || page === 'me') && <DemoTabs current={page} change={navigate} /> : (!compactJourney || page === 'chat' || page === 'me') && <View className={compactJourney ? 'mx-auto w-full max-w-lg flex-row gap-4 border-t border-stone-200 bg-white px-5 py-1' : 'flex-row border-t border-stone-200 bg-white px-5 py-3 gap-4'}>
        <View className="flex-1"><Button testID="nav-chat" title="聊天" green={!compactJourney} secondary={page !== 'chat'} onPress={() => navigate('chat')} /></View>
        <View className="flex-1"><Button testID="nav-me" title="我的" green={!compactJourney} secondary={page === 'chat'} onPress={() => navigate('me')} /></View>
      </View>}
      <Modal visible={draft?.kind === 'unlink'} transparent animationType="fade" onRequestClose={() => { if (draft) editDraft(draft, null); }}>
        <View className="flex-1 items-center justify-center bg-black/40 p-6"><View className="w-full max-w-lg"><Card>
          <Text className="text-xl font-semibold text-stone-900">解除这条路径的关联？</Text><Text className="text-stone-700">只解除这个模式中这一条路径的关联。原始事实、来源和类型仍保留，不会改动其他模式。</Text>
          {notice?.kind === 'error' && <Text accessibilityLiveRegion="polite" className="text-red-800">{notice.text}</Text>}
          <Button testID="path-remove-confirm" title="确认解除关联" onPress={() => {
            if (!currentView() || !draft || draft.kind !== 'unlink' || draftRef.current !== draft || draft.patternId !== selectedPatternId || draft.accountId !== snapshot?.session) return;
            write(repo => repo.updatePath(draft.accountId, draft.patternId, draft.entry.entryId, { linked: false }, draft.entry.version), '已解除关联，原始事实仍保留。');
          }} /><Button testID="path-remove-cancel" title="取消 · 保留关联" secondary onPress={() => { if (draft) editDraft(draft, null); }} />
        </Card></View></View>
      </Modal>
    </View>
  </Screen>;
}


