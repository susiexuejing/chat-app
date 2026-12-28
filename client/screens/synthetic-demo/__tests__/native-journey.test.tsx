import React from 'react';
import renderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import SyntheticDemoScreen from '../index';
import { AccountFreeformPanel } from '@/features/account-freeform-candidate/AccountFreeformPanel';
import DemoEntry from '@/features/synthetic-demo/DemoEntry';
import { createDemoRepository, DEMO_NUMBER, STORAGE_KEY, type Snapshot, type PatternState } from '@/features/synthetic-demo/repository';

import {
  createDevRealRequestController,
  type DevRealRequestCallbacks, type DevRealRequestInput, type DevRealRequestStart,
} from '@/features/dev-journey/realRequestController';

const mockReplace = jest.fn();
const mockCreateController = jest.fn();
const mockStart = jest.fn<Promise<DevRealRequestStart>, [DevRealRequestInput, AbortSignal]>();
const mockEnd = jest.fn();
const mockStream = jest.fn<Promise<void>, [string, DevRealRequestCallbacks, AbortSignal]>();
const DEEP_REPLY = '这是测试传输返回的 Deep：先确认自己的需要，再选择下一步。';
const CURRENT_INPUT = '虚构场景：我准备先停下来想一想。';
jest.mock('@/features/dev-journey/realRequestAdapter', () => ({
  createDevRealRequestControllerForRuntime: () => mockCreateController(),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }), useFocusEffect: (callback: () => () => void) => require('react').useEffect(callback, [callback]) }));

