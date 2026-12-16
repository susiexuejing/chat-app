import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PATH_REHEARSAL } from '@/features/synthetic-demo/repository';
import { MessageListView } from '@/screens/chat/components/MessageListView';
import { MultimodalInputView } from '@/screens/chat/components/MultimodalInputView';
import { postEf399Pairing } from '@/screens/chat/api/cozeApi';
import type { ChatMessage } from '@/screens/chat/types';
import { createDevRealRequestControllerForRuntime } from '@/features/dev-journey/realRequestAdapter';
import {
  draftForFreshDevConversation, DEV_PRACTICE_NOT_DELIVERED_NOTICE, DEV_REAL_REQUEST_NOTICE, DEV_REAL_REQUEST_RETRY_NOTICE, DEV_REAL_REQUEST_SOURCE_NOTICE, DEV_REAL_REQUEST_STOP_NOTICE,
  type DevPracticeCandidate, type DevRealRequestController, type DevRealRequestSnapshot, type DevSyntheticSafetyKind,
} from '@/features/dev-journey/realRequestController';

/** Presentation-only icon for the isolated DEV preview. */
export const DevVisualIcon = Ionicons;

/** Small, bundled vector-like fox mark; no emoji font, remote assets or illustration request. */
export function DevVisualFox({ large = false }: { large?: boolean }) {
  return <View accessible={false} className="items-center justify-center rounded-full" style={{ width: large ? 54 : 30, height: large ? 54 : 30, backgroundColor: '#f8e4d1' }}>
    <View style={{ width: 24, height: 22, position: 'relative', transform: [{ scale: large ? 1.55 : 0.92 }] }}>
      <View style={{ position: 'absolute', top: 0, left: 1, width: 7, height: 9, transform: [{ rotate: '-23deg' }], backgroundColor: '#a7461b', borderRadius: 2 }} />
      <View style={{ position: 'absolute', top: 0, right: 1, width: 7, height: 9, transform: [{ rotate: '23deg' }], backgroundColor: '#a7461b', borderRadius: 2 }} />
      <View style={{ position: 'absolute', top: 5, left: 0, right: 0, height: 16, backgroundColor: '#d87842', borderRadius: 12 }} />
      <View style={{ position: 'absolute', top: 12, left: 1, width: 13, height: 8, transform: [{ rotate: '16deg' }], backgroundColor: '#fff0df', borderRadius: 8 }} />
      <View style={{ position: 'absolute', top: 12, right: 1, width: 13, height: 8, transform: [{ rotate: '-16deg' }], backgroundColor: '#fff0df', borderRadius: 8 }} />
      {[6, 16].map(left => <View key={left} style={{ position: 'absolute', top: 13, left, width: 2, height: 2, borderRadius: 2, backgroundColor: '#45281d' }} />)}
      <View style={{ position: 'absolute', bottom: 3, left: 10, width: 4, height: 3, borderRadius: 3, backgroundColor: '#45281d' }} />
    </View>
  </View>;
}

export type DevPatternExample = { kind: 'similar' | 'different' | 'empty'; followups: string[]; rehearsalReplies?: { reply: string; similar: boolean }[] };
type PreviewHistory = { rows: { id: number; title: string }[]; activeId: number; select: (id: number) => void; add: (kind: DevPatternExample['kind']) => void };
export interface DevUnderstandingDraft { text: string; input: string; requestId: string }
const initial: DevRealRequestSnapshot = {
  status: 'idle', inputText: '', requestId: null, sentAt: 0, reactionText: '', companionText: '',
  deepText: '', completedTurns: [], error: null, canSend: false, source: null,
};
// Editor callbacks are presentation cleanup, not permission to keep a request
// alive or skip publishing its terminal state. Do not log callback content.
function runEditorCleanup(callback?: () => void) {
  try { callback?.(); } catch { /* Continue controller and other local cleanup. */ }
}
const role = { avatar: null, name: '小狐狸', shortDesc: 'DEV · 仅用虚构场景体验', themeColor: '#D97706' };
function Action({ id, title, onPress }: { id: string; title: string; onPress: () => void }) {
  return <Pressable testID={id} accessibilityRole="button" accessibilityLabel={title} onPress={onPress}
    className="rounded-xl border border-stone-300 px-4 py-3"><Text className="text-stone-800">{title}</Text></Pressable>;
}

const LIVE_RESPONSE_FIXTURE = PATH_REHEARSAL[1];

