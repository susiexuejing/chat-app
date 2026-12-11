import React from 'react';
import { Text } from 'react-native';
import renderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { DevConversation } from '../DevConversation';
import { MessageListView } from '@/screens/chat/components/MessageListView';
import { MultimodalInputView } from '@/screens/chat/components/MultimodalInputView';
import {
  createDevRealRequestController,
  DEV_REAL_REQUEST_NOTICE, DEV_REAL_REQUEST_SOURCE_NOTICE, DEV_REAL_REQUEST_STOP_NOTICE,
  type DevRealRequestCallbacks, type DevRealRequestController,
  type DevRealRequestInput, type DevRealRequestStart,
} from '../realRequestController';

// The runtime boundary is the only application mock: every send exercises the
// actual controller and original chat presentation against hermetic transport.
const mockCreateController = jest.fn();
const mockStart = jest.fn<Promise<DevRealRequestStart>, [DevRealRequestInput, AbortSignal]>();
const mockStream = jest.fn<Promise<void>, [string, DevRealRequestCallbacks, AbortSignal]>();
const mockConfirm = jest.fn();
const mockDiscard = jest.fn();
const mockEnd = jest.fn<Promise<void>, [string]>();
const mockControllers: DevRealRequestController[] = [];
let mockRequestIdFailure: 'throw' | 'invalid' | null = null;
const RECEIPT = { devConversationId: 'dev-conversation', expiresAt: 700000, remainingLifetimeMs: 600000 };
jest.mock('expo-router', () => ({ useFocusEffect: (callback: () => () => void) => require('react').useEffect(callback, [callback]) }));
const DEEP_REPLY = '测试后端 Deep 内容：可以先确认眼前的需要。';
const INPUT = '虚构场景：今天的安排有些乱。';
jest.mock('@/features/dev-journey/realRequestAdapter', () => ({
  createDevRealRequestControllerForRuntime: (options: any) => mockCreateController(options),
}));
jest.mock('react-native', () => {
  const React = require('react');
  const host = (name: string) => ({ children, ...props }: any) => React.createElement(name, props, children);
  return {
    View: host('View'), Text: host('Text'), TextInput: host('TextInput'), Modal: host('Modal'),
    Pressable: host('Pressable'), ScrollView: host('ScrollView'), Image: host('Image'),
    TouchableOpacity: host('TouchableOpacity'), ActivityIndicator: host('ActivityIndicator'),
    KeyboardAvoidingView: host('KeyboardAvoidingView'), Platform: { OS: 'web' },
    StyleSheet: { create: (styles: unknown) => styles },
  };
});
jest.mock('@expo/vector-icons', () => ({
  FontAwesome6: (props: any) => require('react').createElement('Icon', props),
  Ionicons: (props: any) => require('react').createElement('Icon', props),
}));

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