// Render the actual screen, controller and shared chat views; stub only platform hosts and transport.
// No live ChatProvider, auth helper, history, recording, external images or APIs are mounted.
// Unlike a plain Modal host mock, this respects visibility for user-facing assertions.
jest.mock('react-native', () => {
  const React = require('react');
  const host = (name: string) => ({ children, ...props }: any) => React.createElement(name, props, children);
  return {
    Platform: { OS: 'web' }, View: host('View'), Text: host('Text'),
    TextInput: host('TextInput'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
    Image: host('Image'), ActivityIndicator: host('ActivityIndicator'),
    TouchableOpacity: host('TouchableOpacity'), KeyboardAvoidingView: host('KeyboardAvoidingView'),
    StyleSheet: { create: (styles: unknown) => styles },
    Modal: ({ visible, children, ...props }: any) => visible ? React.createElement('Modal', props, children) : null,
  };
});
jest.mock('@expo/vector-icons', () => ({
  FontAwesome6: (props: any) => require('react').createElement('Icon', props),
  Ionicons: (props: any) => require('react').createElement('Icon', props),
}));
jest.mock('@/components/Screen', () => ({
  Screen: ({ children }: any) => require('react').createElement('Screen', null, children),
}));

describe('EF-385 native journey with the real controller, views and local repository', () => {
  let tree: ReactTestRenderer;
  let mounted: boolean;
  let values: Map<string, string>;
  let assignLocation: jest.Mock;
  let failWrites: boolean;
  let failRequestId: boolean;
  let storage: { getItem: jest.Mock; setItem: jest.Mock };
  let listeners: Map<string, (event: any) => void>;
  let oldWindow: PropertyDescriptor | undefined;
  let oldAct: unknown;

  beforeEach(() => {
    mounted = false;
    jest.useFakeTimers();
    mockReplace.mockClear();
    mockCreateController.mockReset(); mockEnd.mockReset().mockResolvedValue(undefined); failRequestId = false;
    mockStart.mockReset().mockResolvedValue({
      devConversationId: 'dev-conversation', expiresAt: 700000, remainingLifetimeMs: 600000, sessionId: 'stub-session', reactionText: '前层即时回应', companionText: '前层陪伴回应',
    });
    mockStream.mockReset().mockImplementation(async (_session, callbacks) => {
      callbacks.onDeepChunk(DEEP_REPLY); callbacks.onDone();
    });
    let requestSequence = 0;
    mockCreateController.mockImplementation(() => createDevRealRequestController({
      enabled: true, transport: { start: mockStart, stream: mockStream, end: mockEnd },
      createRequestId: () => {
        if (failRequestId) throw new Error('synthetic request-ID failure');
        return `stub-request-${++requestSequence}`;
      },
    }));
    values = new Map();
    failWrites = false;
    storage = {
      getItem: jest.fn((key: string) => values.get(key) ?? null),
      setItem: jest.fn((key: string, value: string) => {
        if (failWrites) throw new Error('Injected storage write failure');
        values.set(key, value);
      }),
    };
    oldWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    listeners = new Map();
    assignLocation = jest.fn();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage, location: { assign: assignLocation },
      addEventListener: (name: string, fn: (event: any) => void) => listeners.set(name, fn),
      removeEventListener: (name: string) => listeners.delete(name),
    } });
    oldAct = (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  });
  afterEach(async () => {
    if (mounted) await act(async () => { tree.unmount(); });
    if (oldWindow) Object.defineProperty(globalThis, 'window', oldWindow);
    else delete (globalThis as any).window;
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = oldAct;
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  async function mount(screen: React.ReactElement = <SyntheticDemoScreen />) {
    await act(async () => { tree = renderer.create(screen); });
    mounted = true;
  }
  // Filtering host nodes avoids matching both Button/Field and their rendered controls.
  function nodes(id: string): ReactTestInstance[] {
    return tree.root.findAll(node => typeof node.type === 'string' && node.props.testID === id);
  }
  function node(id: string, index = 0) {
    const result = nodes(id)[index];
    if (!result) throw new Error(`Missing visible native control: ${id}[${index}]`);
    return result;
  }
  async function press(id: string, index = 0) {
    const control = node(id, index);
    expect(control.props.disabled).not.toBe(true);
    await act(async () => { control.props.onPress(); });
  }
  async function type(id: string, text: string) {
    await act(async () => { node(id).props.onChangeText(text); });
  }
  function output() { return JSON.stringify(tree.toJSON()); }
  function saved(): Snapshot { return JSON.parse(values.get(STORAGE_KEY)!); }
  async function login() {
    await press('get-code');
    const displayed = node('displayed-code').children.join('');
    const code = displayed.match(/\d{6}/)?.[0];
    expect(code).toBeDefined();
    await type('code', code!);
    await press('login');
  }
  async function send(text = CURRENT_INPUT) {
    await type('chat-input', text); await press('chat-send');
  }
  it('keeps guest private surfaces empty and gates the first chat on a verified account session', async () => {
    const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const oldEnv = process.env.EXPO_PUBLIC_APP_ENV;
    const guest = { status: 401, json: async () => ({ status:'login-required' }) };
    const nameA='逗号鱼 · F-A1B2C3D4';
    const nameB='逗号鱼 · F-BA987654';
    const signedIn = { status: 200, json: async () => ({ status:'signed-in',displayName:nameA }) };
    const differentAccount = { status: 200, json: async () => ({ status:'signed-in',displayName:nameB }) };
    let account = guest;
    const recent = { conversation:'20000000-0000-4000-8000-000000000001', title:'仅供测试的最近对话', updatedAt:'2026-12-28T01:30:00.000000Z' };
    let latest: 'empty' | 'failure' | 'ready' = 'failure';
    const historyPath = '/ceshi/api/auth/v1/chat-path/turn';
    const request = jest.fn().mockImplementation(async (path: string, args?: RequestInit) => {
      if (path === '/ceshi/api/auth/v1/session') return account;
      if (path === historyPath && JSON.parse(String(args?.body)).operation === 'latest') {
        return latest === 'failure' ? {status:503,ok:false} : {
          status:200, ok:true, json:async () => ({status:'latest',thread:latest==='ready' ? recent : null}),
        };
      }
      if (path === '/ceshi/api/auth/v1/logout') {
        account=guest;
        return { status:200, ok:true, json: async () => ({ status:'signed-out' }) };
      }
      throw new Error('Unexpected product API: ' + path);
    });
    Object.assign(window.location, { origin: 'https://dev.douhaoyu.cn' });
    Object.assign(window, { fetch:request, crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000001'} });
    Object.defineProperty(globalThis, 'document', {configurable:true,value: {
      hidden:false, addEventListener:jest.fn(), removeEventListener:jest.fn(),
    }});
    process.env.EXPO_PUBLIC_APP_ENV = 'DEV';
    try {
      await mount(<SyntheticDemoScreen visualOnly productChat />);
      expect(output()).toContain('DOUHAOYUY');
      expect(nodes('product-login')).toHaveLength(1);
      expect(nodes('account-freeform-input')).toHaveLength(0);
      expect(nodes('dev-chat-history')).toHaveLength(0);
      await press('nav-me');
      expect(nodes('visual-open-existing-login')).toHaveLength(1);
      await press('mode-open');
      expect(output()).toContain('先去登录／注册，然后才能看到你的模式。');
      await press('account-qa-patterns-back');
      await press('nav-chat');
      account=signedIn;
      await act(async () => { listeners.get('pageshow')?.({persisted:true}); });
      expect(nodes('product-start-chat')).toHaveLength(0);
      expect(nodes('product-retry-history')).toHaveLength(1);
      latest='empty';
      await press('product-retry-history');
      expect(nodes('product-start-chat')).toHaveLength(1);
      expect(nodes('account-freeform-input')).toHaveLength(0);
      await press('nav-me');
      expect(nodes('product-account-info')).toHaveLength(1);
      expect(output()).toContain(nameA);
      expect(output()).not.toContain(nameB);
      expect(nodes('visual-open-existing-login')).toHaveLength(0);
      await press('product-logout');
      expect(nodes('product-login')).toHaveLength(1);
      expect(nodes('account-freeform-input')).toHaveLength(0);
      expect(request.mock.calls.map(([path])=>path)).toEqual([
        '/ceshi/api/auth/v1/session', '/ceshi/api/auth/v1/session', historyPath, historyPath, '/ceshi/api/auth/v1/logout',
      ]);
      expect(output()).not.toContain(nameA);
      // Verified signed-in account with stored history bypasses the welcome/Start screen.
      account=differentAccount;
      latest='ready';
      await act(async () => { listeners.get('pageshow')?.({persisted:true}); });
      expect(nodes('product-start-chat')).toHaveLength(0);
      // The account-owned thread target is handed to the chat panel, which owns transcript/resume.
      expect(tree.root.findByType(AccountFreeformPanel).props.initialConversation).toBe(recent.conversation);
      await press('nav-me');
      expect(output()).toContain(nameB);
      expect(output()).not.toContain(nameA);
      await press('nav-chat');
      account=guest;
      await act(async () => { listeners.get('pageshow')?.({persisted:true}); });
      expect(nodes('product-login')).toHaveLength(1);
      expect(nodes('account-freeform-panel')).toHaveLength(0);
      expect(output()).not.toContain(nameB);
      await act(async () => tree.unmount());
      mounted=false;
    } finally {
      if (oldEnv === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
      else process.env.EXPO_PUBLIC_APP_ENV = oldEnv;
      if (oldDocument) Object.defineProperty(globalThis, 'document', oldDocument);
      else Reflect.deleteProperty(globalThis, 'document');
    }
  });
  it('opens the five-screen visual preview from the ordinary site without touching browser data or real transport', async () => {
    await mount();
    await login();
    const before = new Map(values);
    mockStart.mockClear();
    mockCreateController.mockClear();
    await press('open-visual-demo');
    expect(nodes('visual-demo')).toHaveLength(1);
    expect(nodes('pattern-similarity-hint')).toHaveLength(1);
    expect(mockCreateController).not.toHaveBeenCalled();
    expect(node('chat-send').props.accessibilityLabel).toBe('发送本地演示消息');
    await send('虚构补充，仍留在预览中。');
    expect(output().indexOf('这段经历和之前聊过的有点像。')).toBeLessThan(output().indexOf('仍留在预览中'));
    await press('nav-me');
    expect(output()).toContain('登录 / 注册');
    expect(node('visual-open-existing-login').props.accessibilityRole).toBe('link');
    await press('visual-open-existing-login');
    expect(assignLocation).toHaveBeenCalledTimes(1);
    expect(assignLocation).toHaveBeenCalledWith('/ceshi/login/?entry=chat');
    await press('mode-open');
    expect(nodes('nav-chat')).toHaveLength(0);
    expect(output()).toContain('条路径记录');
    const sample = tree.root.findAll(child => typeof child.type === 'string' && child.props.accessibilityLabel === '查看模式：没人接话时，容易先怪自己');
    expect(sample).toHaveLength(1);
    await press(sample[0].props.testID);
    await press('path-open-evt-1');
    expect(nodes('path-record-detail')).toHaveLength(1);
    expect(output()).toContain('可能的关联');
    expect(nodes('nav-chat')).toHaveLength(0);
    await press('path-entry-back'); await press('pattern-back'); await press('patterns-back');
    await press('nav-chat');
    expect(output()).toContain('仍留在预览中');
    await press('dev-chat-history');
    expect(nodes('dev-chat-history-panel')).toHaveLength(1);
    expect(node('dev-preview-chat-1').props.accessibilityState.selected).toBe(true);
    await press('dev-chat-history-close');
    expect(nodes('dev-chat-history-panel')).toHaveLength(0);
    await press('dev-chat-history');
    await press('dev-chat-history-backdrop');
    expect(nodes('dev-chat-history-panel')).toHaveLength(0);
    await press('dev-chat-history');
    await press('dev-preview-chat-0');
    expect(output()).toContain('今天下楼散了会儿步。');
    expect(nodes('pattern-similarity-hint')).toHaveLength(0);
    expect(nodes('dev-new-chat')).toHaveLength(0);
    await press('dev-chat-history');
    expect(output().indexOf('dev-new-chat')).toBeLessThan(output().indexOf('dev-chat-history-section-label'));
    expect(node('dev-chat-history-section-label').children.join('')).toBe('聊天记录');
    await press('dev-new-chat');
    expect(nodes('dev-chat-history-panel')).toHaveLength(0);
    expect(output()).not.toContain('仍留在预览中');
    expect(output()).toContain('这是一个新对话');
    await send('换个话题：我明天想去买一盆薄荷。');
    await press('dev-chat-history');
    expect(node('dev-preview-chat-2').props.accessibilityState.selected).toBe(true);
    await press('dev-preview-chat-1');
    expect(output()).toContain('仍留在预览中');
    expect(output()).not.toContain('买一盆薄荷');
    await press('dev-chat-history');
    await press('dev-preview-chat-2');
    expect(output()).toContain('买一盆薄荷');
    expect(output()).not.toContain('仍留在预览中');
    expect(node('chat-send').props.accessibilityLabel).toBe('发送本地演示消息');
    await press('close-visual-demo');
    expect(nodes('visual-demo')).toHaveLength(0);
    expect(output()).not.toContain('仍留在预览中');
    expect(values).toEqual(before);
    expect(mockStart).not.toHaveBeenCalled();
  });
  it.each(['', '?preview=chat', '?view=old'])('opens the only public DEV demo interface for query %s', async (search) => {
    const previous = process.env.EXPO_PUBLIC_APP_ENV;
    process.env.EXPO_PUBLIC_APP_ENV = 'DEV';
    try {
      const replaceState = jest.fn();
      Object.assign(window.location, { search });
      Object.assign(window, { history: { state: null, replaceState } });
      await mount(<DemoEntry />);
      expect(nodes('visual-demo')).toHaveLength(1);
      expect(nodes('chat-input')).toHaveLength(1);
      for (const hidden of ['open-visual-demo', 'close-visual-demo', 'return-live-chat', 'switch-space', 'visual-preview-banner']) {
        expect(nodes(hidden)).toHaveLength(0);
      }
      expect(output()).not.toContain('DEV · 纯本地虚构示例');
      expect(mockCreateController).not.toHaveBeenCalled();
      expect(storage.getItem).not.toHaveBeenCalled();
      expect(storage.setItem).not.toHaveBeenCalled();
      if (search === '?preview=chat') expect(replaceState).toHaveBeenCalledWith(null, '', '/demo');
      await press('nav-me');
      await press('visual-open-existing-login');
      expect(assignLocation).toHaveBeenCalledWith('/ceshi/login/?entry=chat');
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
      else process.env.EXPO_PUBLIC_APP_ENV = previous;
    }
  });
  it('keeps the public demo closed outside DEV', async () => {
    const previous = process.env.EXPO_PUBLIC_APP_ENV;
    process.env.EXPO_PUBLIC_APP_ENV = 'PROD';
    try {
      await mount(<DemoEntry />);
      expect(nodes('visual-demo')).toHaveLength(0);
      expect(output()).toContain('体验流程仅在 DEV 环境开放');
      expect(mockCreateController).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
      else process.env.EXPO_PUBLIC_APP_ENV = previous;
    }
  });
  it('opens the local-only chat return URL without attaching a real account', async () => {
    const replaceState = jest.fn();
    Object.assign(window.location, { search: '?preview=chat' });
    Object.assign(window, { history: { state: null, replaceState } });
    await mount();
    expect(replaceState).toHaveBeenCalledWith(null, '', '/demo');
    expect(nodes('visual-demo')).toHaveLength(1);
    expect(nodes('pattern-similarity-hint')).toHaveLength(1);
    expect(mockCreateController).not.toHaveBeenCalled();
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });
  it('keeps the simulated pattern conversation when returning from My Patterns without starting transport', async () => {
    const previous = process.env.EXPO_PUBLIC_APP_ENV;
    process.env.EXPO_PUBLIC_APP_ENV = 'DEV';
    try {
      await mount();
      await press('switch-space');
      await login();
      await press('nav-chat');
      await press('dev-safety-controls');
      await press('dev-pattern-example-similar');
      expect(nodes('pattern-similarity-hint')).toHaveLength(1);
      expect(nodes('candidate-save-discovery')).toHaveLength(0);
      await send('虚构补充：我想继续说。');
      await press('nav-me');
      await press('mode-open');
      expect(nodes('patterns-list')).toHaveLength(1);
      await press('load-path-examples');
      expect(output()).toContain('忙起来时，容易忽略自己的感受');
      const firstPattern = tree.root.findAll(child => typeof child.type === 'string' && String(child.props.testID ?? '').startsWith('pattern-open-'))[0];
      await press(firstPattern.props.testID);
      await press('path-open-evt-1');
      expect(nodes('path-record-detail')).toHaveLength(1);
      expect(nodes('path-entry-evt-1')).toHaveLength(1);
      expect(nodes('path-entry-evt-2')).toHaveLength(0);
      await press('path-remove'); await press('path-remove-confirm');
      expect(output()).toContain('已解除关联');
      await press('path-entry-back');
      expect(nodes('path-open-evt-1')).toHaveLength(0);
      expect(nodes('path-open-evt-2')).toHaveLength(1);
      expect(nodes('nav-chat')).toHaveLength(0);
      await press('pattern-back');
      await press('patterns-back');
      await press('nav-chat');
      expect(nodes('pattern-similarity-hint')).toHaveLength(1);
      expect(output()).toContain('虚构补充：我想继续说。');
      await press('dev-safety-controls');
      await press('dev-pattern-example-different');
      expect(nodes('pattern-similarity-hint')).toHaveLength(0);
      expect(output()).not.toContain('虚构补充：我想继续说。');
      await press('dev-new-chat');
      expect(output()).not.toContain('今天下楼散了会儿步。');
      expect(mockStart).not.toHaveBeenCalled();
      expect(mockStream).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
      else process.env.EXPO_PUBLIC_APP_ENV = previous;
    }
  });

  // These transport regressions deliberately create one pattern; multi-pattern routing is
  // exercised independently in multi-pattern-navigation.test.tsx. Never project a v2
  // aggregate into the removed v1 shape or silently pick a pattern in application code.
  function onlyPattern(snapshot: Snapshot = saved()): PatternState {
    expect(snapshot.patterns).toHaveLength(1);
    return snapshot.patterns[0];
  }
  async function confirm() {
    await press('nav-chat'); await send(); await press('candidate-save-discovery');
    await press('candidate-new-choice'); await press('candidate-save');
  }
  async function mode() {
    await press('nav-me'); await press('mode-open');
    await press(`pattern-open-${onlyPattern().pattern.patternId}`);
  }
  async function practice() { await mode(); await press('practice-open'); }
  async function setupPractice() {
    await mount(); await login(); await confirm(); await practice();
    await press('practice-edit');
    expect(node('practice-cue').props.value).toBe('');
    expect(node('practice-action').props.value).toBe('');
    await type('practice-cue', '虚构线索'); await type('practice-action', '停十秒');
    await press('practice-save'); await press('practice-activate');
  }
  async function recordOther() {
    await press('record-open'); await press('record-occurred-yes'); await press('record-action-other');
    await press('record-feeling-not_recorded'); await type('record-note', '虚构记录');
  }
  function seedSyntheticJourney() {
    const repository = createDemoRepository(storage);
    const accountId = repository.login(repository.requestCode(DEMO_NUMBER)).accountId!;
    const patternId = repository.createPattern(accountId, '原有的合成理解').patterns[0].pattern.patternId;
    repository.savePractice(accountId, patternId, { ifCue: '旧线索', thenAction: '旧动作' }, 0);
    const practice = repository.activatePractice(accountId, patternId, 1).patterns[0].practice!;
    repository.saveRecord(accountId, patternId,
      { occurred: true, action: 'agreed', feeling: 'helped', note: '旧记录' }, practice.version, 'synthetic-record');
    return saved();
  }

  it('mount, login, navigation, new chat, logout and refresh never start a request', async () => {
    await mount();
    expect(storage.setItem).not.toHaveBeenCalled();
    await press('nav-me'); await press('nav-chat'); await login();
    expect(node('chat-input').props.value).toBe('');
    expect(node('chat-send').props.disabled).toBe(true);
    await type('chat-input', CURRENT_INPUT);
    await press('dev-new-chat');
    expect(node('chat-input').props.value).toBe('');
    await press('nav-me'); await press('nav-chat');
    await act(async () => { tree.unmount(); }); mounted = false;
    await mount();
    expect(node('chat-input').props.value).toBe('');
    await press('nav-me'); await press('logout'); await login();
    expect(mockStart).not.toHaveBeenCalled();
    expect(mockStream).not.toHaveBeenCalled();
    // The host mock uses RN names outside React's DOM intrinsic-name union.
    expect(tree.root.findAll(node => typeof node.type === 'string' && (node.type as string) === 'Image')).toHaveLength(0);
  });

  it('keeps Deep volatile until an edited local confirmation saves it once with request provenance', async () => {
    await mount(); await login();
    const before = values.get(STORAGE_KEY); storage.setItem.mockClear();
    await send(`  ${CURRENT_INPUT}  `);
    expect(mockStart).toHaveBeenCalledTimes(1);
    expect(mockStart.mock.calls[0][0]).toEqual({
      roleId: 'clever-fox', message: CURRENT_INPUT, requestId: 'stub-request-1',
    });
    expect(values.get(STORAGE_KEY)).toBe(before);
    expect(saved().patterns).toEqual([]);
    await press('candidate-save-discovery');
    expect(node('candidate-text').props.value).toBe(DEEP_REPLY);
    expect(nodes('candidate-correction-choice')).toHaveLength(0);
    expect(node('candidate-save').props.disabled).toBe(true);
    await press('candidate-new-choice');
    expect(node('candidate-save').props.disabled).toBe(false);
    await type('candidate-text', '这是我编辑后愿意保留的理解。');
    expect(storage.setItem).not.toHaveBeenCalled();
    const save = node('candidate-save').props.onPress;
    await act(async () => { save(); save(); });
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(onlyPattern().pattern).toMatchObject({
      currentUnderstanding: '这是我编辑后愿意保留的理解。', decision: 'candidate',
      demoSource: 'dev-api-test', origin: { input: CURRENT_INPUT, requestId: 'stub-request-1' },
    });
    expect(onlyPattern().path).toHaveLength(1);
    expect(onlyPattern().path[0]).toMatchObject({ demoSource: 'dev-api-test', userConfirmed: true });
    expect(onlyPattern().path[0].fact).toContain(CURRENT_INPUT);
    expect(onlyPattern().path[0].source).toContain('未核验');
    expect(onlyPattern().practice).toBeNull();
    expect(onlyPattern().records).toEqual([]);
    expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it('saving a discovery leaves experience judgment unselected in the real editor', async () => {
    await mount(); await login(); await confirm(); await mode();
    expect(output()).toContain('未判断'); expect(output()).toContain('DEV 回复 · 用户保存');
    expect(output()).not.toContain('DEV 回复 · 用户确认');
    await press('pattern-edit');
    for (const choice of ['confirmed','rejected','uncertain']) expect(node(`pattern-decision-${choice}`).props.accessibilityState.checked).toBe(false);
    await type('pattern-name', '仅改名字'); await press('pattern-save');
    expect(onlyPattern().pattern.decision).toBe('candidate');
    await press('pattern-edit'); await press('pattern-decision-confirmed'); await press('pattern-save');
    expect(onlyPattern().pattern.decision).toBe('confirmed');
  });

  it('editing saved understanding cannot carry an old or prematurely selected endorsement to new text', async () => {
    await mount(); await login(); await confirm(); await mode();
    await press('pattern-edit'); await press('pattern-decision-confirmed'); await press('pattern-save');
    await press('pattern-edit');
    await type('pattern-name', '名称编辑不撤销认可');
    await type('pattern-understanding', node('pattern-understanding').props.value);
    expect(node('pattern-decision-confirmed').props.accessibilityState.checked).toBe(true);
    await type('pattern-understanding', '改变后的理解');
    expect(node('pattern-decision-confirmed').props.accessibilityState.checked).toBe(false);
    await press('pattern-save'); expect(onlyPattern().pattern.decision).toBe('candidate');
    await press('pattern-edit'); await press('pattern-decision-confirmed');
    await type('pattern-understanding', '选择判断之后又改的理解');
    expect(node('pattern-decision-confirmed').props.accessibilityState.checked).toBe(false);
    await press('pattern-save'); expect(onlyPattern().pattern.decision).toBe('candidate');
    await press('pattern-edit'); await type('pattern-understanding', '先改文字再明确认可');
    await press('pattern-decision-confirmed'); await press('pattern-save');
    expect(onlyPattern().pattern.decision).toBe('confirmed');
  });

  it('shows thinking until the full reply completes, then saves that exact understanding only by explicit choice through practice and record', async () => {
    const answer = '今天拍摄花草，明天整理照片，这是你说出的安排。两件事情分别对应不同的时间。';
    let callbacks!: DevRealRequestCallbacks;
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    mockStream.mockImplementation(async (_session, next) => { callbacks = next; await pending; });
    await mount(); await login();
    const before = values.get(STORAGE_KEY); storage.setItem.mockClear();
    await send('虚构场景：今天我想拍花草，明天再整理照片。');
    expect(output()).toContain('正在思考');
    expect(output()).not.toContain('前层即时回应'); expect(output()).not.toContain('前层陪伴回应');
    await act(async () => { callbacks.onDeepChunk(answer.slice(0, 20)); });
    expect(output()).not.toContain(answer.slice(0, 20));
    expect(nodes('candidate-save-discovery')).toHaveLength(0);
    expect(nodes('candidate-save')).toHaveLength(0);
    expect(storage.setItem).not.toHaveBeenCalled(); expect(values.get(STORAGE_KEY)).toBe(before);
    await act(async () => { callbacks.onDeepChunk(answer.slice(20)); callbacks.onDone(); finish(); });
    expect(output()).toContain(answer); expect(output()).not.toContain('正在思考');
    expect(storage.setItem).not.toHaveBeenCalled(); expect(saved().patterns).toEqual([]);
    await press('candidate-save-discovery');
    expect(node('candidate-text').props.value).toBe(answer);
    expect(node('candidate-save').props.disabled).toBe(true);
    await press('candidate-new-choice'); await press('candidate-save');
    const created = onlyPattern();
    expect(created.pattern.currentUnderstanding).toBe(answer);
    expect(created.path[0].fact).toContain('今天我想拍花草，明天再整理照片。');
    expect(created.path[0].origin).toEqual(created.pattern.origin);
    expect(created.practice).toBeNull(); expect(created.records).toEqual([]);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    await practice(); await press('practice-edit');
    await type('practice-cue', '虚构线索：拍摄结束'); await type('practice-action', '给照片分组');
    await press('practice-save'); await press('practice-activate');
    await recordOther(); await press('record-save');
    const completed = onlyPattern();
    expect(completed.pattern.currentUnderstanding).toBe(answer);
    expect(completed.records).toHaveLength(1);
    expect(completed.path.find(entry => entry.type === 'practice')?.recordId).toBe(completed.records[0].recordId);
    expect(completed.path.find(entry => entry.entryId === created.path[0].entryId)).toEqual(created.path[0]);
    expect(mockStart).toHaveBeenCalledTimes(1);
    await act(async () => { tree.unmount(); }); mounted = false; await mount();
    expect(onlyPattern().pattern.currentUnderstanding).toBe(answer);
    expect(onlyPattern().records).toEqual(completed.records);
    expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it.each(['error', 'missing terminal', 'empty completion', 'stop'] as const)(
    '%s never publishes or saves a pending primary answer', async outcome => {
      let callbacks!: DevRealRequestCallbacks;
      let finish!: () => void;
      const pending = new Promise<void>(resolve => { finish = resolve; });
      mockStream.mockImplementation(async (_session, next) => { callbacks = next; await pending; });
      await mount(); await login();
      const before = values.get(STORAGE_KEY); storage.setItem.mockClear();
      await send();
      if (outcome !== 'empty completion') await act(async () => { callbacks.onDeepChunk('未完成的候选内容不得显示或保存'); });
      expect(output()).toContain('正在思考');
      expect(output()).not.toContain('未完成的候选内容不得显示或保存');
      expect(nodes('candidate-save-discovery')).toHaveLength(0);
      if (outcome === 'stop') await press('dev-stop');
      await act(async () => {
        if (outcome === 'error') callbacks.onError();
        if (outcome === 'empty completion' || outcome === 'stop') callbacks.onDone();
        finish();
      });
      expect(output()).not.toContain('未完成的候选内容不得显示或保存');
      expect(nodes('candidate-save-discovery')).toHaveLength(0); expect(nodes('candidate-save')).toHaveLength(0);
      expect(values.get(STORAGE_KEY)).toBe(before); expect(storage.setItem).not.toHaveBeenCalled();
      expect(mockStart).toHaveBeenCalledTimes(1);
    },
  );

  it('a failed candidate save retains its edit and a new request clears the prior saved notice', async () => {
    await mount(); await login(); await send(); await press('candidate-save-discovery');
    await press('candidate-new-choice');
    await type('candidate-text', '本地修改仍应保留');
    const before = values.get(STORAGE_KEY); failWrites = true;
    await press('candidate-save');
    expect(values.get(STORAGE_KEY)).toBe(before);
    expect(node('candidate-text').props.value).toBe('本地修改仍应保留');
    expect(output()).toContain('未保存，原内容未改变');
    failWrites = false; await press('candidate-save');
    expect(output()).toContain('已保存到此浏览器的演示空间。');
    const after = values.get(STORAGE_KEY); storage.setItem.mockClear();
    let finishStart!: (value: DevRealRequestStart) => void;
    mockStart.mockReturnValueOnce(new Promise<DevRealRequestStart>(resolve => { finishStart = resolve; }));
    await press('dev-new-chat'); await send('虚构场景：另一个没有保存的请求。');
    expect(nodes('dev-stop')).toHaveLength(1);
    expect(output()).not.toContain('已保存到此浏览器的演示空间。');
    expect(values.get(STORAGE_KEY)).toBe(after);
    expect(storage.setItem).not.toHaveBeenCalled();
    await act(async () => { finishStart({ devConversationId: 'dev-conversation', expiresAt: 700000, remainingLifetimeMs: 600000, sessionId: 'second-session', reactionText: '', companionText: '' }); });
    expect(output()).not.toContain('已保存到此浏览器的演示空间。');
  });

  it('navigation aborts the pending stream and ignores late Deep without creating a draft or write', async () => {
    let callbacks!: DevRealRequestCallbacks;
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    mockStream.mockImplementation(async (_session, next) => { callbacks = next; await pending; });
    await mount(); await login();
    const before = values.get(STORAGE_KEY); storage.setItem.mockClear();
    await send();
    expect(nodes('dev-stop')).toHaveLength(1);
    const signal = mockStream.mock.calls[0][2];
    await press('nav-me');
    expect(signal.aborted).toBe(true);
    await act(async () => { callbacks.onDeepChunk('已离开页面后的内容'); callbacks.onDone(); finish(); });
    await press('nav-chat');
    expect(output()).not.toContain('已离开页面后的内容');
    expect(nodes('candidate-save-discovery')).toHaveLength(0);
    expect(nodes('candidate-save')).toHaveLength(0);
    expect(node('chat-input').props.value).toBe('');
    expect(values.get(STORAGE_KEY)).toBe(before);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it('restores existing synthetic records and preserves their facts when the user explicitly chooses a same-pattern correction', async () => {
    const before = seedSyntheticJourney();
    storage.setItem.mockClear();
    await mount();
    expect(mockStart).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
    await mode();
    expect(output()).toContain('旧记录');
    expect(output()).toContain('历史合成示例');
    await press('nav-chat'); await send(); await press('candidate-save-discovery');
    expect(node('candidate-correction-choice').props.accessibilityRole).toBe('radio');
    expect(node('candidate-correction-choice').props.accessibilityState.checked).toBe(false);
    expect(node('candidate-save').props.disabled).toBe(true);
    expect(output()).toContain('修正');
    await press('candidate-correction-choice');
    expect(node('candidate-correction-choice').props.accessibilityState.checked).toBe(true);
    expect(node('candidate-save').props.disabled).toBe(true);
    await press(`candidate-target-${onlyPattern(before).pattern.patternId}`);
    expect(node('candidate-save').props.disabled).toBe(false);
    await press('candidate-save');
    const after = saved();
    expect(onlyPattern(after).records).toEqual(onlyPattern(before).records);
    expect(onlyPattern(after).practice).toEqual(onlyPattern(before).practice);
    for (const entry of onlyPattern(before).path) {
      expect(onlyPattern(after).path.find(item => item.entryId === entry.entryId)).toEqual(entry);
    }
    expect(onlyPattern(after).pattern?.demoSource).toBe('dev-api-test');
    expect(onlyPattern(after).pattern?.currentUnderstanding).toBe(DEEP_REPLY);
    expect(onlyPattern(after).pattern?.patternId).toBe(onlyPattern(before).pattern?.patternId);
    expect(onlyPattern(after).pattern?.name).toBe(onlyPattern(before).pattern?.name);
    expect(onlyPattern(after).path.some(entry => entry.demoSource === 'dev-api-test')).toBe(true);
    expect(onlyPattern(after).path.some(entry => entry.type === 'exception')).toBe(false);
    expect([...values.keys()]).toEqual([STORAGE_KEY]);
  });

  it('an unrelated Deep reply cannot overwrite an existing mode, practice or records without correction consent', async () => {
    const before = seedSyntheticJourney();
    const persisted = values.get(STORAGE_KEY);
    mockStream.mockImplementation(async (_session, callbacks) => {
      callbacks.onDeepChunk('虚构旅行建议：比较两个目的地的交通时间。'); callbacks.onDone();
    });
    storage.setItem.mockClear();
    await mount(); await send('虚构场景：我想比较两个旅行目的地。');
    await press('candidate-save-discovery');
    expect(node('candidate-text').props.value).toBe('虚构旅行建议：比较两个目的地的交通时间。');
    expect(node('candidate-correction-choice').props.accessibilityState.checked).toBe(false);
    expect(node('candidate-save').props.disabled).toBe(true);
    expect(nodes('candidate-new-choice')).toHaveLength(1);
    expect(output()).not.toContain('本版只保留一个模式');
    const directSave = node('candidate-save').props.onPress;
    // UI disabling alone is insufficient: the repository must reject this too.
    await act(async () => { directSave(); });
    expect(node('candidate-save').props.disabled).toBe(true);
    expect(saved()).toEqual(before);
    expect(values.get(STORAGE_KEY)).toBe(persisted);
    expect(storage.setItem).not.toHaveBeenCalled();
    await press('candidate-cancel');
    await act(async () => { directSave(); });
    expect(nodes('candidate-save')).toHaveLength(0);
    expect(saved()).toEqual(before);
    expect(storage.setItem).not.toHaveBeenCalled();
    await mode();
    expect(output()).toContain('原有的合成理解');
    expect(output()).not.toContain('虚构旅行建议');
    expect(output()).toContain('旧记录');
    expect(output()).toContain('历史合成示例');
    expect(mockStart).toHaveBeenCalledTimes(1);
  });

  it('correction consent can be withdrawn and never carries into a reopened draft or new request', async () => {
    const before = seedSyntheticJourney(); storage.setItem.mockClear();
    await mount(); await send(); await press('candidate-save-discovery');
    await press('candidate-correction-choice');
    await press(`candidate-target-${onlyPattern(before).pattern.patternId}`);
    expect(node('candidate-save').props.disabled).toBe(false);
    const previouslyEnabledSave = node('candidate-save').props.onPress;
    await press('candidate-correction-choice');
    expect(node('candidate-correction-choice').props.accessibilityState.checked).toBe(false);
    expect(node('candidate-save').props.disabled).toBe(true);
    await act(async () => { previouslyEnabledSave(); });
    expect(saved()).toEqual(before);
    await press('candidate-correction-choice'); await press('candidate-cancel');
    await press('candidate-save-discovery');
    expect(node('candidate-correction-choice').props.accessibilityState.checked).toBe(false);
    expect(node('candidate-save').props.disabled).toBe(true);
    await press('candidate-cancel'); await press('dev-new-chat');
    await send('虚构场景：新的一轮仍需要单独确认。'); await press('candidate-save-discovery');
    expect(node('candidate-correction-choice').props.accessibilityState.checked).toBe(false);
    expect(node('candidate-save').props.disabled).toBe(true);
    await act(async () => { previouslyEnabledSave(); });
    expect(saved()).toEqual(before);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(mockStart).toHaveBeenCalledTimes(2);
  });

  it('completes authentication → candidate → mode → practice → record → path, then restores through logout/login and a fresh runtime', async () => {
    await mount();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(node('number').props.editable).toBe(false);
    await login(); await confirm(); await mode();
    await press('pattern-edit'); await type('pattern-name', '虚构的新名称');
    await type('pattern-understanding', '我想先停一下'); await press('pattern-save');
    await press('practice-open'); await press('practice-edit');
    await type('practice-cue', '虚构线索'); await type('practice-action', '停十秒'); await press('practice-save'); await press('practice-activate');
    await recordOther(); await press('record-save');
    expect(onlyPattern().records).toHaveLength(1);
    expect(onlyPattern().records[0]).toMatchObject({ occurred: true, action: 'other', feeling: 'not_recorded', note: '虚构记录' });
    expect(onlyPattern().path.filter(entry => entry.type === 'exception')).toHaveLength(0);
    await press('path-open');
    expect(output()).toContain('做了其他动作'); expect(output()).toContain('暂不记录');
    const before = saved();
    await press('path-edit'); await type('path-explanation', '虚构解释'); await type('path-feeling', '虚构感受'); await press('path-save');
    const after = saved();
    const edited = onlyPattern(after).path.find(entry => entry.explanation === '虚构解释')!;
    expect(edited).toBeDefined();
    expect(edited).toMatchObject({ fact: onlyPattern(before).path.find(entry => entry.entryId === edited.entryId)!.fact,
      source: onlyPattern(before).path.find(entry => entry.entryId === edited.entryId)!.source, feeling: '虚构感受' });
    expect(onlyPattern(after).records).toEqual(onlyPattern(before).records);
    await press('nav-me'); await press('logout');
    expect(saved().session).toBeNull();
    expect(createDemoRepository(storage).snapshot().patterns).toEqual([]);
    await login(); await mode();
    expect(output()).toContain('虚构的新名称');
    await act(async () => { tree.unmount(); }); mounted = false;
    await mount(); await mode();
    expect(output()).toContain('我想先停一下');
    expect(onlyPattern(createDemoRepository(storage).snapshot()).records).toEqual(onlyPattern(after).records);
    expect([...values.keys()]).toEqual([STORAGE_KEY]);
  });

  it('optional preview, cancel, end, new chat and navigation never commit discovery drafts', async () => {
    await mount(); await login();
    const persisted = values.get(STORAGE_KEY); storage.setItem.mockClear();
    await send();
    for (const removed of ['candidate-confirm', 'candidate-edit', 'candidate-reject', 'candidate-unsure', 'candidate-stop']) expect(nodes(removed)).toHaveLength(0);
    await press('candidate-save-discovery'); await type('candidate-text', '未保存'); await press('candidate-cancel');
    expect(nodes('candidate-text')).toHaveLength(0);
    expect(nodes('candidate-save-discovery')).toHaveLength(1);
    for (const choice of ['dev-end-chat', 'dev-new-chat']) {
      await send(); await press('candidate-save-discovery'); await type('candidate-text', '仍然不保存');
      const staleSave = node('candidate-save').props.onPress;
      await press(choice);
      expect(nodes('candidate-save-discovery')).toHaveLength(0);
      expect(nodes('candidate-save')).toHaveLength(0);
      await act(async () => { staleSave(); });
      if (choice === 'dev-end-chat') await press('dev-new-chat');
    }
    await send(); await press('candidate-save-discovery'); await press('nav-me'); await press('nav-chat');
    expect(nodes('candidate-save')).toHaveLength(0);
    expect(storage.setItem).not.toHaveBeenCalled(); expect(values.get(STORAGE_KEY)).toBe(persisted);
  });

  it('requires an explicit occurrence answer and shows feelings only after an eligible action', async () => {
    await setupPractice(); await press('record-open');
    expect(node('record-occurred-no').props.accessibilityState.checked).toBe(false);
    expect(node('record-occurred-yes').props.accessibilityState.checked).toBe(false);
    expect(node('record-save').props.disabled).toBe(true);
    expect(nodes('record-action-other')).toHaveLength(0); expect(nodes('record-feeling-helped')).toHaveLength(0);
    // Even a stale/direct handler call must not save an unanswered occurrence.
    const before = values.get(STORAGE_KEY);
    await act(async () => { node('record-save').props.onPress(); });
    expect(values.get(STORAGE_KEY)).toBe(before);
    await press('record-occurred-yes');
    expect(nodes('record-feeling-helped')).toHaveLength(0); expect(node('record-save').props.disabled).toBe(true);
    await press('record-action-agreed'); await press('record-feeling-helped');
    await press('record-action-other');
    expect(node('record-feeling-helped').props.accessibilityState.checked).toBe(false);
    expect(node('record-save').props.disabled).toBe(true);
    await press('record-action-none');
    expect(nodes('record-feeling-helped')).toHaveLength(0);
    await press('record-save');
    expect(onlyPattern().records[0]).toMatchObject({ occurred: true, action: 'none', feeling: null });
    expect(onlyPattern().path.some(entry => entry.type === 'exception')).toBe(false);
  });

  it('clears action/feeling on occurrence changes and saves not-occurred without a failure or exception', async () => {
    await setupPractice(); await recordOther(); await press('record-occurred-no');
    expect(nodes('record-action-other')).toHaveLength(0); expect(nodes('record-feeling-not_recorded')).toHaveLength(0);
    await press('record-save');
    expect(onlyPattern().records[0]).toMatchObject({ occurred: false, action: null, feeling: null });
    expect(onlyPattern().path.every(entry => entry.type !== 'exception')).toBe(true);
  });

  it('BQA-01: editing dismisses previous success; failed save keeps the exact draft and retry saves once', async () => {
    await setupPractice();
    expect(output()).toContain('练习');
    await recordOther();
    expect(output()).not.toContain('已保存到此浏览器的演示空间。');
    const before = values.get(STORAGE_KEY); failWrites = true;
    await press('record-save');
    expect(values.get(STORAGE_KEY)).toBe(before);
    expect(node('record-note').props.value).toBe('虚构记录');
    expect(node('record-action-other').props.accessibilityState.checked).toBe(true);
    expect(node('record-feeling-not_recorded').props.accessibilityState.checked).toBe(true);
    expect(output()).toContain('未保存，原内容未改变');
    expect(output()).not.toContain('已保存到此浏览器的演示空间。');
    failWrites = false;
    const save = node('record-save').props.onPress;
    storage.setItem.mockClear();
    await act(async () => { save(); save(); });
    expect(onlyPattern().records).toHaveLength(1);
    expect(onlyPattern().path.filter(entry => entry.type === 'practice')).toHaveLength(1);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(nodes('record-save')).toHaveLength(0);
  });

  it('record cancellation, skip and navigation discard drafts without writes', async () => {
    await setupPractice();
    const before = values.get(STORAGE_KEY); storage.setItem.mockClear();
    await recordOther(); await press('record-cancel');
    await practice(); await recordOther(); await press('record-skip');
    await recordOther(); await press('nav-me'); await practice();
    await press('record-open');
    expect(node('record-note').props.value).toBe(''); expect(node('record-save').props.disabled).toBe(true);
    expect(values.get(STORAGE_KEY)).toBe(before); expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('unlink needs confirmation, cancel is read-only, failed writes preserve the dialog, and retry retains immutable facts', async () => {
    await mount(); await login(); await confirm(); await mode();
    const before = saved(); storage.setItem.mockClear();
    await press('path-remove'); await press('path-remove-cancel');
    expect(storage.setItem).not.toHaveBeenCalled(); expect(saved()).toEqual(before);
    expect(nodes('path-remove-confirm')).toHaveLength(0);
    await press('path-remove'); failWrites = true; await press('path-remove-confirm');
    expect(saved()).toEqual(before); expect(nodes('path-remove-confirm')).toHaveLength(1);
    expect(output()).toContain('未保存，原内容未改变');
    failWrites = false; await press('path-remove-confirm');
    expect(onlyPattern().path).toHaveLength(onlyPattern(before).path.length);
    expect(onlyPattern().path[0]).toEqual({ ...onlyPattern(before).path[0], linked: false, version: onlyPattern(before).path[0].version + 1 });
    expect(nodes('path-remove-confirm')).toHaveLength(0); expect(output()).toContain('已解除关联');
  });

  it('return to original chat discards a record draft without saving and replaces the route', async () => {
    await setupPractice(); await recordOther();
    const before = values.get(STORAGE_KEY); storage.setItem.mockClear();
    await press('return-live-chat');
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(nodes('record-save')).toHaveLength(0);
    expect(storage.setItem).not.toHaveBeenCalled(); expect(values.get(STORAGE_KEY)).toBe(before);
    await practice(); await press('record-open');
    expect(node('record-note').props.value).toBe('');
    expect(node('record-save').props.disabled).toBe(true);
  });

  it('return to original chat cancels the pending code challenge without storage writes', async () => {
    await mount(); await press('get-code');
    const oldCode = node('displayed-code').children.join('').match(/\d{6}/)![0];
    await type('code', oldCode);
    const staleLogin = node('login').props.onPress;
    await press('return-live-chat');
    expect(mockReplace).toHaveBeenCalledWith('/');
    expect(nodes('displayed-code')).toHaveLength(0);
    await act(async () => { staleLogin(); });
    expect(nodes('displayed-code')).toHaveLength(0);
    expect(nodes('chat-input')).toHaveLength(0);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('cross-tab logout retires context and unsaved drafts but preserves previously saved patterns', async () => {
    await mount(); await login(); await send(); await press('candidate-save-discovery');
    await press('candidate-new-choice'); await press('candidate-save');
    const savedPatterns = saved().patterns;
    await send('虚构场景：新的未保存讨论。'); await press('candidate-save-discovery');
    const oldValue = values.get(STORAGE_KEY)!;
    createDemoRepository(storage).logout();
    const newValue = values.get(STORAGE_KEY)!; storage.setItem.mockClear(); mockEnd.mockClear();
    await act(async () => { listeners.get('storage')?.({ key: STORAGE_KEY, oldValue, newValue }); });
    expect(nodes('candidate-text')).toHaveLength(0); expect(nodes('chat-input')).toHaveLength(0);
    expect(mockEnd).toHaveBeenCalledWith('stub-request-2');
    expect(output()).toContain('当前对话已重置'); expect(output()).toContain('只保留一个聊天标签页');
    expect(saved().patterns).toEqual(savedPatterns); expect(storage.setItem).not.toHaveBeenCalled();
    await login(); expect(mockStart).toHaveBeenCalledTimes(2);
    await send('虚构场景：重新登录后的新对话。');
    expect(mockStart.mock.calls[2][0].devConversationId).toBeUndefined();
    expect(saved().patterns).toEqual(savedPatterns);
  });

  it('pre-send account validation blocks a stale tab even before its storage event is delivered', async () => {
    await mount(); await login(); await send();
    createDemoRepository(storage).logout(); const persisted = values.get(STORAGE_KEY); storage.setItem.mockClear();
    await type('chat-input', '此旧页面不能继续发送'); await press('chat-send');
    expect(mockStart).toHaveBeenCalledTimes(1); expect(mockEnd).toHaveBeenCalledWith('stub-request-1');
    expect(values.get(STORAGE_KEY)).toBe(persisted); expect(storage.setItem).not.toHaveBeenCalled();
    expect(nodes('chat-input')).toHaveLength(0); expect(output()).toContain('当前对话已重置');
  });

  it('passive conversation expiry discards an open editable candidate without a local write', async () => {
    await mount(); await login(); await send(); await press('candidate-save-discovery'); await press('candidate-new-choice');
    await type('candidate-text', '未保存的编辑'); await type('chat-input', '未发送的新输入');
    const persisted = values.get(STORAGE_KEY); storage.setItem.mockClear();
    await act(async () => { jest.advanceTimersByTime(600000); });
    expect(nodes('candidate-text')).toHaveLength(0); expect(node('chat-input').props.value).toBe('');
    expect(mockEnd).toHaveBeenCalledWith('stub-request-1'); expect(mockStart).toHaveBeenCalledTimes(1);
    expect(values.get(STORAGE_KEY)).toBe(persisted); expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('failed continuation request-ID preflight preserves the input and edited understanding without transport or writes', async () => {
    await mount(); await login(); await send(); await press('candidate-save-discovery'); await press('candidate-new-choice');
    await type('candidate-text', '仍在编辑、尚未保存的理解');
    const nextInput = '虚构场景：这句话还没有发送。'; await type('chat-input', nextInput);
    const persisted = values.get(STORAGE_KEY); storage.setItem.mockClear(); failRequestId = true;
    await press('chat-send');
    expect(node('chat-input').props.value).toBe(nextInput);
    expect(node('candidate-text').props.value).toBe('仍在编辑、尚未保存的理解');
    expect(output()).toContain('无法生成有效请求标识'); expect(node('chat-send').props.disabled).toBe(false);
    expect(mockStart).toHaveBeenCalledTimes(1); expect(mockStream).toHaveBeenCalledTimes(1);
    expect(values.get(STORAGE_KEY)).toBe(persisted); expect(storage.setItem).not.toHaveBeenCalled();
    failRequestId = false; await press('chat-send');
    expect(mockStart).toHaveBeenCalledTimes(2);
    expect(mockStart.mock.calls[1][0].message).toBe(nextInput);
    expect(mockStart.mock.calls[1][0].afterRequestId).toBe('stub-request-1');
    expect(node('chat-input').props.value).toBe(''); expect(nodes('candidate-text')).toHaveLength(0);
    expect(values.get(STORAGE_KEY)).toBe(persisted); expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('missed same-account revision changes reset chat with a persistent notice and preserve the other tab write', async () => {
    await mount(); await login(); await send();
    const otherTab = createDemoRepository(storage);
    const account = otherTab.snapshot().session!;
    otherTab.createPattern(account, '其他标签页明确保存的理解');
    const persisted = values.get(STORAGE_KEY); storage.setItem.mockClear();
    await type('chat-input', '旧标签页的未发送输入'); await press('chat-send');
    expect(mockStart).toHaveBeenCalledTimes(1); expect(mockEnd).toHaveBeenCalledWith('stub-request-1');
    expect(node('chat-input').props.value).toBe('');
    expect(output()).toContain('当前对话已重置'); expect(output()).toContain('只保留一个聊天标签页');
    expect(values.get(STORAGE_KEY)).toBe(persisted); expect(storage.setItem).not.toHaveBeenCalled();
    await act(async () => { await Promise.resolve(); });
    expect(output()).toContain('当前对话已重置');
    await send('虚构场景：我明确重新发送的新输入。');
    expect(mockStart).toHaveBeenCalledTimes(2); expect(mockStart.mock.calls[1][0].devConversationId).toBeUndefined();
    expect(output()).not.toContain('当前对话已重置');
    expect(values.get(STORAGE_KEY)).toBe(persisted); expect(storage.setItem).not.toHaveBeenCalled();
  });

  test('temporary space is explicit, does not access original storage, and survives page-local relogin', async () => {
    await mount(); await login(); await confirm();
    expect(nodes('switch-space')).toHaveLength(0);
    await press('nav-me'); await press('logout');
    expect(output()).not.toContain('未保存草稿已丢弃');
    const original = values.get(STORAGE_KEY);
    await press('switch-space');
    storage.getItem.mockClear(); storage.setItem.mockClear();
    expect(listeners.has('storage')).toBe(false);
    await login(); await press('nav-me'); await press('mode-open');
    expect(nodes('patterns-empty')).toHaveLength(1);
    await confirm();
    await press('nav-me'); await press('logout'); await login();
    await press('nav-me'); await press('mode-open');
    expect(nodes('patterns-empty')).toHaveLength(0);
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(values.get(STORAGE_KEY)).toBe(original);
    await press('nav-me'); await press('logout'); await press('switch-space'); await login();
    await press('nav-me'); await press('mode-open');
    expect(nodes(`pattern-open-${JSON.parse(original!).patterns[0].pattern.patternId}`)).toHaveLength(1);
  });

  test('temporary content disappears with page unmount, without erasing original content', async () => {
    await mount(); await press('switch-space'); await login(); await confirm();
    await act(async () => tree.unmount()); mounted = false;
    await mount();
    expect(output()).toContain('原浏览器空间');
    await press('switch-space'); await login(); await press('nav-me'); await press('mode-open');
    expect(nodes('patterns-empty')).toHaveLength(1);
  });

  test('switching invalidates an old code and stale login callbacks without submitting transport', async () => {
    await mount(); await press('get-code');
    const oldLogin = node('login').props.onPress;
    await press('switch-space');
    await act(async () => oldLogin());
    expect(nodes('displayed-code')).toHaveLength(0);
    expect(nodes('login')).toHaveLength(0);
    expect(mockStart).not.toHaveBeenCalled();
    await login();
    expect(nodes('switch-space')).toHaveLength(0);
    expect(mockStart).not.toHaveBeenCalled();
  });

  test('stale space switch cannot discard a logged-in workspace', async () => {
    await mount();
    const oldSwitch = node('switch-space').props.onPress;
    await login();
    await act(async () => oldSwitch());
    expect(output()).toContain('原浏览器空间');
    expect(nodes('switch-space')).toHaveLength(0);
  });

  test('entering temporary space never resolves the original storage property', async () => {
    await mount();
    Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('Original storage must not be accessed'); } });
    await press('switch-space'); await login();
    expect(output()).toContain('本页临时测试空间');
    expect(nodes('switch-space')).toHaveLength(0);
    expect(mockStart).not.toHaveBeenCalled();
  });

});