/** Reuses the live presentation, without mounting the live provider/history/audio effects. */
export function DevConversation({ onConfirm, onDraftDiscard, footer, resetKey, beforeSend, onPracticeCandidate, onPracticeInvalidate, temporaryTestSpace = false, example = null, visualPreview = false, onExampleChange, previewHistory, rehearsePathTurn, rehearsalNotice, accountPathTurn, liveResponseRehearsal = false, devFreeformQa = false }: {
  liveResponseRehearsal?: boolean;
  devFreeformQa?: boolean;
  accountPathTurn?: (signal: AbortSignal) => Promise<{reply: string; saved?: boolean} | null>;
  rehearsalNotice?: string;
  rehearsePathTurn?: (text: string) => { reply: string; similar: boolean } | null;
  previewHistory?: PreviewHistory;
  visualPreview?: boolean;
  example?: DevPatternExample | null;
  onExampleChange?: React.Dispatch<React.SetStateAction<DevPatternExample | null>>;
  temporaryTestSpace?: boolean;
  onConfirm: (draft: DevUnderstandingDraft) => void;
  onDraftDiscard: () => void;
  footer?: React.ReactNode;
  resetKey: number;
  beforeSend?: () => boolean;
  onPracticeCandidate?: (candidate: DevPracticeCandidate) => boolean | void;
  onPracticeInvalidate?: () => void;
}) {
  const controller = useRef<DevRealRequestController | null>(null);
  const [state, setState] = useState(initial);
  const [input, setInput] = useState('');
  const editedSinceStart = useRef(false);
  const editInput = (value: string) => { editedSinceStart.current = true; setInput(value.slice(0, 1000)); };
  const [diagnosticArmed, setDiagnosticArmed] = useState(false);
  const [diagnostic, setDiagnostic] = useState<{ server: string; transport: string } | null>(null);
  const [presentation, setPresentation] = useState<'unavailable' | 'callback_accepted' | 'state_suppressed'>('unavailable');
  const livePreview = liveResponseRehearsal && visualPreview && process.env.EXPO_PUBLIC_APP_ENV === 'DEV';
  const accountPreview = Boolean(accountPathTurn && visualPreview && process.env.EXPO_PUBLIC_APP_ENV === 'DEV');
  const freeformPreview = devFreeformQa && visualPreview && !livePreview && !accountPreview && process.env.EXPO_PUBLIC_APP_ENV === 'DEV';
  const [pairingCode, setPairingCode] = useState('');
  type PairState = 'locked' | 'starting' | 'active' | 'stopping' | 'end-unconfirmed' | 'ended';
  const [pairState, setPairState] = useState<PairState>('locked');
  const pairStateRef = useRef<PairState>('locked');
  const setPair = (state: PairState) => { pairStateRef.current = state; setPairState(state); };
  const changePairing = async (action: 'start' | 'stop') => {
    if (!freeformPreview) return;
    const starting = action === 'start';
    const before = pairStateRef.current;
    if (starting ? before !== 'locked' || !/^[A-Za-z0-9_-]{43}$/.test(pairingCode)
      : before !== 'active' && before !== 'end-unconfirmed') return;
    const payload: { proof: string } | Record<string, never> = starting ? { proof: pairingCode } : {};
    setPairingCode('');
    setPair(starting ? 'starting' : 'stopping');
    if (!starting) controller.current?.stop();
    let code = 0;
    const ac = new AbortController();
    const timeout = setTimeout(() => ac.abort(), 5000);
    try { code = (await postEf399Pairing(action, payload, ac.signal)).status; } catch {} finally { clearTimeout(timeout); }
    setPair(starting ? code === 204 ? 'active' : 'locked' : code === 204 ? 'ended' : 'end-unconfirmed');
  };
  const accountPending = useRef<AbortController | null>(null);
  const [accountState, setAccountState] = useState<{ status: 'idle' | 'pending' | 'failed' | 'complete'; reply?: string; saved?: boolean }>({status:'idle'});
  const liveAttempted = useRef(false);
  const [liveSent, setLiveSent] = useState(false);
  const diagnosticAllowed = !freeformPreview && !livePreview && temporaryTestSpace && process.env.EXPO_PUBLIC_APP_ENV === 'DEV';
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showIntro, setShowIntro] = useState(false);
  const [showSafetyControls, setShowSafetyControls] = useState(false);
  const patternExample = !freeformPreview && !accountPreview && !livePreview && (visualPreview || diagnosticAllowed) ? example?.kind : undefined;
  const exampleFollowups = example?.followups ?? [];
  const discard = useRef(onDraftDiscard);
  const practiceCallbacks = useRef({ onPracticeCandidate, onPracticeInvalidate });
  useLayoutEffect(() => { practiceCallbacks.current = { onPracticeCandidate, onPracticeInvalidate }; }, [onPracticeCandidate, onPracticeInvalidate]);
  useLayoutEffect(() => { discard.current = onDraftDiscard; }, [onDraftDiscard]);
  const leave = useCallback(() => {
    accountPending.current?.abort(); accountPending.current = null;
    setDiagnosticArmed(false); setDiagnostic(null); setPresentation('unavailable');
    runEditorCleanup(practiceCallbacks.current.onPracticeInvalidate);
    const instance = controller.current;
    const before = instance?.getSnapshot();
    instance?.stop();
    if (!instance || instance.getSnapshot() === before) runEditorCleanup(discard.current);
    setInput('');
  }, []);
  useFocusEffect(useCallback(() => leave, [leave]));
  useEffect(() => () => { accountPending.current?.abort(); accountPending.current = null; }, []);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function' || typeof window.removeEventListener !== 'function') return;
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [leave]);
  useEffect(() => {
    if (visualPreview && !livePreview && !freeformPreview) return;
    const instance = createDevRealRequestControllerForRuntime({ allow: diagnosticAllowed, onExpiry: () => {
      if (controller.current === instance) { setDiagnosticArmed(false); setDiagnostic(null); setPresentation('unavailable'); }
    }, onResult: result => {
      if (controller.current === instance && diagnosticAllowed) setDiagnostic(result);
    } }, livePreview, freeformPreview);
    controller.current = instance;
    void Promise.resolve().then(() => {
      if (controller.current !== instance) return;
      setState(instance.getSnapshot());
      setInput('');
      setShowSafetyControls(false);
    });
    const unsubscribe = instance.subscribe(() => {
      if (controller.current !== instance) return;
      const next = instance.getSnapshot();
      if (next.status === 'stopped' || next.status === 'idle' || next.status === 'safety') { setDiagnosticArmed(false); setDiagnostic(null); setPresentation('unavailable'); }
      if (next.status === 'starting') { setDiagnosticArmed(false); setDiagnostic(null); setPresentation('unavailable'); }
      if (next.status === 'safety') {
        // Clear the visible conversation even if an editor's cleanup fails.
        // The safety publisher isolates observers and still aborts/ends.
        setInput(''); setState(next);
        runEditorCleanup(practiceCallbacks.current.onPracticeInvalidate); runEditorCleanup(discard.current);
        return;
      }
      if (next.status === 'starting' || next.status === 'recoverable' || next.status === 'content_not_delivered' || next.status === 'failed' || next.status === 'stopped') {
        runEditorCleanup(practiceCallbacks.current.onPracticeInvalidate); runEditorCleanup(discard.current);
        // A manual retry must not consume a separate draft typed while waiting.
        if (next.status === 'starting' && next.logicalRequestId === next.requestId) {
          editedSinceStart.current = false;
          setInput('');
        } else if ((next.status === 'failed' && !next.preserveDraft) || next.status === 'stopped') setInput('');
      }
      setState(next);
    });
    return () => { runEditorCleanup(practiceCallbacks.current.onPracticeInvalidate); unsubscribe(); instance.dispose(); controller.current = null; };
  }, [resetKey, diagnosticAllowed, visualPreview, livePreview, freeformPreview]);

  useLayoutEffect(() => {
    if (controller.current?.getSnapshot() === state && state.status === 'success' && state.practiceCandidate) {
      const accepted = practiceCallbacks.current.onPracticeCandidate?.(state.practiceCandidate);
      if (diagnosticAllowed) void Promise.resolve().then(() => {
        if (controller.current?.getSnapshot() === state) setPresentation(accepted === true ? 'callback_accepted' : 'state_suppressed');
      });
    }
  }, [state]);

  const busy = state.status === 'starting' || state.status === 'streaming';
  const endChat = () => { onExampleChange?.(null); leave(); };
  function safety(kind: DevSyntheticSafetyKind) {
    onExampleChange?.(null);
    if (controller.current?.getSnapshot() === state) controller.current.safety(kind);
  }
  function resetWithDraft(draft = '') { runEditorCleanup(practiceCallbacks.current.onPracticeInvalidate); runEditorCleanup(onDraftDiscard); controller.current?.reset(); setInput(draft); setShowSafetyControls(false); onExampleChange?.(null); }
  function reset() { resetWithDraft(); }
  function openFreshWithDraft() {
    if (controller.current?.getSnapshot() !== state) return;
    const draft = draftForFreshDevConversation(state, input, editedSinceStart.current);
    if (draft !== null) resetWithDraft(draft);
  }
  function send() {
    if (accountPreview && accountPathTurn) {
      if (accountPending.current || accountState.status!=='idle' || input!==LIVE_RESPONSE_FIXTURE) return;
      const attempt = new AbortController(); accountPending.current = attempt;
      setAccountState({status:'pending'}); setInput('');
      void accountPathTurn(attempt.signal).then(result=>{
        if (!attempt.signal.aborted && accountPending.current===attempt) setAccountState(result ? {status:'complete',...result} : {status:'failed'});
      },()=>{
        if (!attempt.signal.aborted && accountPending.current===attempt) setAccountState({status:'failed'});
      });
      return;
    }
    if (livePreview) {
      if (liveAttempted.current || input !== LIVE_RESPONSE_FIXTURE || controller.current?.getSnapshot() !== state
        || !state.canSend || (beforeSend && !beforeSend())) return;
      liveAttempted.current = true;
      setLiveSent(true);
      void controller.current.send(LIVE_RESPONSE_FIXTURE, false);
      return;
    }
    if (patternExample) {
      const text = input.trim();
      if (!text) return;
      const result = rehearsePathTurn?.(text);
      if (rehearsePathTurn && !result) return;
      onExampleChange?.(current => current ? {
        ...current, followups: [...current.followups, text],
        ...(result ? { rehearsalReplies: [...(current.rehearsalReplies ?? []), result] } : {}),
      } : null);
      setInput('');
      return;
    }
    if (freeformPreview && pairStateRef.current !== 'active') return;
    if ((visualPreview && !freeformPreview) || !input.trim() || controller.current?.getSnapshot() !== state || !state.canSend) return;
    if (beforeSend && !beforeSend()) { leave(); return; }
    // Preflight can fail before a turn is accepted. Keep the unsent draft in
    // that case; the synchronous starting notification clears accepted input.
    const diagnose = diagnosticAllowed && diagnosticArmed;
    setDiagnostic(null); setPresentation('unavailable');
    setDiagnosticArmed(false);
    void controller.current.send(input, diagnose);
  }
  const messages: ChatMessage[] = [];
  for (const turn of [...state.completedTurns, state]) {
    if (!turn.requestId) continue;
    if (turn.inputText) messages.push({ id: `${'logicalRequestId' in turn ? turn.logicalRequestId ?? turn.requestId : turn.requestId}-user`, role: 'user', content: turn.inputText, timestamp: turn.sentAt });
    // Only a completed, server-validated answer belongs in the conversation.
    // Never render front templates or an in-flight partial candidate.
    if (turn.deepText) messages.push({ id: `${turn.requestId}-deep`, role: 'assistant', content: turn.deepText, responseLayer: 'deep', timestamp: turn.sentAt });
  }
  // Opening an editable preview is not confirmation of accuracy or a save.
  const openDiscoveryPreview = () => {
    if (controller.current?.getSnapshot() === state && state.status === 'success' && state.source === 'backend-deep' && state.requestId) {
      onConfirm({ text: state.discoveryText ?? state.deepText, input: state.inputText, requestId: state.requestId });
    }
  };
  const starter: ChatMessage[] = patternExample && patternExample !== 'empty' ? [
    { id: 'mock-user', role: 'user', content: patternExample === 'similar' ? '开完会，最后那句话没人接。我还在想是不是我说错了。' : '今天下楼散了会儿步。', timestamp: 0 },
    { id: 'mock-reply', role: 'assistant', content: patternExample === 'similar' ? '会已经结束了，但没人接话的那一刻，你还在反复想。' : '今天给自己留了一点出门走走的时间。', responseLayer: 'deep', timestamp: 0 },
  ] : [];
  const accountMessages: ChatMessage[] = accountState.status==='idle' ? [] : [
    {id:'account-fixture-user',role:'user',content:LIVE_RESPONSE_FIXTURE,timestamp:0},
    ...(accountState.reply ? [{id:'account-fixture-reply',role:'assistant',content:accountState.reply,responseLayer:'deep',timestamp:0} as ChatMessage] : []),
  ];
  const displayMessages: ChatMessage[] = accountPreview ? accountMessages : patternExample ? [
    ...starter,
    ...exampleFollowups.flatMap((content, index): ChatMessage[] => {
      const response = example?.rehearsalReplies?.[index];
      const user: ChatMessage = { id: `mock-followup-${index}`, role: 'user', content, timestamp: 0 };
      return response ? [user, { id: `rehearsal-reply-${index}`, role: 'assistant', content: response.reply, responseLayer: 'deep', timestamp: 0 }] : [user];
    }),
  ] : messages;
  const statusText = patternExample ? '固定模拟对话，只在本页显示，不调用模型。' : state.error ?? {
    idle: '仅点击发送才会请求。同一对话可连续发送，不加载原聊天历史。',
    starting: '正在思考',
    streaming: '正在思考',
    success: `${DEV_REAL_REQUEST_SOURCE_NOTICE} 回复已接收。可继续明确发送下一条，或结束对话。`,
    recoverable: '刚才的回复没有完成，可以重试',
    content_not_delivered: DEV_PRACTICE_NOT_DELIVERED_NOTICE,
    failed: state.error ?? '本次请求未完成。',
    stopped: '本次会话已结束，上下文已清除；未自动保存理解。',
    safety: '已中断普通回复、分析与幽默；可以停止或离开。',
  }[state.status];
  if (visualPreview) return <View className="flex-1" style={{ backgroundColor: '#faf6f1' }}>
    <View className="gap-2 px-4 pb-2">
      <View className="flex-row items-center justify-between gap-1">
        <Pressable testID="dev-chat-history" accessibilityRole="button" accessibilityLabel="对话列表" accessibilityState={{ expanded: historyOpen }} onPress={() => setHistoryOpen(true)} className="items-center justify-center" style={{ width: 44, height: 44 }}><Ionicons name="menu-outline" size={24} color="#69574b" /></Pressable>
        <Text className="flex-1 font-bold" style={{ color: '#30241d', fontSize: 22, fontFamily: 'Georgia' }}>EmotionFlow</Text>
        <DevVisualFox />
      </View>
      {accountPreview ? null : livePreview ? <Text testID="live-response-qa-notice" className="text-xs text-stone-700">DEV 实时回复验收 · 点击发送才请求百炼。只允许这条测试消息，不保存到「我的路径」，不代替手机号登录验收。</Text> :
      <Pressable accessibilityRole="button" accessibilityLabel="AI 陪伴，非诊断；切换虚构样例" onPress={() => setShowSafetyControls(value => !value)} className="self-start rounded-full px-2 py-1" style={{ backgroundColor: '#f0e9e1', minHeight: 28 }}><Text className="text-xs" style={{ color: '#51433a' }}>AI 陪伴 · 非诊断 ⓘ</Text></Pressable>}
      {freeformPreview && <View className="gap-2">
        {pairState === 'locked' && <><TextInput accessibilityLabel="一次性测试凭证" secureTextEntry autoComplete="off" maxLength={43}
          value={pairingCode} onChangeText={setPairingCode} /><Action id="dev-pair-start" title="开启本轮测试" onPress={() => { void changePairing('start'); }} /></>}
        {(pairState === 'active' || pairState === 'end-unconfirmed') && <Action id="dev-pair-end"
          title={pairState === 'end-unconfirmed' ? '重新确认结束' : '结束本轮测试'} onPress={() => { void changePairing('stop'); }} />}
        {pairState === 'end-unconfirmed' && <Text>已锁定发送，服务端尚未确认结束。</Text>}
        {pairState === 'ended' && <Text>本轮测试已结束。</Text>}
        <Text testID="freeform-qa-status" accessibilityLiveRegion="polite" className="text-xs text-stone-700">{statusText}</Text>
        {busy && <Action id="dev-freeform-stop" title="停止等待" onPress={leave} />}
        {(state.emptyFreeTextReply || state.budgetRejectedDraft !== undefined) && <Action id="dev-freeform-draft" title="带草稿开新对话" onPress={openFreshWithDraft} />}
      </View>}
      {livePreview && <Text testID="live-response-qa-status" accessibilityLiveRegion="polite" className="text-xs text-stone-700">{busy ? '等百炼回复…' : state.status === 'success' && state.source === 'backend-deep' ? '已收到百炼实时回复' : liveSent ? '本次验收没有收到完整回复，不会自动重发。' : '载入测试消息后，点击发送。'}</Text>}
      {accountPreview && <Text testID="account-qa-chat-status" accessibilityLiveRegion="polite" className="text-xs text-stone-700">{accountState.status==='idle' ? '仅限 DEV 测试账号。发送固定示例即同意尝试保存路径摘要，不保存聊天原文。' : accountState.status==='pending' ? '正在等回复…' : accountState.status==='failed' ? '本次未完成，不会自动重发。' : accountState.saved===false ? '回复已收到，这次路径记录未能确认保存。' : '已收到回复，请到「我的模式」查看路径。'}</Text>}
      {rehearsePathTurn && <Text className="text-xs text-stone-600">虚构路径演练 · 点输入框左侧的 ＋ 选示例。{rehearsalNotice ?? '只记示例摘要，刷新清空。'}</Text>}
      {showSafetyControls && rehearsePathTurn && <View className="gap-1">
        {PATH_REHEARSAL.map((sample, i) => <Action key={sample} id={`path-rehearsal-example-${i}`} title={sample} onPress={() => { setInput(sample); setShowSafetyControls(false); }} />)}
      </View>}
      {showSafetyControls && !freeformPreview && !rehearsePathTurn && <View className="gap-1"><Action id="dev-pattern-example-similar" title="模拟聊天：有相似经历" onPress={() => { previewHistory?.add('similar'); setInput(''); setShowSafetyControls(false); }} />
      <Action id="dev-pattern-example-different" title="模拟聊天：没有相似经历" onPress={() => { previewHistory?.add('different'); setInput(''); setShowSafetyControls(false); }} /></View>}
    </View>
    <ScrollView className="flex-1" keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, gap: 12, paddingBottom: 20 }}>
      <View className="flex-row items-center gap-2"><View className="h-px flex-1" style={{ backgroundColor: '#ede3d9' }} /><Text className="rounded-full px-2 py-1 text-xs text-stone-600" style={{ backgroundColor: '#f0e9e1' }}>今天</Text><View className="h-px flex-1" style={{ backgroundColor: '#ede3d9' }} /></View>
      {!displayMessages.length && <Text className="py-8 text-center text-sm text-stone-600">这是一个新对话。想说什么，都可以从这里开始。</Text>}
      {displayMessages.map((message, i) => <React.Fragment key={message.id}><View className={message.role === 'user' ? 'self-end' : 'flex-row items-start gap-2'} style={{ maxWidth: '94%' }}>
        {message.role !== 'user' && <DevVisualFox />}
        <View className="shrink"><Text className="rounded-2xl border px-3 py-3 text-base" style={{ color: '#30241d', lineHeight: 24, backgroundColor: message.role === 'user' ? '#fae9d8' : '#fffcf9', borderColor: '#f1e7de' }}>{message.content}</Text>
        {i < starter.length && <Text className={`pt-1 text-xs text-stone-500 ${i === 0 ? 'text-right' : ''}`}>{i === 0 ? '09:12' : '09:13'}</Text>}</View>
      </View>
      {((message.id === 'mock-reply' && patternExample === 'similar') ||
        (message.id.startsWith('rehearsal-reply-') && example?.rehearsalReplies?.[Number(message.id.slice('rehearsal-reply-'.length))]?.similar)) && <Text testID="pattern-similarity-hint" className="pl-8 text-sm" style={{ color: '#4e673c' }}>这段经历和之前聊过的有点像。</Text>}
      </React.Fragment>)}
    </ScrollView>
    <View className="flex-row items-center gap-2 px-4 py-2">
      {accountPreview ? <Action id="account-qa-chat-fixture" title="载入测试消息" onPress={() => { if (accountState.status==='idle') setInput(LIVE_RESPONSE_FIXTURE); }} /> : livePreview ? <Action id="live-response-qa-fixture" title="载入测试消息" onPress={() => { if (!liveAttempted.current) setInput(LIVE_RESPONSE_FIXTURE); }} /> : freeformPreview ? null :
      <Pressable accessibilityRole="button" accessibilityLabel="切换虚构聊天示例" onPress={() => setShowSafetyControls(value => !value)} className="items-center justify-center rounded-full border" style={{ width: 36, height: 36, borderColor: '#e2d7cc' }}><Ionicons name="add" size={22} color="#69574b" /></Pressable>}
      <TextInput testID="chat-input" accessibilityLabel={livePreview ? '本次测试消息' : '虚构场景输入'} editable={!livePreview&&!accountPreview} placeholder={livePreview||accountPreview ? '载入固定测试消息' : '写下你想说的'} placeholderTextColor="#76695e" value={input} onChangeText={editInput} className="flex-1 rounded-full border px-4 py-2 text-base" style={{ minHeight: 42, maxHeight: 100, borderColor: '#efe4d9', color: '#30241d' }} />
      <Pressable testID="chat-send" accessibilityRole="button" accessibilityLabel={accountPreview ? '发送测试消息并尝试保存路径' : livePreview ? '发送给百炼' : freeformPreview ? '发送真实 DEV 请求' : '发送本地演示消息'} disabled={accountPreview ? accountState.status!=='idle'||input!==LIVE_RESPONSE_FIXTURE : livePreview ? liveSent || busy || !state.canSend || input !== LIVE_RESPONSE_FIXTURE : freeformPreview ? pairState !== 'active' || busy || !state.canSend || !input.trim() : !patternExample || !input.trim()} onPress={send} className="items-center justify-center rounded-full" style={{ backgroundColor: '#a7461b', width: 44, height: 44, opacity: input.trim() ? 1 : 0.65 }}><Ionicons name="send" size={17} color="#fff" /></Pressable>
    </View>
    <Modal visible={historyOpen} transparent animationType="fade" onRequestClose={() => setHistoryOpen(false)}>
      <View className="mx-auto w-full flex-1 flex-row" style={{ maxWidth: 430 }}>
        <Pressable testID="dev-chat-history-backdrop" accessible={false} onPress={() => setHistoryOpen(false)} style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: 'rgba(48,36,29,0.36)' }} />
        <View testID="dev-chat-history-panel" accessibilityViewIsModal className="h-full border-r px-4 pb-4 pt-6" style={{ width: '84%', maxWidth: 320, backgroundColor: '#faf6f1', borderColor: '#ede3d9' }}>
          <View className="mb-2 flex-row items-center justify-between">
            <Text accessibilityRole="header" className="text-xl font-bold" style={{ color: '#30241d' }}>对话列表</Text>
            <Pressable testID="dev-chat-history-close" accessibilityRole="button" accessibilityLabel="关闭对话列表" onPress={() => setHistoryOpen(false)} className="items-center justify-center rounded-full" style={{ width: 44, height: 44, backgroundColor: '#f0e9e1' }}><Ionicons name="close-outline" size={23} color="#69574b" /></Pressable>
          </View>
          <Pressable testID="dev-new-chat" accessibilityRole="button" accessibilityLabel="新对话" onPress={() => {
            if (freeformPreview) reset(); else { setInput(''); setShowSafetyControls(false); previewHistory?.add('empty'); }
            setHistoryOpen(false);
          }} className="mb-4 flex-row items-center justify-center gap-2 rounded-xl px-3" style={{ minHeight: 46, backgroundColor: '#a7461b' }}>
            <Ionicons name="add" size={21} color="#fff" /><Text className="font-semibold text-white">新对话</Text>
          </Pressable>
          <View className="mb-3 gap-1 border-t pt-3" style={{ borderColor: '#ede3d9' }}>
            <Text testID="dev-chat-history-section-label" accessibilityRole="header" className="font-semibold" style={{ color: '#51433a' }}>聊天记录</Text>
            <Text className="text-xs text-stone-600">虚构对话 · 只在本次预览保留</Text>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
            {(!freeformPreview ? previewHistory?.rows : [])?.map(({ id, title }) => {
              const selected = id === previewHistory?.activeId;
              return <Pressable key={id} testID={`dev-preview-chat-${id}`} accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ selected }} onPress={() => {
                if (!selected) { setInput(''); setShowSafetyControls(false); previewHistory?.select(id); }
                setHistoryOpen(false);
              }} className="flex-row items-center gap-3 rounded-xl border px-3 py-3" style={{ minHeight: 48, backgroundColor: selected ? '#edf0e5' : '#fffcf9', borderColor: selected ? '#ced9c4' : '#efe4d9' }}>
                <Ionicons name="chatbubble-outline" size={17} color={selected ? '#4e673c' : '#69574b'} />
                <Text className="flex-1 text-sm" numberOfLines={1} style={{ color: '#30241d' }}>{title}</Text>
                {selected && <Ionicons name="checkmark" size={17} color="#4e673c" />}
              </Pressable>;
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </View>;
  return <View className={patternExample ? 'mx-auto w-full max-w-lg flex-1 bg-stone-50' : 'flex-1 bg-white dark:bg-gray-900'}>
    <View className="px-4 py-3 border-b border-stone-200 gap-2">
      <View className="flex-row items-center justify-between"><Text className="text-xl font-semibold text-stone-900">EmotionFlow</Text>
        <View className="flex-row gap-2"><Action id="dev-end-chat" title="结束对话" onPress={endChat} />
        <Action id="dev-new-chat" title="新对话" onPress={reset} /></View></View>
      {!patternExample && <Text className="text-xs text-stone-700">小狐狸是 AI 陪伴者，不是人类或治疗师，不提供诊断或治疗。{DEV_REAL_REQUEST_NOTICE} 超限时丢弃最早的完整轮次，单轮超限则不纳入前文。不发送本地模式、练习或路径；请只输入虚构内容。</Text>}
      <Text testID="dev-request-status" accessibilityLiveRegion="polite" className="text-xs text-stone-700">{statusText}</Text>
      {diagnosticAllowed && !busy && !patternExample && <Action id="dev-arm-candidate-diagnostic" title={diagnosticArmed ? '取消本次阶段诊断' : '仅下一次发送开启阶段诊断（只显示阶段，不记录内容）'} onPress={() => setDiagnosticArmed(value => !value)} />}
      {diagnosticAllowed && diagnostic && <View testID="dev-candidate-diagnostic-panel"><Text>本次阶段诊断：服务端 {diagnostic.server}；传输 {diagnostic.transport}；界面 {presentation}。回调接受不代表卡片已可见，仍须实际检查。</Text></View>}
      {showIntro && <Text className="text-sm text-stone-700">聊天不需要逐轮确认；你随时可以直接纠正。想留下这次发现时，可以先编辑，再明确保存到本地；AI 的理解不是诊断或已核实事实。</Text>}
      {(state.emptyFreeTextReply || state.budgetRejectedDraft !== undefined) && <Action id="dev-new-with-draft" title="带草稿开新对话" onPress={openFreshWithDraft} />}
      {state.canRetry && <><Action id="dev-retry" title="重试" onPress={() => {
        if (controller.current?.getSnapshot() !== state) return;
        if (beforeSend && !beforeSend()) { leave(); return; }
        void controller.current.retry();
      }} /><Text className="text-xs text-stone-600">{DEV_REAL_REQUEST_RETRY_NOTICE}</Text></>}
      {busy && <Action id="dev-stop" title="停止等待" onPress={leave} />}
      {!patternExample && <Text className="text-xs text-stone-600">{DEV_REAL_REQUEST_STOP_NOTICE}</Text>}
    </View>
    {state.status !== 'safety' && state.status !== 'failed' && state.status !== 'stopped' && <View className="px-4 py-2 border-b border-stone-200 gap-2">
      <Action id="dev-safety-controls" title="合成安全控制" onPress={() => setShowSafetyControls(value => !value)} />
      {showSafetyControls && <>
        <Text className="text-xs text-stone-600">以下是显式合成控制，不代表自动识别真实风险。</Text>
        {diagnosticAllowed && onExampleChange && state.status === 'idle' && <>
          <Action id="dev-pattern-example-similar" title="模拟聊天：有相似经历" onPress={() => { onExampleChange({ kind: 'similar', followups: [] }); setInput(''); setShowSafetyControls(false); }} />
          <Action id="dev-pattern-example-different" title="模拟聊天：没有相似经历" onPress={() => { onExampleChange({ kind: 'different', followups: [] }); setInput(''); setShowSafetyControls(false); }} />
        </>}
        <Action id="dev-safety-help" title="主动寻求现实帮助（合成）" onPress={() => safety('help')} />
        <Action id="dev-safety-emergency" title="触发已覆盖紧急样例（合成 H01）" onPress={() => safety('emergency')} />
        <Action id="dev-safety-unknown" title="风险或支持范围无法判断（合成 U01）" onPress={() => safety('unknown')} />
      </>}
    </View>}
    {state.status === 'safety' ? <View testID="dev-safety-support" accessibilityLiveRegion="polite" className="flex-1 p-4 gap-3">
      <Text className="text-base font-semibold text-stone-900">固定合成安全支持</Text>
      <Text className="text-sm text-stone-700">以下是显式合成控制，不代表自动识别真实风险。</Text>
      <Text className="text-base text-stone-900">{state.safetySupport}</Text>
      <Text className="text-sm text-stone-700">AI 不能替代紧急或专业支持。地区、语言适用性与现实支持来源尚未核验；不提供当地号码、机构或可达性承诺。</Text>
    </View> : <>
    <MessageListView messages={displayMessages} currentRole={role} setInputText={text => setInput(`虚构场景：${text}`)}
      generatingLabel="正在思考"
      turnStatus={busy ? 'generating' : state.status === 'success' ? 'completed' : 'idle'}
      retryLastMessage={() => undefined} onShowIntro={() => setShowIntro(value => !value)}
      footer={<View className="px-4 pb-4 gap-3">
        {patternExample === 'similar' && <Text testID="pattern-similarity-hint" className="text-sm text-green-800">这段经历和之前聊过的有点像。</Text>}
        {!patternExample && state.status === 'success' && <>
          <Text className="text-sm text-stone-700">可以继续聊或直接纠正，不需要确认这段理解。想留下这次发现时，可先查看并编辑要保存的内容；未点击最终保存前不会写入本地。</Text>
          <Action id="candidate-save-discovery" title="保存这次发现" onPress={openDiscoveryPreview} />
        </>}
        {footer}
      </View>} />
    <MultimodalInputView value={input} onChangeText={editInput} onSend={send}
      disabled={(!patternExample && !state.canSend) || !input.trim()} phase={busy ? 'responding' : state.status === 'success' ? 'done' : 'idle'}
      inputTestID="chat-input" sendTestID="chat-send" inputAccessibilityLabel="虚构场景输入" sendAccessibilityLabel={patternExample ? '发送本地演示消息' : '发送真实 DEV 请求'} />
    </>}
  </View>;
}