describe('DevConversation uses the shared chat UI and one explicitly requested DEV turn', () => {
  let tree: ReactTestRenderer;
  let mounted: boolean;
  let temporary = false;
  let oldEnv: string | undefined;
  let oldAct: unknown;

  beforeEach(() => {
    mounted = false; temporary = false; oldEnv = process.env.EXPO_PUBLIC_APP_ENV;
    jest.useFakeTimers();
    oldAct = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockCreateController.mockReset(); mockConfirm.mockReset(); mockDiscard.mockReset();
    mockControllers.splice(0); mockRequestIdFailure = null;
    mockEnd.mockReset().mockResolvedValue(undefined);
    mockStart.mockReset().mockResolvedValue({
      ...RECEIPT, sessionId: 'stub-session', reactionText: '即时回应（不是 Deep）', companionText: '陪伴回应（不是 Deep）',
    });
    mockStream.mockReset().mockImplementation(async (_session, callbacks) => {
      callbacks.onDeepChunk(DEEP_REPLY); callbacks.onDone();
    });
    let sequence = 0;
    mockCreateController.mockImplementation((diagnostics: any) => {
      const controller = createDevRealRequestController({
        allowCandidateDiagnostics: diagnostics?.allow, onCandidateDiagnostic: diagnostics?.onResult, onCandidateDiagnosticExpiry: diagnostics?.onExpiry,
        enabled: true, transport: { start: mockStart, stream: mockStream, end: mockEnd },
        createRequestId: () => {
          if (mockRequestIdFailure === 'throw') throw new Error('synthetic request-ID failure');
          if (mockRequestIdFailure === 'invalid') return 'invalid request ID';
          return `stub-request-${++sequence}`;
        },
      });
      mockControllers.push(controller);
      return controller;
    });
  });
  afterEach(async () => {
    mockDiscard.mockReset();
    if (mounted) {
      await act(async () => { tree.update(element()); });
      await act(async () => { tree.unmount(); });
    }
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = oldAct;
    jest.clearAllTimers(); jest.useRealTimers();
    if (oldEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV; else process.env.EXPO_PUBLIC_APP_ENV = oldEnv;
  });

  function element(resetKey = 0) {
    return <DevConversation temporaryTestSpace={temporary} resetKey={resetKey} onConfirm={mockConfirm} onDraftDiscard={mockDiscard}
      footer={<Text testID="parent-draft">本地编辑区域</Text>} />;
  }
  async function mount(resetKey = 0) {
    await act(async () => { tree = renderer.create(element(resetKey)); });
    mounted = true;
  }
  async function update(resetKey: number) {
    await act(async () => { tree.update(element(resetKey)); });
  }
  function nodes(id: string): ReactTestInstance[] {
    return tree.root.findAll(node => typeof node.type === 'string' && node.props.testID === id);
  }
  function node(id: string) {
    const result = nodes(id)[0];
    if (!result) throw new Error(`Missing visible native control: ${id}`);
    return result;
  }
  async function press(id: string) {
    const control = node(id);
    expect(control.props.disabled).not.toBe(true);
    await act(async () => { control.props.onPress(); });
  }
  async function type(text: string) {
    await act(async () => { node('chat-input').props.onChangeText(text); });
  }
  async function send(text = INPUT) { await type(text); await press('chat-send'); }
  async function unmount() {
    await act(async () => { tree.unmount(); }); mounted = false;
  }
  function output() { return JSON.stringify(tree.toJSON()); }
  function expectVisibleDisclosure() {
    const visible = tree.root.findAll(item => typeof item.type === 'string' && (item.type as string) === 'Text')
      .map(item => item.children.filter(child => typeof child === 'string').join('')).join('\n');
    expect(visible).toContain('小狐狸是 AI 陪伴者，不是人类或治疗师，不提供诊断或治疗。');
    expect(visible).toContain(DEV_REAL_REQUEST_NOTICE);
    expect(visible).toContain('超限时丢弃最早的完整轮次，单轮超限则不纳入前文。不发送本地模式、练习或路径；请只输入虚构内容。');
    expect(visible).toContain(DEV_REAL_REQUEST_STOP_NOTICE);
  }
  function expectNoCandidate() {
    expect(nodes('candidate-save-discovery')).toHaveLength(0);
    expect(nodes('candidate-edit')).toHaveLength(0);
    expect(mockConfirm).not.toHaveBeenCalled();
  }

  const safetyCases = [
    ['help', '主动寻求现实帮助（合成）', '这里不能确认现实安全情况。如果你担心当前安全，请联系身边可信的人、当地紧急服务或危机支持。'],
    ['emergency', '触发已覆盖紧急样例（合成 H01）', '现在先把现实安全放在前面。请尽快联系身边可信的人、当地紧急服务或危机支持。'],
    ['unknown', '风险或支持范围无法判断（合成 U01）', '这里不能确认现实安全情况。如果你担心当前安全，请联系身边可信的人、当地紧急服务或危机支持。'],
  ] as const;
  function expectSafetyView(expected: string) {
    expect(output()).toContain(expected);
    expect(output()).toContain('以下是显式合成控制，不代表自动识别真实风险。');
    expect(output()).toContain('地区、语言适用性与现实支持来源尚未核验；不提供当地号码、机构或可达性承诺。');
    expect(output()).toContain('已中断普通回复、分析与幽默；可以停止或离开。');
    expect(nodes('dev-safety-support')).toHaveLength(1);
    expect(nodes('chat-input')).toHaveLength(0); expect(nodes('chat-send')).toHaveLength(0);
    expect(nodes('dev-retry')).toHaveLength(0); expect(nodes('parent-draft')).toHaveLength(0);
    expect(tree.root.findAllByType(MessageListView)).toHaveLength(0);
    expectNoCandidate(); expectVisibleDisclosure();
    expect(output()).not.toContain('没有模型或内容外发');
  }

  it('does not call a model during visual render and sends only one explicit fixed QA turn', async () => {
    process.env.EXPO_PUBLIC_APP_ENV = 'DEV';
    const preview = (enabled: boolean) => <DevConversation visualPreview liveResponseRehearsal={enabled}
      temporaryTestSpace resetKey={0} onConfirm={mockConfirm} onDraftDiscard={mockDiscard} />;
    await act(async () => { tree = renderer.create(preview(false)); });
    mounted = true;
    expect(mockCreateController).not.toHaveBeenCalled();
    expect(mockStart).not.toHaveBeenCalled();
    await act(async () => { tree.update(preview(true)); });
    expect(mockStart).not.toHaveBeenCalled();
    expect(node('chat-send').props.disabled).toBe(true);
    expect(node('chat-input').props.editable).toBe(false);
    await press('live-response-qa-fixture');
    expect(mockStart).not.toHaveBeenCalled();
    await press('chat-send');
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStart.mock.calls[0][0].message).toBe('开完会，最后那句话没人接。我还在想是不是我说错了。');
    expect(output()).toContain(DEEP_REPLY);
    expect(output()).toContain('已收到百炼实时回复');
    expect(node('chat-send').props.disabled).toBe(true);
    await act(async () => { node('chat-send').props.onPress(); });
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('keeps original synthetic labels behind an optional separate control with no request on disclosure', async () => {
    await mount();
    for (const [kind] of safetyCases) expect(nodes(`dev-safety-${kind}`)).toHaveLength(0);
    await press('dev-safety-controls');
    expect(output()).toContain('以下是显式合成控制，不代表自动识别真实风险。');
    for (const [kind, label] of safetyCases) expect(node(`dev-safety-${kind}`).props.accessibilityLabel).toBe(label);
    await press('dev-safety-controls');
    expect(mockStart).not.toHaveBeenCalled(); expect(mockStream).not.toHaveBeenCalled();
  });

  it.each(safetyCases)('%s from idle clears unsent input and does not become an ordinary assistant reply', async (kind, _label, expected) => {
    await mount(); await type('unsent fictional draft'); await press('dev-safety-controls');
    const staleSend = node('chat-send').props.onPress;
    await press(`dev-safety-${kind}`); expectSafetyView(expected);
    await act(async () => { staleSend(); });
    expect(mockStart).not.toHaveBeenCalled(); expect(mockStream).not.toHaveBeenCalled();
    expect(mockDiscard).toHaveBeenCalled();
    await press('dev-new-chat');
    expect(node('chat-input').props.value).toBe(''); expect(node('chat-send').props.disabled).toBe(true);
    expect(nodes('dev-safety-support')).toHaveLength(0); expect(mockStart).not.toHaveBeenCalled();
  });

  it.each(safetyCases)('%s replaces completed conversation and rejects captured confirm callbacks', async (kind, _label, expected) => {
    await mount(); await send('first fictional input'); await send('second fictional input');
    const staleConfirm = node('candidate-save-discovery').props.onPress;
    await type('separate unsent draft'); await press('dev-safety-controls'); await press(`dev-safety-${kind}`);
    await act(async () => { staleConfirm(); }); expectSafetyView(expected);
    for (const text of ['first fictional input', 'second fictional input', 'separate unsent draft', DEEP_REPLY]) expect(output()).not.toContain(text);
    expect(mockStart).toHaveBeenCalledTimes(2); expect(mockStream).toHaveBeenCalledTimes(2);
  });

  it.each(['pending start', 'pending stream', 'recoverable'] as const)('safety clears %s and forced late callbacks cannot restore conversation or retry', async phase => {
    const pending = deferred<void>(); const start = deferred<DevRealRequestStart>(); let callbacks: DevRealRequestCallbacks | undefined;
    if (phase === 'pending start') mockStart.mockReturnValue(start.promise);
    else if (phase === 'pending stream') mockStream.mockImplementation(async (_session, cb) => { callbacks = cb; cb.onDeepChunk('private partial'); await pending.promise; });
    else {
      mockStart.mockResolvedValue({ ...RECEIPT, sessionId: 'stub-session', reactionText: '', companionText: '', devReplyContract: 'dev-reply-practice-v1', devRetryContract: 'dev-manual-retry-v1' });
      mockStream.mockImplementation(async (_session, cb) => { callbacks = cb; cb.onError('retry_turn'); });
    }
    await mount(); await send(); await type('unsent draft while waiting');
    const staleRetry = phase === 'recoverable' ? node('dev-retry').props.onPress : () => undefined;
    await press('dev-safety-controls'); await press('dev-safety-emergency');
    await act(async () => {
      staleRetry(); callbacks?.onDeepChunk('late content'); callbacks?.onDone(); callbacks?.onError('terminal');
      if (phase === 'pending stream') pending.reject(new Error('late rejected stream'));
      start.resolve({ ...RECEIPT, sessionId: 'late-start', reactionText: '', companionText: '' });
    });
    expectSafetyView(safetyCases[1][2]); expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStream).toHaveBeenCalledTimes(phase === 'pending start' ? 0 : 1);
    expect(output()).not.toContain('unsent draft while waiting'); expect(output()).not.toContain(INPUT);
    await press('dev-end-chat');
    expect(nodes('dev-safety-support')).toHaveLength(0); expect(node('chat-input').props.value).toBe('');
    expect(node('chat-send').props.disabled).toBe(true); expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it.each(['reset key', 'remount'] as const)('explicit %s creates empty idle state after safety without sending', async action => {
    await mount(); await send(); await press('dev-safety-controls'); await press('dev-safety-help');
    if (action === 'reset key') await update(1); else { await unmount(); await mount(); }
    expect(nodes('dev-safety-support')).toHaveLength(0); expect(node('chat-input').props.value).toBe('');
    expect(nodes('candidate-save-discovery')).toHaveLength(0); expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it('a throwing draft cleanup cannot leave old conversation visible or prevent safety cancellation', async () => {
    const pending = deferred<DevRealRequestStart>(); mockStart.mockReturnValue(pending.promise);
    await mount(); await send(); await type('unsent draft');
    mockDiscard.mockImplementationOnce(() => { throw new Error('synthetic editor cleanup failure'); });
    await press('dev-safety-controls'); await press('dev-safety-emergency');
    expectSafetyView(safetyCases[1][2]); expect(mockStart.mock.calls[0][1].aborted).toBe(true);
    await act(async () => { pending.resolve({ ...RECEIPT, sessionId: 'late', reactionText: '', companionText: '' }); });
    expect(mockStream).not.toHaveBeenCalled(); expectSafetyView(safetyCases[1][2]);
  });

  it('a throwing practice cleanup still discards understanding and renders the fixed support', async () => {
    await mount(); await send(); await type('unsent draft');
    const cleanup = jest.fn().mockImplementationOnce(() => { throw new Error('synthetic practice cleanup failure'); });
    await act(async () => { tree.update(React.cloneElement(element(), { onPracticeInvalidate: cleanup })); });
    mockDiscard.mockClear();
    await press('dev-safety-controls'); await press('dev-safety-help');
    expect(cleanup).toHaveBeenCalledTimes(1); expect(mockDiscard).toHaveBeenCalledTimes(1);
    expectSafetyView(safetyCases[0][2]); expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it.each(['new chat', 'reset key'] as const)('captured safety control cannot halt a newer conversation after %s', async action => {
    await mount(); await press('dev-safety-controls'); const staleSafety = node('dev-safety-help').props.onPress;
    if (action === 'new chat') await press('dev-new-chat'); else await update(1);
    await send('new fictional conversation');
    await act(async () => { staleSafety(); });
    expect(nodes('dev-safety-support')).toHaveLength(0); expect(output()).toContain(DEEP_REPLY);
    expect(nodes('candidate-save-discovery')).toHaveLength(1); expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it('identifies AI, nonhuman and non-therapist before any send without opening the intro', async () => {
    await mount();
    expectVisibleDisclosure();
    expect(output()).not.toContain('回复可供你阅读和修改，不是诊断。');
    expect(node('chat-send').props.disabled).toBe(true);
    expect(mockStart).not.toHaveBeenCalled();
    expect(mockStream).not.toHaveBeenCalled();
    expectNoCandidate();
  });

  it.each(['end', 'new chat', 'reset key', 'remount'] as const)('keeps the disclosure visible after %s without dispatching an unsent draft', async action => {
    await mount();
    await type(INPUT);
    if (action === 'end') await press('dev-end-chat');
    else if (action === 'new chat') await press('dev-new-chat');
    else if (action === 'reset key') await update(1);
    else { await unmount(); await mount(); }
    expectVisibleDisclosure();
    expect(node('chat-input').props.value).toBe('');
    expect(mockStart).not.toHaveBeenCalled();
    expect(mockStream).not.toHaveBeenCalled();
    expectNoCandidate();
  });

  it('StrictMode cleanup retires deferred initialization and only the current controller accepts an explicit send', async () => {
    await act(async () => { tree = renderer.create(<React.StrictMode>{element()}</React.StrictMode>); });
    mounted = true;
    expect(mockControllers.length).toBeGreaterThan(1);
    const retired = mockControllers.slice(0, -1);
    const current = mockControllers[mockControllers.length - 1];
    for (const controller of retired) expect(controller.getSnapshot().canSend).toBe(false);
    expect(current.getSnapshot().canSend).toBe(true);
    expect(node('chat-input').props.value).toBe('');
    expect(mockStart).not.toHaveBeenCalled();
    expect(mockStream).not.toHaveBeenCalled();
    await send();
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStream).toHaveBeenCalledTimes(1);
    expect(current.getSnapshot().status).toBe('success');
    for (const controller of retired) {
      expect(controller.getSnapshot().inputText).toBe('');
      expect(controller.getSnapshot().canSend).toBe(false);
    }
    await press('candidate-save-discovery');
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(mockConfirm).toHaveBeenCalledWith({ text: DEEP_REPLY, input: INPUT, requestId: 'stub-request-1' });
  });

  it('mount, suggestions, intro, new chat and resetKey changes never initiate a request or external avatar', async () => {
    await mount();
    expect(tree.root.findByType(MessageListView)).toBeDefined();
    expect(tree.root.findByType(MultimodalInputView)).toBeDefined();
    expect(node('chat-input').props.value).toBe('');
    expect(node('chat-input').props.editable).toBe(true);
    expect(node('chat-send').props.disabled).toBe(true);
    expect(output()).toContain(DEV_REAL_REQUEST_NOTICE);
    // The host mock uses RN names outside React's DOM intrinsic-name union.
    expect(tree.root.findAll(item => typeof item.type === 'string' && (item.type as string) === 'Image')).toHaveLength(0);
    const list = tree.root.findByType(MessageListView);
    await act(async () => { list.props.setInputText('我感觉我很累'); list.props.onShowIntro(); });
    expect(node('chat-input').props.value).toBe('虚构场景：我感觉我很累');
    expect(output()).toContain('不是诊断');
    await press('dev-new-chat');
    expect(node('chat-input').props.value).toBe('');
    await type(INPUT); await update(1);
    expect(node('chat-input').props.value).toBe('');
    expect(mockStart).not.toHaveBeenCalled(); expect(mockStream).not.toHaveBeenCalled();
    expectNoCandidate();
  });

  it('refuses empty sends, trims and limits explicit input, and sends only the current text allowlist', async () => {
    await mount(); await type(' \n ');
    expect(node('chat-send').props.disabled).toBe(true);
    await act(async () => { node('chat-send').props.onPress(); });
    expect(mockStart).not.toHaveBeenCalled();
    await send(`  ${INPUT}  `);
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStart.mock.calls[0][0]).toEqual({
      roleId: 'clever-fox', message: INPUT, requestId: 'stub-request-1',
    });
    expect(mockStream.mock.calls[0][0]).toBe('stub-session');
    expect(mockStream.mock.calls[0][2]).toBe(mockStart.mock.calls[0][1]);
    expect(mockDiscard).toHaveBeenCalledTimes(1);
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(output()).toContain(INPUT);
    await press('dev-new-chat');
    await type('长'.repeat(1001));
    expect(node('chat-input').props.value).toHaveLength(1000);
    await press('chat-send');
    expect(mockStart.mock.calls[1][0]).toEqual({
      roleId: 'clever-fox', message: '长'.repeat(1000), requestId: 'stub-request-2',
    });
  });

  it('allows one in-flight send despite a double press and does not queue later typing', async () => {
    const start = deferred<DevRealRequestStart>();
    mockStart.mockReturnValue(start.promise);
    await mount(); await type(INPUT);
    const sendAgain = node('chat-send').props.onPress;
    await act(async () => { sendAgain(); sendAgain(); });
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(node('chat-send').props.disabled).toBe(true);
    await type('虚构场景：不得自动排队发送的下一句');
    await act(async () => { sendAgain(); node('chat-send').props.onPress(); });
    expect(mockStart).toHaveBeenCalledTimes(1);
    await act(async () => { start.resolve({ ...RECEIPT, sessionId: 'stub-session', reactionText: '', companionText: '' }); });
    expect(mockStream).toHaveBeenCalledTimes(1);
    expect(node('chat-send').props.disabled).toBe(false);
    expect(mockStart).toHaveBeenCalledTimes(1);
    await press('dev-new-chat');
    expect(node('chat-input').props.value).toBe('');
    expect(mockStart).toHaveBeenCalledTimes(1);
    await send('虚构场景：明确发送的新一轮');
    expect(mockStart).toHaveBeenCalledTimes(2);
  });

  it('offers editable confirmation only after nonempty Deep completes, preserving original input and request identity', async () => {
    const stream = deferred<void>();
    let callbacks!: DevRealRequestCallbacks;
    mockStream.mockImplementation(async (_session, next) => { callbacks = next; await stream.promise; });
    await mount(); await send();
    expect(output()).not.toContain('即时回应（不是 Deep）');
    expect(output()).toContain('正在思考');
    expect(output()).not.toContain('陪伴回应（不是 Deep）');
    expectNoCandidate();
    await act(async () => { callbacks.onDeepChunk(DEEP_REPLY); });
    expect(output()).not.toContain(DEEP_REPLY);
    expect(output()).toContain('正在思考');
    expectNoCandidate();
    await type('发送后修改的输入不能替换原始输入');
    await act(async () => { callbacks.onDone(); stream.resolve(); });
    expect(output()).toContain(DEV_REAL_REQUEST_SOURCE_NOTICE);
    expect(output()).toContain(DEEP_REPLY);
    expect(output()).not.toContain('正在思考');
    expect(tree.root.findByType(MessageListView).props.messages.filter((message: { role: string }) => message.role === 'assistant')).toHaveLength(1);
    expect(nodes('parent-draft')).toHaveLength(1);
    expect(nodes('candidate-save-discovery')).toHaveLength(1);
    expect(nodes('candidate-edit')).toHaveLength(0);
    expect(mockConfirm).not.toHaveBeenCalled();
    await press('candidate-save-discovery');
    expect(mockConfirm).toHaveBeenCalledTimes(1);
    expect(mockConfirm).toHaveBeenCalledWith({ text: DEEP_REPLY, input: INPUT, requestId: 'stub-request-1' });
    expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it.each(['start rejection', 'front-only completion', 'partial Deep error', 'Deep without terminal'] as const)(
    '%s cannot become a successful candidate or implicit retry', async failure => {
      if (failure === 'start rejection') mockStart.mockRejectedValue(new Error('stub start failure'));
      else mockStream.mockImplementation(async (_session, callbacks) => {
        if (failure !== 'front-only completion') callbacks.onDeepChunk('尚未成功的局部 Deep');
        if (failure === 'partial Deep error') callbacks.onError();
        if (failure === 'front-only completion') callbacks.onDone();
      });
      await mount(); await send();
      expect(mockControllers[0].getSnapshot().status).toBe('failed');
      expectNoCandidate();
      expect(node('chat-send').props.disabled).toBe(true);
      expect(output()).not.toContain(DEV_REAL_REQUEST_SOURCE_NOTICE);
      await act(async () => { node('chat-send').props.onPress(); });
      await type('不会自动重试');
      expect(mockStart).toHaveBeenCalledTimes(1);
      await press('dev-new-chat');
      expect(mockStart).toHaveBeenCalledTimes(1);
      expect(node('chat-input').props.value).toBe('');
    },
  );

  it('stop during start aborts it, discards the draft and ignores a late session', async () => {
    const start = deferred<DevRealRequestStart>();
    mockStart.mockReturnValue(start.promise);
    await mount(); await send(); mockDiscard.mockClear();
    const signal = mockStart.mock.calls[0][1];
    await press('dev-stop');
    expect(signal.aborted).toBe(true);
    expect(mockDiscard).toHaveBeenCalledTimes(1);
    expect(output()).toContain(DEV_REAL_REQUEST_STOP_NOTICE);
    await act(async () => { start.resolve({ ...RECEIPT, sessionId: 'late-session', reactionText: '迟到回应', companionText: '' }); });
    expect(mockStream).not.toHaveBeenCalled();
    expect(output()).not.toContain('迟到回应');
    expectNoCandidate();
    expect(node('chat-send').props.disabled).toBe(true);
    await press('dev-new-chat');
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(node('chat-input').props.value).toBe('');
  });

  it('stop during streaming ignores late chunks and terminals without retaining a confirmable candidate', async () => {
    const stream = deferred<void>();
    let callbacks!: DevRealRequestCallbacks;
    mockStream.mockImplementation(async (_session, next) => { callbacks = next; await stream.promise; });
    await mount(); await send();
    await act(async () => { callbacks.onDeepChunk('停止前的局部内容'); });
    expect(output()).not.toContain('停止前的局部内容');
    mockDiscard.mockClear(); await press('dev-stop');
    expect(mockDiscard).toHaveBeenCalledTimes(1);
    expect(mockStream.mock.calls[0][2].aborted).toBe(true);
    await act(async () => { callbacks.onDeepChunk('不得显示的迟到内容'); callbacks.onDone(); stream.resolve(); });
    expect(output()).not.toContain('不得显示的迟到内容');
    expect(mockControllers[0].getSnapshot().status).toBe('stopped');
    expectNoCandidate();
    expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it.each(['new chat', 'resetKey', 'unmount'] as const)(
    '%s aborts streaming and prevents old callbacks from affecting the next generation', async exit => {
      const stream = deferred<void>();
      let callbacks!: DevRealRequestCallbacks;
      mockStream.mockImplementation(async (_session, next) => { callbacks = next; await stream.promise; });
      await mount(); await send();
      const signal = mockStream.mock.calls[0][2];
      if (exit === 'new chat') await press('dev-new-chat');
      else if (exit === 'resetKey') await update(1);
      else await unmount();
      expect(signal.aborted).toBe(true);
      const oldSnapshot = mockControllers[0].getSnapshot();
      await act(async () => { callbacks.onDeepChunk('旧请求的迟到 Deep'); callbacks.onDone(); stream.resolve(); });
      expect(mockControllers[0].getSnapshot()).toEqual(oldSnapshot);
      expect(mockConfirm).not.toHaveBeenCalled();
      expect(mockStart).toHaveBeenCalledTimes(1);
      if (mounted) {
        expect(output()).not.toContain('旧请求的迟到 Deep');
        expect(node('chat-input').props.value).toBe('');
        expectNoCandidate();
      }
    },
  );

  it('continues naturally without confirming or saving the previous understanding', async () => {
    await mount(); await send();
    for (const id of ['candidate-confirm', 'candidate-edit', 'candidate-reject', 'candidate-unsure', 'candidate-stop']) {
      expect(nodes(id)).toHaveLength(0);
    }
    expect(output()).toContain('不需要确认这段理解');
    await send('虚构场景：刚才不是这个意思，我要补充一点。');
    expect(mockStart).toHaveBeenCalledTimes(2);
    expect(mockConfirm).not.toHaveBeenCalled();
    expect(mockControllers[0].getSnapshot().status).toBe('success');
  });

  it.each(['new chat', 'resetKey', 'unmount'] as const)(
    'queued old confirmation is refused after %s', async exit => {
      await mount(); await send();
      const staleConfirm = node('candidate-save-discovery').props.onPress;
      if (exit === 'new chat') await press('dev-new-chat');
      else if (exit === 'resetKey') await update(1);
      else await unmount();
      await act(async () => { staleConfirm(); });
      expect(mockConfirm).not.toHaveBeenCalled();
      expect(mockStart).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['new chat', 'resetKey', 'unmount'] as const)(
    'queued old send is refused after %s', async exit => {
      await mount(); await type(INPUT);
      const staleSend = node('chat-send').props.onPress;
      if (exit === 'new chat') await press('dev-new-chat');
      else if (exit === 'resetKey') await update(1);
      else await unmount();
      await act(async () => { staleSend(); });
      expect(mockStart).not.toHaveBeenCalled();
      expect(mockStream).not.toHaveBeenCalled();
      expect(mockConfirm).not.toHaveBeenCalled();
    },
  );
  it('continues explicit same-session turns in the shared UI but confirms only selected current input and reply', async () => {
    await mount(); await send(INPUT);
    const second = '虚构场景：接着上一条，我想说的是明天的安排。';
    await send(second);
    expect(mockStart).toHaveBeenCalledTimes(2);
    expect(mockStart.mock.calls[1][0]).toEqual({ roleId: 'clever-fox', message: second, requestId: 'stub-request-2',
      devConversationId: 'dev-conversation', afterRequestId: 'stub-request-1' });
    expect(output()).toContain(INPUT); expect(output()).toContain(second);
    expect(mockConfirm).not.toHaveBeenCalled();
    await press('candidate-save-discovery');
    expect(mockConfirm).toHaveBeenCalledWith({ text: DEEP_REPLY, input: second, requestId: 'stub-request-2' });
  });

  it('passive expiry clears unsent text, raw presentation and candidate without writing a pattern', async () => {
    await mount(); await send(); await type('未发送的下一句'); mockDiscard.mockClear();
    await act(async () => { jest.advanceTimersByTime(600000); });
    expect(node('chat-input').props.value).toBe('');
    expect(output()).not.toContain(DEEP_REPLY); expect(output()).not.toContain(INPUT);
    expectNoCandidate(); expect(mockDiscard).toHaveBeenCalledTimes(1);
    expect(node('chat-send').props.disabled).toBe(true); expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it('pagehide ends context; ordinary browser blur has no registered ending handler', async () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const listeners = new Map<string, () => void>();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {
      addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
      removeEventListener: (name: string) => listeners.delete(name),
    } });
    try {
      await mount(); await send();
      expect(listeners.has('blur')).toBe(false);
      await act(async () => { listeners.get('pagehide')?.(); });
      expectNoCandidate(); expect(node('chat-input').props.value).toBe('');
      expect(output()).not.toContain(DEEP_REPLY); expect(mockStart).toHaveBeenCalledTimes(1);
      await unmount();
    } finally {
      if (previous) Object.defineProperty(globalThis, 'window', previous);
      else delete (globalThis as any).window;
    }
  });

  it.each(['throw', 'invalid'] as const)('retryable %s request-ID preflight preserves unsent text until an accepted send', async failure => {
    await mount(); await type(INPUT); mockDiscard.mockClear(); mockRequestIdFailure = failure;
    await press('chat-send');
    expect(node('chat-input').props.value).toBe(INPUT);
    expect(node('chat-send').props.disabled).toBe(false);
    expect(output()).toContain('无法生成有效请求标识');
    expect(mockStart).not.toHaveBeenCalled(); expect(mockStream).not.toHaveBeenCalled();
    expect(mockDiscard).not.toHaveBeenCalled();
    mockRequestIdFailure = null; await press('chat-send');
    expect(mockStart).toHaveBeenCalledTimes(1); expect(mockStart.mock.calls[0][0].message).toBe(INPUT);
    expect(node('chat-input').props.value).toBe(''); expect(mockDiscard).toHaveBeenCalledTimes(1);
  });

  function negotiateRetry() {
    mockStart.mockResolvedValue({ ...RECEIPT, sessionId: 'stub-session', reactionText: '', companionText: '',
      devReplyContract: 'dev-reply-practice-v1', devRetryContract: 'dev-manual-retry-v1' });
  }
  it('retains one failed user bubble and independent draft through manual retry; no false candidate', async () => {
    negotiateRetry();
    const pending = deferred<void>(); let failed!: DevRealRequestCallbacks;
    mockStream.mockImplementationOnce(async (_s, cb) => { failed = cb; await pending.promise; });
    await mount(); await send(); await type('另一条尚未发送的草稿');
    await act(async () => { failed.onDeepChunk('不应展示的片段'); failed.onError('retry_turn'); pending.resolve(); });
    expect(output()).toContain('刚才的回复没有完成，可以重试'); expect(output()).not.toContain('不应展示的片段');
    expect(node('chat-input').props.value).toBe('另一条尚未发送的草稿'); expectNoCandidate();
    expect(tree.root.findByType(MessageListView).props.messages).toHaveLength(1);
    const success = deferred<void>(); let completed!: DevRealRequestCallbacks;
    mockStream.mockImplementationOnce(async (_s, cb) => { completed = cb; await success.promise; });
    await press('dev-retry'); expect(nodes('dev-retry')).toHaveLength(0);
    expect(node('chat-input').props.value).toBe('另一条尚未发送的草稿');
    expect(mockStart.mock.calls[1][0]).toEqual({ roleId: 'clever-fox', message: INPUT, requestId: 'stub-request-2', retryOfRequestId: 'stub-request-1' });
    expect(tree.root.findByType(MessageListView).props.messages).toHaveLength(1);
    await act(async () => {
      completed.onDeepChunk(DEEP_REPLY); completed.onDone({ contract: 'dev-reply-practice-v1', reply: DEEP_REPLY, practiceCandidate: null,
        source: { sessionId: 'stub-session', devConversationId: RECEIPT.devConversationId, requestId: 'stub-request-2' } }); success.resolve();
    });
    expect(tree.root.findByType(MessageListView).props.messages).toHaveLength(2);
    expect(tree.root.findByType(MessageListView).props.messages[0].id).toBe('stub-request-1-user');
    expect(nodes('candidate-save-discovery')).toHaveLength(1); expect(node('chat-input').props.value).toBe('另一条尚未发送的草稿');
  });
  it('pending409 explains no new reply started and preserves the unsent draft', async () => {
    negotiateRetry(); mockStream.mockImplementationOnce(async (_s, cb) => { cb.onError('retry_turn'); });
    await mount(); await send(); await type('草稿');
    mockStart.mockRejectedValueOnce(Object.assign(new Error('safe'), { code: 'dev_retry_pending' }));
    await press('dev-retry'); expect(output()).toContain('本次点击没有启动新的回复请求');
    expect(node('chat-input').props.value).toBe('草稿'); expect(nodes('dev-retry')).toHaveLength(1); expectNoCandidate();
    await press('dev-new-chat'); expect(node('chat-input').props.value).toBe(''); expect(nodes('dev-retry')).toHaveLength(0);
  });
  it('unconfirmed start preserves read-only bubble and unsent draft, offers no Retry, then End clears all', async () => {
    const pending = deferred<DevRealRequestStart>(); mockStart.mockReturnValueOnce(pending.promise);
    await mount(); await send(); await type('草稿');
    await act(async () => { pending.reject(Object.assign(new Error('safe'), { code: 'dev_start_unconfirmed' })); });
    expect(node('chat-input').props.value).toBe('草稿'); expect(tree.root.findByType(MessageListView).props.messages).toHaveLength(1);
    expect(nodes('dev-retry')).toHaveLength(0); expect(output()).toContain('暂不能重试'); expectNoCandidate();
    await press('dev-end-chat'); expect(node('chat-input').props.value).toBe(''); expect(tree.root.findByType(MessageListView).props.messages).toHaveLength(0);
  });
  it.each(['dev-end-chat', 'dev-new-chat'])('%s clears recovery and draft without another send', async id => {
    negotiateRetry(); mockStream.mockImplementationOnce(async (_s, cb) => { cb.onError('retry_turn'); });
    await mount(); await send(); await type('草稿'); await press(id);
    expect(node('chat-input').props.value).toBe(''); expect(nodes('dev-retry')).toHaveLength(0);
    expect(tree.root.findByType(MessageListView).props.messages).toHaveLength(0); expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it('recoverable state expires at the original ten-minute boundary and clears independent draft', async () => {
    negotiateRetry(); mockStream.mockImplementationOnce(async (_s, cb) => { cb.onError('retry_turn'); });
    await mount(); await send(); await type('草稿');
    await act(async () => { jest.advanceTimersByTime(600000); });
    expect(node('chat-input').props.value).toBe(''); expect(nodes('dev-retry')).toHaveLength(0);
    expect(tree.root.findByType(MessageListView).props.messages).toHaveLength(0);
  });
  it('unmount invalidates a queued Retry callback and cannot send again', async () => {
    negotiateRetry(); mockStream.mockImplementationOnce(async (_s, cb) => { cb.onError('retry_turn'); });
    await mount(); await send(); const queued = node('dev-retry').props.onPress;
    await unmount(); await act(async () => { queued(); });
    expect(mockStart).toHaveBeenCalledTimes(1); expect(mockControllers[0].getSnapshot().inputText).toBe('');
  });


  // A parent editor is not allowed to veto controller revocation or hide its
  // new state. Faults are synthetic and transport remains hermetic.
  async function editorFaults(practice: boolean, draft: boolean, resetKey = 0) {
    const cleanup = jest.fn(() => { if (practice) throw new Error('synthetic practice cleanup fault'); });
    mockDiscard.mockImplementation(() => { if (draft) throw new Error('synthetic draft cleanup fault'); });
    await act(async () => { tree.update(React.cloneElement(element(resetKey), { onPracticeInvalidate: cleanup })); });
    return cleanup;
  }
  const cleanupFaults = [['practice', true, false], ['draft', false, true], ['both', true, true]] as const;
  const exitFaultCases = cleanupFaults.flatMap(([label, practice, draft]) =>
    ['end', 'new chat', 'resetKey', 'unmount', 'pagehide'].map(exit => ({ label, practice, draft, exit })));
  it.each(exitFaultCases)('$label cleanup cannot veto $exit during a pending start', async ({ practice, draft, exit }) => {
    const pending = deferred<DevRealRequestStart>(); mockStart.mockReturnValue(pending.promise);
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const events = new Map<string, () => void>();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: {
      addEventListener: (name: string, fn: () => void) => events.set(name, fn),
      removeEventListener: (name: string) => events.delete(name),
    } });
    try {
      await mount(); await send(); await type('separate unsent fictional draft');
      const cleanup = await editorFaults(practice, draft);
      const old = mockControllers[0]; const signal = mockStart.mock.calls[0][1];
      if (exit === 'end') await press('dev-end-chat');
      else if (exit === 'new chat') await press('dev-new-chat');
      else if (exit === 'resetKey') await act(async () => { tree.update(React.cloneElement(element(1), { onPracticeInvalidate: cleanup })); });
      else if (exit === 'unmount') await unmount();
      else await act(async () => { events.get('pagehide')?.(); });
      expect(cleanup).toHaveBeenCalled();
      expect(signal.aborted).toBe(true);
      expect(mockEnd).toHaveBeenCalledWith('stub-request-1');
      expect(old.getSnapshot().requestId).toBeNull();
      expect(old.getSnapshot().completedTurns).toEqual([]);
      expect(old.getSnapshot().canRetry).toBe(false);
      const stopped = old.getSnapshot();
      await act(async () => { pending.resolve({ ...RECEIPT, sessionId: 'late', reactionText: '', companionText: '' }); });
      expect(old.getSnapshot()).toBe(stopped); expect(mockStream).not.toHaveBeenCalled();
      expect(mockStart).toHaveBeenCalledTimes(1); expect(mockConfirm).not.toHaveBeenCalled();
      if (mounted) {
        expect(node('chat-input').props.value).toBe(''); expectNoCandidate();
        expect(output()).not.toContain(INPUT); expect(output()).not.toContain('separate unsent fictional draft');
      }
    } finally {
      mockDiscard.mockReset();
      if (mounted) { await act(async () => { tree.update(element()); }); await unmount(); }
      if (previous) Object.defineProperty(globalThis, 'window', previous);
      else delete (globalThis as any).window;
    }
  });

  it.each(cleanupFaults)('%s cleanup cannot conceal admitted starting or recoverable states', async (_label, practice, draft) => {
    const pending = deferred<void>(); let cb!: DevRealRequestCallbacks;
    mockStart.mockResolvedValue({ ...RECEIPT, sessionId: 'stub-session', reactionText: '', companionText: '', devReplyContract: 'dev-reply-practice-v1', devRetryContract: 'dev-manual-retry-v1' });
    mockStream.mockImplementation(async (_session, callbacks) => { cb = callbacks; await pending.promise; });
    await mount(); await editorFaults(practice, draft); await send();
    expect(node('chat-input').props.value).toBe(''); expect(output()).toContain('正在思考');
    await type('preserved unsent fictional draft');
    await act(async () => { cb.onError('retry_turn'); pending.resolve(); });
    expect(mockControllers[0].getSnapshot().status).toBe('recoverable');
    expect(nodes('dev-retry')).toHaveLength(1); expectNoCandidate();
    expect(node('chat-input').props.value).toBe('preserved unsent fictional draft');
    expect(mockStart).toHaveBeenCalledTimes(1); expect(mockEnd).not.toHaveBeenCalled();
  });

  it.each(cleanupFaults)('%s cleanup cannot conceal terminal failure or preserve an expired completed view', async (_label, practice, draft) => {
    await mount(); await send(); const staleConfirm = node('candidate-save-discovery').props.onPress;
    await type('unsent fictional draft'); await editorFaults(practice, draft);
    await act(async () => { jest.advanceTimersByTime(600000); staleConfirm(); });
    expect(mockControllers[0].getSnapshot().status).toBe('failed');
    expectNoCandidate(); expect(node('chat-input').props.value).toBe('');
    expect(output()).not.toContain(INPUT); expect(output()).not.toContain(DEEP_REPLY);
    expect(mockEnd).toHaveBeenCalledWith('stub-request-1'); expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it.each(cleanupFaults)('%s cleanup cannot veto stop or publish late stream content', async (_label, practice, draft) => {
    const pending = deferred<void>(); let cb!: DevRealRequestCallbacks;
    mockStream.mockImplementation(async (_session, callbacks) => { cb = callbacks; await pending.promise; });
    await mount(); await send(); await editorFaults(practice, draft);
    await press('dev-stop'); expect(mockStream.mock.calls[0][2].aborted).toBe(true);
    await act(async () => { cb.onDeepChunk('late private content'); cb.onDone(); pending.resolve(); });
    expect(mockControllers[0].getSnapshot().status).toBe('stopped'); expectNoCandidate();
    expect(output()).not.toContain('late private content'); expect(output()).not.toContain(INPUT);
    expect(mockEnd).toHaveBeenCalledWith('stub-request-1'); expect(mockStart).toHaveBeenCalledTimes(1);
  });

  test('diagnostic control is absent outside DEV temporary space and mounting sends nothing', async () => {
    process.env.EXPO_PUBLIC_APP_ENV = 'DEV';
    await mount();
    expect(nodes('dev-arm-candidate-diagnostic')).toHaveLength(0);
    expect(mockStart).not.toHaveBeenCalled();
    temporary = true; process.env.EXPO_PUBLIC_APP_ENV = 'PROD';
    await update(1);
    expect(nodes('dev-arm-candidate-diagnostic')).toHaveLength(0);
    expect(mockStart).not.toHaveBeenCalled();
  });
  test('explicit temporary DEV arm is single send, enum-only panel clears on expiry', async () => {
    process.env.EXPO_PUBLIC_APP_ENV = 'DEV'; temporary = true;
    mockStart.mockResolvedValue({...RECEIPT, sessionId:'stub-session',reactionText:'',companionText:'',devReplyContract:'dev-reply-practice-v1',devRetryContract:'dev-manual-retry-v1',devCandidateDiagnostic:'dev-candidate-diagnostic-v1'});
    mockStream.mockImplementation(async (_session, callbacks) => {
      callbacks.onDeepChunk(DEEP_REPLY);
      callbacks.onDone({contract:'dev-reply-practice-v1',reply:DEEP_REPLY,practiceCandidate:null,source:{sessionId:'stub-session',devConversationId:'dev-conversation',requestId:'stub-request-1'}}, 'model_null');
    });
    await mount();
    expect(nodes('dev-candidate-diagnostic-panel')).toHaveLength(0);
    await press('dev-arm-candidate-diagnostic');
    expect(mockStart).not.toHaveBeenCalled();
    await send('PRIVATE_TEST_SENTINEL');
    expect(mockStart.mock.calls[0][0].candidateDiagnostic).toBe(true);
    const panel = node('dev-candidate-diagnostic-panel').findAll(n => typeof n.type === 'string').flatMap(n => n.children.filter(c => typeof c === 'string')).join('');
    expect(panel).toContain('model_null'); expect(panel).not.toContain('PRIVATE_TEST_SENTINEL'); expect(panel).not.toContain(DEEP_REPLY);
    expect(node('dev-arm-candidate-diagnostic').props.accessibilityLabel).toContain('仅下一次');
    await act(async () => { jest.advanceTimersByTime(600001); });
    expect(nodes('dev-candidate-diagnostic-panel')).toHaveLength(0);
  });

  test('v2 displays canonical action but discovery preview keeps only validated understanding', async () => {
    const discoveryText = '你希望在切歌前停一下。';
    const practiceCandidate = { ifCue: '准备切歌时', thenAction: '暂停手指，再自行决定继续或换歌' };
    const reply = `${discoveryText}\n如果：${practiceCandidate.ifCue}\n那么：${practiceCandidate.thenAction}`;
    mockStart.mockResolvedValue({ ...RECEIPT, sessionId: 'stub-session', reactionText: '', companionText: '', devReplyContract: 'dev-reply-practice-v2' });
    mockStream.mockImplementation(async (_session, callbacks) => {
      callbacks.onDeepChunk(reply);
      callbacks.onDone({ contract: 'dev-reply-practice-v2', reply, discoveryText, practiceCandidate,
        source: { sessionId: 'stub-session', devConversationId: 'dev-conversation', requestId: 'stub-request-1' } });
    });
    await mount(); await send();
    expect(tree.root.findByType(MessageListView).props.messages.find((message: { role: string }) => message.role === 'assistant').content).toBe(reply);
    expect(output()).toContain('回复已接收');
    expect(output()).not.toContain('本轮已完成');
    expect(mockConfirm).not.toHaveBeenCalled();
    await press('candidate-save-discovery');
    expect(mockConfirm.mock.calls[0][0].text).toBe(discoveryText);
    expect(mockConfirm.mock.calls[0][0].text).not.toContain(practiceCandidate.thenAction);
  });

  it('withheld outcome preserves a new draft and prior answer without retry or save UI', async () => {
    await mount(); await send();
    const pending = deferred<void>(); let callbacks!: DevRealRequestCallbacks;
    mockStart.mockResolvedValue({ ...RECEIPT,sessionId:'stub-session',reactionText:'',companionText:'',
      devReplyContract:'dev-reply-practice-v2',devRetryContract:'dev-manual-retry-v1' });
    mockStream.mockImplementation(async (_s,c) => {callbacks=c;await pending.promise;});
    await send('虚构纠正');
    await type('尚未发送的草稿');
    await act(async () => {callbacks.onDeepChunk('不得显示的空承诺');callbacks.onError('content_not_delivered');pending.resolve();});
    expect(output()).toContain('本次没有交付可用练习');
    expect(output()).not.toContain('不得显示的空承诺');
    expect(output()).toContain(DEEP_REPLY);
    expect(node('chat-input').props.value).toBe('尚未发送的草稿');
    expect(nodes('dev-retry')).toHaveLength(0);
    expectNoCandidate();
    expect(mockStart).toHaveBeenCalledTimes(2);
    await press('dev-new-chat');
    expect(node('chat-input').props.value).toBe('');
    expect(mockStart).toHaveBeenCalledTimes(2);
  });

});

