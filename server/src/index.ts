import { makeEf399ScopedWebEvidence } from './ef399ScopedWebEvidence';
import { devBrowserPairing, loadDevFreeformRuntime } from './ef399DevRuntime';
import { guardedDispatch } from './ef399GuardedDispatch';
import { DEV_PRACTICE_V2, negotiatePracticeContract, buildDevPracticeV2Contract, parseDevPracticeV2Outcome, type ValidatedPracticeReplyV2 } from './contracts/devPracticeV2';
import { CANDIDATE_DIAGNOSTIC_CONTRACT, negotiateCandidateDiagnostic, type CandidateDiagnosticResult } from './contracts/candidateDiagnostic';
import { DEV_PRACTICE_CONTRACT, buildDevPracticeReplyContract, parseDevPracticeReply, type ValidatedPracticeReply } from './contracts/devPracticeCandidate';
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import crypto from 'crypto';
import * as path from 'path';
import * as fs from 'fs';
import { admitDevLiveResponseQa } from './devLiveResponseQa';
import { recognizeEmotion, recognizeEvent } from './flows/recognizer';
import type { EmotionTag, EventTag } from './flows/frontFlows';
import { detectUserState, extractKeywords } from './flows/stateDetector';
import { buildFrontFlowText } from './flows/frontFlowTemplates';
import { extractSignal } from './flows/signalExtractor';
import { neuralManager } from './flows/neuralProfileManager';
import type { NeuralProfile } from './flows/neuralProfileManager';
import {
  createDevEphemeralProfile,
  createDevConversationStore,
  DEV_EPHEMERAL_END_PATH,
  DEV_MANUAL_RETRY_CONTRACT,
  type DevRetryResult,
  isValidDevEphemeralEnd,
  isFreshDevRequestId,
  type DevContextPair,
  type DevConversation,
  DEV_EPHEMERAL_REQUEST_MODE,
  DEV_EPHEMERAL_START_PATH,
  isValidDevEphemeralRequest,
} from './devEphemeralChat';
import {
  generateReactionTimeline,
  generateCompanionTimeline,
} from './flows/localReactionEngine';
import { analyzeFlow, recordChange, getChangeBlock, getChangeTrends } from './flows/index';
import type { FlowResult, FlowContext, FlowContextType, FlowContextStage, FlowContextRisk } from './flows/flowTypes';
import { loadProfile, generateLTUSummary, updateProfile } from './flows/longTermUnderstanding';
import { adjustWeights, getDefaultWeights, logWeightChange } from './flows/personalityEvolution';
import type { ResponseWeights } from './flows/evolutionTypes';
import { buildDeepSystemPrompt } from './flows/deepSystemPromptBuilder';
import { FIRST_TWO_ROUNDS_MAX_CHARS, validateEf41DeepOutput, validateEf41DeepOutputOutcome } from './flows/ef41DeepCompositionValidator';
import { incrementConversationTurn, incrementConversationTurnIdempotent, getConversationTurn } from './flows/conversationTurns';
import conversationsRouter from './routes/conversations';
import anonymousSessionsRouter from './routes/anonymousSessions';
import {
  EF235_IDENTITY_WRITE_PROBE_PATH,
  ef235IdentityWriteProbeHandler,
} from './diagnostics/ef235IdentityWriteProbe';
import {
  EF235_IDENTITY_SCHEMA_REPAIR_PATH,
  ef235IdentitySchemaRepairHandler,
} from './diagnostics/ef235IdentitySchemaRepair';
import {
  EF235_IDENTITY_RUNTIME_CLASSIFICATION_PATH,
  ef235IdentityRuntimeClassificationHandler,
} from './diagnostics/ef235IdentityRuntimeClassification';
import {
  EF235_CONVERSATION_RUNTIME_CLASSIFICATION_PATH,
  ef235ConversationRuntimeClassificationHandler,
} from './diagnostics/ef235ConversationRuntimeClassification';
import {
  authenticateAnonymousRequest,
  EF75_WEB_ORIGIN,
  sendAnonymousFailure,
  verifyOwnedConversation,
} from './security/anonymousSession';
import { mapSafeStreamError, serializeStreamEvent, TurnEventSequencer } from './contracts/streamEvents';
import type { StreamEventType, StreamPayloadByType } from './contracts/streamEvents';
import {
  EF45_R2_PROBE_MARKER,
  classifyEf118ProviderHttpStatus,
  isEf118RuntimeAuditEnabled,
  writeEf118RuntimeAudit,
} from './observability/ef118RuntimeAudit';
import {
  ef45CategoryReader,
  isFixedEf45SyntheticProbe,
} from './observability/ef45CategoryReader';
import {
  bindEf45OneShotDiagnosticMarker,
  ef45OneShotDiagnosticArm,
  ef45OneShotDiagnosticFrontendTerminal,
  ef45OneShotDiagnosticReader,
  knownEf45OneShotDiagnosticMarker,
  markerForEf45OneShotDiagnosticSession,
  recordEf45OneShotDiagnosticCategory,
} from './observability/ef45OneShotDiagnostic';

// 调试：打印环境变量
console.log('DASHSCOPE_API_KEY:', process.env.DASHSCOPE_API_KEY ? 'SET' : 'NOT SET');
console.log('DASHSCOPE_API_KEY_DEEP:', process.env.DASHSCOPE_API_KEY_DEEP ? 'SET' : 'NOT SET');

const ef399QaEvidence = makeEf399ScopedWebEvidence(process.env, owner => devBrowserPairing.permits(owner));
export const app = express();
const port = process.env.PORT || 9091;

// The registration performs configuration validation only; the pool remains
// lazy and no database operation is issued during application startup.

// Middleware
app.use(cors({
  origin: (origin, callback) => callback(null, origin === EF75_WEB_ORIGIN),
  credentials: true,
  methods: ['GET', 'POST', 'HEAD', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-EF-CSRF', 'X-EF-Client', 'X-EF45-One-Shot-Marker', 'X-Dev-Retry-Contract', 'X-Dev-Candidate-Diagnostic'],
  exposedHeaders: ['X-EF45-One-Shot-Marker', 'X-Dev-Retry-State'],
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// ============================================================
// 版本信息（构建时注入）
// ============================================================
const VERSION_INFO = {
  env: process.env.NODE_ENV || 'development',
  version: process.env.APP_VERSION || 'v2.1.2',
  gitCommit: process.env.GIT_COMMIT || '55dcaed',
  buildTime: process.env.BUILD_TIME || new Date().toISOString(),
  apiVersion: 'v1',
};

// ============================================================
// 健康检查 & 版本信息
// ============================================================
app.get('/api/v1/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/v1/version', (_req, res) => {
  res.json(VERSION_INFO);
});

// Fixed DEV-only host diagnostic. The handler accepts only a loopback,
// parameter-free request and returns a closed category receipt.
if (process.env.NODE_ENV === 'development') {
  app.post(EF235_IDENTITY_WRITE_PROBE_PATH, ef235IdentityWriteProbeHandler);
  app.post(EF235_IDENTITY_SCHEMA_REPAIR_PATH, ef235IdentitySchemaRepairHandler);
  app.post(EF235_IDENTITY_RUNTIME_CLASSIFICATION_PATH, ef235IdentityRuntimeClassificationHandler);
  app.post(EF235_CONVERSATION_RUNTIME_CLASSIFICATION_PATH, ef235ConversationRuntimeClassificationHandler);
}

// Fixed DEV-only EF-45 diagnostic response. There are no caller-controlled
// filters, audit identifiers, or file locations.
app.get('/api/v1/diagnostics/ef45-category', ef45CategoryReader);
app.post('/api/v1/diagnostics/ef45-one-shot/arm', ef45OneShotDiagnosticArm);
app.get('/api/v1/diagnostics/ef45-one-shot', ef45OneShotDiagnosticReader);
app.post('/api/v1/diagnostics/ef45-one-shot/frontend-terminal', ef45OneShotDiagnosticFrontendTerminal);

// ============================================================
// EF-59: Conversation Persistence API
// ============================================================
app.use('/api/v1/anonymous-sessions', anonymousSessionsRouter);
app.use('/api/v1/conversations', conversationsRouter);

// ============================================================
// 环境变量
// ============================================================
const DASHSCOPE_BASE_URL = process.env.DASHSCOPE_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const API_KEY_LIGHT = process.env.DASHSCOPE_API_KEY || process.env.DASHSCOPE_API_KEY_LIGHT;
const API_KEY_DEEP = process.env.DASHSCOPE_API_KEY_DEEP;

const MODELS = {
  LIGHT: process.env.MODEL_LIGHT || 'qwen-flash-character-2026-02-26',
  DEEP: process.env.MODEL_DEEP || 'qwen3.6-plus',
};

writeEf118RuntimeAudit({ dbSessionCategory: 'runtime_started' });

// ============================================================
// Session 管理（内存）
// ============================================================
export interface ChatSession {
  sessionId: string;
  ownerSessionId: string;        // EF-75: verified server-issued anonymous owner
  readonly requestMode?: typeof DEV_EPHEMERAL_REQUEST_MODE;
  devConversationId?: string;
  devRequestId?: string;
  devTurn?: number;
  devContext?: DevContextPair[];
  devCandidateDiagnostic?: CandidateDiagnosticResult;
  devReplyContract?: typeof DEV_PRACTICE_CONTRACT | typeof DEV_PRACTICE_V2;
  devPracticeReply?: ValidatedPracticeReply | ValidatedPracticeReplyV2;
  devRetryContract?: typeof DEV_MANUAL_RETRY_CONTRACT;
  devContentNotDelivered?: true;
  devRetryableFailure?: boolean;
  devProviderRejected?: boolean;
  devAbort?: AbortController;
  devFixedLiveQa?: true;
  devFreeformRuntime?: ProviderQaConfig;
  devFreeformReady?: (state: QaAdmissionState) => boolean;
  devDeepDeadlineAt?: number; // Private result-acceptance deadline, never returned to the client.
  devStreamAttached?: boolean;
  roleId: string;
  roleName: string;
  userMessage: string;
  emotionTag: EmotionTag;
  eventTag: EventTag;
  state: string;
  keywords: string[];
  frontFlowText: string;
  reactionLayer: string;        // EmotionFlow V3: 人格自然第一反应
  companionLayer: string;       // EmotionFlow V3: 人格自然陪伴
  deepReadyAt: number;          // EmotionFlow V3: 百炼Deep层就绪时间戳（createdAt + 3s，动态缓冲）
  createdAt: number;
  deepChunks: string[];         // 流式chunk队列（实时推送）
  deepDone: boolean;            // 是否已完成生成
  deepStreaming: boolean;       // 是否正在流式生成
  deepError: string | null;     // 错误信息
  userId: string;               // 用户标识（用于神经档案）
  neuralProfile: NeuralProfile; // 当前用户神经状态
  flowResult: FlowResult | null; // Flow System 心理流向分析结果
  flowContext: FlowContext | null; // Step1: 结构化 FlowContext（用于 Deep prompt）
  eventSequencer: TurnEventSequencer; // EF-102: server-owned ordering for this turn
  ef45ProbeMarker?: typeof EF45_R2_PROBE_MARKER;
}

type SafeDeepErrorCode =
  | 'provider_key_missing'
  | 'provider_api_error'
  | 'stream_reader_missing'
  | 'deep_analysis_failure'
  | 'practice_not_delivered';

function setSafeDeepError(session: ChatSession, code: SafeDeepErrorCode, retryable = code !== 'provider_key_missing' && !session.devProviderRejected): void {
  session.deepError = code;
  if (session.requestMode !== DEV_EPHEMERAL_REQUEST_MODE) return;
  if (session.devRetryContract && retryable && session.devConversationId && session.devRequestId
    && devConversations.fail(session.devConversationId, session.ownerSessionId, session.devRequestId)) {
    // Retain only a safe failure envelope until retry/end/original expiry.
    // Revoke acceptance before abort, including synchronous late callbacks.
    session.devRetryableFailure = true;
    clearDevTurnContent(session);
    session.deepStreaming = false;
    return;
  }
  // Explicit safety/auth/provider rejection and legacy clients remain terminal.
  endDevTurn(session);
}

const sessions = new Map<string, ChatSession>();

function withholdDevPractice(session: ChatSession): void {
  if (!session.devConversationId || !session.devRequestId
    || !devConversations.withhold(session.devConversationId, session.ownerSessionId, session.devRequestId)) {
    setSafeDeepError(session, 'deep_analysis_failure', false); return;
  }
  // Keep only the authenticated non-retryable terminal until SSE consumes it
  // or the original conversation expires. Never cache a generated reply.
  session.devContentNotDelivered = true;
  session.devRetryableFailure = false;
  session.deepError = 'practice_not_delivered';
  clearDevTurnContent(session);
  session.deepStreaming = false;
}

function clearDevTurnContent(session: ChatSession) {
  session.devAbort?.abort();
  session.devContext?.splice(0);
  session.devPracticeReply = undefined;
  session.userMessage = '';
  session.deepChunks.length = 0;
  session.reactionLayer = '';
  session.companionLayer = '';
  session.frontFlowText = '';
  session.state = '';
  session.emotionTag = 'general';
  session.eventTag = 'general';
  session.keywords.length = 0;
  session.flowContext = null;
}
function clearDevTurn(session: ChatSession) {
  clearDevTurnContent(session);
  session.devCandidateDiagnostic = undefined;
  sessions.delete(session.sessionId);
}
const devConversations = createDevConversationStore({
  now: () => Date.now(), createId: () => crypto.randomUUID(),
  onInvalidate: id => {
    for (const session of sessions.values()) if (session.devConversationId === id) clearDevTurn(session);
  },
});
function activeDevTurn(session: ChatSession): boolean {
  if (session.requestMode !== DEV_EPHEMERAL_REQUEST_MODE) return true;
  if (session.devAbort?.signal.aborted || !session.devConversationId) return false;
  const conversation = devConversations.find(session.devConversationId, session.ownerSessionId);
  return !!conversation && conversation.pendingRequestId === session.devRequestId;
}
function readableDevTurn(session: ChatSession): boolean {
  if (!session.devRetryContract && !session.devContentNotDelivered) return activeDevTurn(session);
  return !!session.devConversationId && !!session.devRequestId
    && devConversations.readable(session.devConversationId, session.ownerSessionId, session.devRequestId);
}
function devStreamFailure(session: ChatSession): StreamPayloadByType['error'] {
  if (session.devContentNotDelivered) return { code: 'PRACTICE_NOT_DELIVERED', message: 'No practice was delivered.',
    recoverable: false, recoveryAction: 'restart_turn',
    ...(session.devCandidateDiagnostic ? { candidateDiagnostic: session.devCandidateDiagnostic } : {}) };
  const error = { ...mapSafeStreamError('deep_response_failed'), ...(session.devCandidateDiagnostic ? { candidateDiagnostic: session.devCandidateDiagnostic } : {}) };
  return session.devRetryContract && !session.devRetryableFailure
    ? { ...error, recoverable: false, recoveryAction: 'restart_turn' } : error;
}
function endDevTurn(session: ChatSession) {
  if (session.devConversationId) devConversations.invalidate(session.devConversationId);
}

const SESSION_TTL_MS = 10 * 60 * 1000; // 10分钟过期

// 定期清理过期会话
if (process.env.NODE_ENV !== 'test') {
  setInterval(() => {
    const now = Date.now();
    devConversations.sweep();
    for (const [id, session] of sessions) {
      if (now - session.createdAt > SESSION_TTL_MS) {
        sessions.delete(id);
      }
    }
  }, 60 * 1000);
}

// ============================================================
// 角色名称映射
// ============================================================
const ROLE_NAMES: Record<string, string> = {
  'clever-fox': '聪明狐狸',
  'warm-bear': '温暖小熊',
  'wise-owl': '深思猫头鹰',
  'emotion-elf': '情感小精灵',
  'philosophical-dolphin': '哲思海豚',
  'family-elephant': '团结小象',
};


// ============================================================
// 调用百炼 DashScope API
// ============================================================
async function callDashScope(
  baseUrl: string,
  apiKey: string,
  model: string,
  messages: Array<{ role: string; content: string }>,
  stream: boolean,
  maxTokens: number = 1200,
  signal?: AbortSignal,
  devDeadlineAt?: number,
  devPrimaryReply = false,
  freeform?: { owner: string; requestId: string; config: ProviderQaConfig; ready?: (state: QaAdmissionState) => boolean },
): Promise<Response> {
  const url = `${baseUrl}/chat/completions`;

  const body = JSON.stringify({
    model,
    messages,
    stream,
    max_tokens: maxTokens,
    temperature: 0.6,
    // Official DashScope OpenAI-compatible option, only for the two verified
    // model IDs on the exact known endpoint. Do not guess proxy capabilities.
    ...(devPrimaryReply && baseUrl === 'https://dashscope.aliyuncs.com/compatible-mode/v1'
      && (model === 'qwen3.6-plus' || model === 'qwen3.6-plus-2026-04-02')
      ? { enable_thinking: false } : {}),
  });

  // 60秒超时控制（Deep模型流式回复较慢）
  const controller = new AbortController();
  const headerDeadlineAt = Math.min(Date.now() + 60000, devDeadlineAt ?? Infinity);
  const headerWaitMs = devDeadlineAt === undefined ? 60000 : Math.max(0, headerDeadlineAt - Date.now());
  const timeoutId = setTimeout(() => controller.abort(), headerWaitMs);
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();

  let rejectAborted: (() => void) | undefined;
  try {
    if (devDeadlineAt !== undefined && (controller.signal.aborted || Date.now() >= headerDeadlineAt)) {
      throw new Error('stream_timeout');
    }
    const evidenceInput = freeform ? {
      owner:freeform.owner,turn:freeform.requestId,
      message:messages.at(-1)?.content ?? '',assistantHistory:messages.filter(message=>message.role==='assistant').map(message=>message.content),
    } : undefined;
    // A narrow adaptive QA run must never spend on an unregistered next turn.
    if (evidenceInput && ef399QaEvidence.strictAdaptive && !ef399QaEvidence.canSend(evidenceInput)) {
      freeform?.ready?.('not_available');
      throw new Error('dev_freeform_not_available');
    }
    const request = freeform ? guardedDispatch({
      owner: freeform.owner, requestId: freeform.requestId, approvedUntil: freeform.config.approvedUntil, signal: controller.signal,
    },url,body,freeform.config,(endpoint,args)=>{
      if(ef399QaEvidence.strictAdaptive && (!evidenceInput || !ef399QaEvidence.sent(evidenceInput)))
        throw new Error('dev_freeform_not_available');
      const pending=fetch(endpoint,args);
      if(!ef399QaEvidence.strictAdaptive && evidenceInput) ef399QaEvidence.sent(evidenceInput);
      return pending;
    },()=>freeform.ready?.('admitted')===true).then(result=>{
      if (typeof result==='string') {
        freeform.ready?.(result);
        throw new Error('dev_freeform_'+result);
      }
      return result;
    }) : fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body,
      signal: controller.signal,
    });
    // Preserve ordinary fetch behavior. DEV stops waiting locally even if a
    // provider mock/transport settles after abort; consume and discard that reply.
    if (devDeadlineAt === undefined) return await request;
    const aborted = new Promise<Response>((_, reject) => {
      rejectAborted = () => reject(new Error('stream_timeout'));
      controller.signal.addEventListener('abort', rejectAborted, { once: true });
      if (controller.signal.aborted) rejectAborted();
    });
    return await Promise.race([request.then(response => {
      if (controller.signal.aborted || Date.now() >= headerDeadlineAt) {
        try { void response.body?.cancel().catch(() => {}); } catch { /* best effort */ }
        throw new Error('stream_timeout');
      }
      return response;
    }), aborted]);
  } finally {
    if (rejectAborted) controller.signal.removeEventListener('abort', rejectAborted);
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', abort);
  }
}

// ============================================================
// 后端异步调用百炼（实时流式推送chunk到session）
// ============================================================
export async function startDeepAnalysis(session: ChatSession, userTurn: number = 3, devDeadlineAt?: number): Promise<void> {
  const isDevEphemeral = session.requestMode === DEV_EPHEMERAL_REQUEST_MODE;
  // All DEV turns retain entry-turn safety; conversation order is separate.
  if (isDevEphemeral) {
    userTurn = 1;
    if (devDeadlineAt !== undefined) session.devDeepDeadlineAt = devDeadlineAt;
  }
  const remainingDevMs = () => (session.devDeepDeadlineAt ?? 0) - Date.now();
  const checkDevDeadline = () => {
    if (isDevEphemeral && remainingDevMs() <= 0) throw new Error('stream_timeout');
  };
  if (!activeDevTurn(session)) return;
  const apiKey = session.devFreeformRuntime?.dedicatedCredential ?? API_KEY_LIGHT;
  const ef45ProbeMarker = session.ef45ProbeMarker;
  const ef45OneShotMarker = markerForEf45OneShotDiagnosticSession(session);
  writeEf118RuntimeAudit({ providerCategory: 'request_reached', ef45ProbeMarker });
  console.log('[Deep] Analysis requested', {
    userTurn,
    apiKeyConfigured: Boolean(apiKey),
  });
  if (!apiKey) {
    recordEf45OneShotDiagnosticCategory(ef45OneShotMarker, 'provider_failed');
    writeEf118RuntimeAudit({ providerCategory: 'key_missing', ef45ProbeMarker });
    setSafeDeepError(session, 'provider_key_missing');
    return;
  }

  session.deepStreaming = true;
  let streamStartTime = Date.now();

  try {
    checkDevDeadline();
    // EF-57: New-chat entry turns must not read or present cross-session
    // memories. They may still be updated after completion for later turns.
    const useFreeformQa = isDevEphemeral && !session.devReplyContract && !session.devFixedLiveQa
      && process.env.NODE_ENV === 'development' && (!!session.devFreeformRuntime || process.env.EF399_QA_FREEFORM_PROMPT === '1');
    const isEntryTurn = userTurn >= 1 && userTurn <= 2;
    const changeBlock = isDevEphemeral || isEntryTurn ? undefined : getChangeBlock(session.userId, session.roleId);
    const ltuProfile = isDevEphemeral || isEntryTurn ? undefined : await loadProfile(session.userId, session.roleId);
    const longTermSummary = ltuProfile ? generateLTUSummary(ltuProfile) : undefined;
    const systemPrompt = buildDeepSystemPrompt(session.roleId, session.roleName, session.frontFlowText, session.neuralProfile, session.flowResult, changeBlock, session.flowContext, longTermSummary, userTurn, session.userMessage,
      isDevEphemeral ? {
        userTurn: session.devTurn ?? 1,
        hasContext: !!session.devContext?.length,
        // DEV has no front-layer text; the full existing budget is the answer.
        deepMaxChars: FIRST_TWO_ROUNDS_MAX_CHARS,
        ...(useFreeformQa ? { freeChatQA: true as const } : {}),
      } : undefined);
    const deepMessages = [
      { role: 'system', content: session.devReplyContract === DEV_PRACTICE_V2 ? buildDevPracticeV2Contract(systemPrompt) : session.devReplyContract === DEV_PRACTICE_CONTRACT ? buildDevPracticeReplyContract(systemPrompt) : systemPrompt },
      ...(isDevEphemeral ? (session.devContext ?? []).flatMap(pair => [
        { role: 'user', content: pair.user }, { role: 'assistant', content: pair.assistant },
      ]) : []),
      { role: 'user', content: session.userMessage },
    ];

    if (!activeDevTurn(session)) return;
    checkDevDeadline();
    console.log('[Deep] Provider request started', { modelClass: 'deep' });
    writeEf118RuntimeAudit({ providerCategory: 'request_started', ef45ProbeMarker });
    const response = await callDashScope(
      DASHSCOPE_BASE_URL,
      apiKey,
      MODELS.DEEP,
      deepMessages,
      true,      // stream: true
      1200,      // max_tokens: 确保有足够空间输出中文回复
      session.devAbort?.signal,
      isDevEphemeral ? session.devDeepDeadlineAt : undefined,
      isDevEphemeral,
      session.devFreeformRuntime && session.devRequestId ? {owner:session.ownerSessionId,requestId:session.devRequestId,config:session.devFreeformRuntime,ready:session.devFreeformReady} : undefined,
    );

    if (!activeDevTurn(session) || (isDevEphemeral && remainingDevMs() <= 0)) {
      try { void response.body?.cancel().catch(() => {}); } catch { /* best effort */ }
      if (!activeDevTurn(session)) return;
      checkDevDeadline();
    }
    console.log('[Deep] Provider response received', {
      statusClass: response.status >= 500 ? 'server_error' : response.status >= 400 ? 'client_error' : 'success',
    });
    writeEf118RuntimeAudit({
      providerCategory: response.status >= 500
        ? 'response_server_error'
        : response.status >= 400
          ? 'response_client_error'
          : 'response_success',
      ef45ProbeMarker,
    });
    // Private DEV evidence only, recorded before any potentially pending error body read.
    if (isEf118RuntimeAuditEnabled()) {
      const providerCategory = classifyEf118ProviderHttpStatus(response.status);
      if (providerCategory) writeEf118RuntimeAudit({ providerCategory, ef45ProbeMarker });
    }
    if (!response.ok) {
      recordEf45OneShotDiagnosticCategory(ef45OneShotMarker, 'provider_failed');
      if (isDevEphemeral) {
        try { void response.body?.cancel().catch(() => {}); } catch { /* best effort */ }
      } else {
        const errorText = await response.text().catch(() => '');
        void errorText;
      }
      if (!activeDevTurn(session)) return;
      console.error('[Deep] Provider response rejected', {
        code: 'provider_api_error',
        retryable: response.status === 429 || response.status >= 500,
        statusClass: response.status >= 500 ? 'server_error' : 'client_error',
      });
      setSafeDeepError(session, 'provider_api_error', response.status === 429 || response.status >= 500);
      session.deepStreaming = false;
      return;
    }

    const reader = response.body?.getReader();
    if (!reader) {
      recordEf45OneShotDiagnosticCategory(ef45OneShotMarker, 'provider_failed');
      writeEf118RuntimeAudit({ providerCategory: 'reader_missing', ef45ProbeMarker });
      console.error('[Deep] Provider response reader missing', {
        code: 'stream_reader_missing',
        retryable: true,
      });
      setSafeDeepError(session, 'stream_reader_missing');
      session.deepStreaming = false;
      return;
    }
    const decoder = new TextDecoder();
    let reasoningBuffer = '';
    let deepContentBuffer = '';  // 累积所有content（含推理过程），流结束后清洗再推送
    let firstTokenTime = 0;
    let usedFallback = false;
    let providerFirstEventAudited = false;
    let streamReadStopped = false;
    let streamTimeout: ReturnType<typeof setTimeout> | null = null;
    let pendingSseText = '';
    let providerCompleted = false;
    let providerTruncated = false;
    let providerRefused = false;
    console.log('[Deep] Stream started');

    // DEV body reading gets at most 120s within the original 135s deadline.
    // Ordinary chat retains its independent 60s body-read limit.
    const streamReadDeadlineAt = Math.min(Date.now() + 120000, session.devDeepDeadlineAt ?? Infinity);
    const streamReadWaitMs = isDevEphemeral ? Math.max(0, streamReadDeadlineAt - Date.now()) : 60000;
    const checkDevReadDeadline = () => {
      if (isDevEphemeral && Date.now() >= streamReadDeadlineAt) throw new Error('stream_timeout');
    };
    const streamReadTimeout = new Promise<void>((_, reject) => {
      streamTimeout = setTimeout(() => reject(new Error('stream_timeout')), streamReadWaitMs);
    });

    const processSseLine = (rawLine: string): void => {
      if (!activeDevTurn(session)) return;
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
      // Negotiated DEV accepts SSE's optional single space after the data colon.
      // Keep ordinary/legacy parsing unchanged; never trim or rewrite the value.
      if (line.startsWith('data: ') || (session.devReplyContract && line.startsWith('data:'))) {
        const data = line.slice(line.startsWith('data: ') ? 6 : 5);
        if (session.devReplyContract && providerCompleted && data.trim()) providerTruncated = true;
        if (data === '[DONE]') {
          providerCompleted = true;
          return;
        }
        if (data) {
          try {
            const parsed = JSON.parse(data);
            if (session.devReplyContract && (!parsed || typeof parsed !== 'object' || parsed.error
              || (!Array.isArray(parsed.choices) && !Array.isArray(parsed.output?.choices)))) providerTruncated = true;
            const choice = parsed?.choices?.[0] ?? parsed?.output?.choices?.[0];
            const finish = choice?.finish_reason;
            // Structured policy/error metadata only; never guess refusal from prose.
            const errorCode = (code: unknown) => code !== undefined && code !== null
              && code !== 0 && code !== '0' && code !== 200 && code !== '200';
            if (session.devRetryContract && (parsed?.error || parsed?.output?.error
              || errorCode(parsed?.code) || errorCode(parsed?.output?.code)
              || ['content_filter', 'safety', 'refusal'].includes(finish)
              || choice?.delta?.refusal || choice?.message?.refusal || parsed?.refusal)) {
              providerRefused = true; session.devProviderRejected = true;
            }
            if (finish && finish !== 'stop') providerTruncated = true;
            // 优先取 content（最终回复）
            const content = parsed.choices?.[0]?.delta?.content ||
                            parsed.output?.choices?.[0]?.delta?.content || '';
            if (content) {
              if (!providerFirstEventAudited) {
                providerFirstEventAudited = true;
                writeEf118RuntimeAudit({ providerCategory: 'first_event', ef45ProbeMarker });
              }
              if (firstTokenTime === 0) {
                firstTokenTime = Date.now();
                console.log('[Deep] First token received', {
                  elapsedMs: firstTokenTime - streamStartTime,
                });
              }
              deepContentBuffer += content;
            } else {
              // 累积 reasoning_content（推理模型将输出放在此字段）
              const rc = parsed.choices?.[0]?.delta?.reasoning_content ||
                         parsed.output?.choices?.[0]?.delta?.reasoning_content || '';
              if (rc) {
                if (!providerFirstEventAudited) {
                  providerFirstEventAudited = true;
                  writeEf118RuntimeAudit({ providerCategory: 'first_event', ef45ProbeMarker });
                }
                reasoningBuffer += rc;
              } else {
                console.log('[Deep] SSE segment contained no supported content', {
                  segmentPresent: true,
                });
              }
            }
          } catch {
            if (session.devReplyContract) providerTruncated = true;
            console.log('[Deep] SSE segment parse failed', {
              code: 'provider_payload_unparseable',
            });
          }
        }
      } else if (line.trim()) {
        if (session.devReplyContract && !line.startsWith(':')) providerTruncated = true;
        // 非标准SSE格式的日志
        console.log('[Deep] Non-SSE segment ignored', {
          segmentPresent: true,
        });
      }
    };

    const processCompleteSseLines = (decoded: string): void => {
      pendingSseText += decoded;
      const lines = pendingSseText.split('\n');
      pendingSseText = lines.pop() ?? '';
      for (const line of lines) {
        processSseLine(line);
      }
    };

    const streamReadLoop = (async () => {
      console.log('[Deep] Stream read loop started');
      while (!streamReadStopped) {
        const { done, value } = await reader.read();
        // A timed-out read can settle after cancellation. Never process it.
        if (streamReadStopped || !activeDevTurn(session)) return;
        checkDevReadDeadline();
        if (done) break;

        processCompleteSseLines(decoder.decode(value, { stream: true }));
      }
      // Flush a trailing decoder byte sequence, but never parse an unterminated
      // SSE line: it may be a transport-truncated event.
      processCompleteSseLines(decoder.decode());
      if (session.devReplyContract && pendingSseText.trim()) providerTruncated = true;
      pendingSseText = '';
    })();

    let cancelRead: (() => void) | undefined;
    const cancelled = new Promise<void>(resolve => {
      cancelRead = () => {
        streamReadStopped = true;
        deepContentBuffer = ''; reasoningBuffer = ''; pendingSseText = '';
        try { void reader.cancel().catch(() => {}); } catch { /* best effort */ }
        resolve();
      };
      session.devAbort?.signal.addEventListener('abort', cancelRead, { once: true });
      if (session.devAbort?.signal.aborted) cancelRead();
    });
    try {
      await Promise.race([streamReadLoop, streamReadTimeout, cancelled]);
      if (!activeDevTurn(session)) return;
      checkDevReadDeadline();
    } catch (e) {
      if (!activeDevTurn(session)) return;
      recordEf45OneShotDiagnosticCategory(ef45OneShotMarker, 'provider_failed');
      const timedOut = e instanceof Error && e.message === 'stream_timeout';
      streamReadStopped = true;
      writeEf118RuntimeAudit({
        providerCategory: timedOut ? 'stream_timeout' : 'stream_read_error',
        ef45ProbeMarker,
      });
      console.error('[Deep] Stream processing failed', {
        code: timedOut ? 'stream_timeout' : 'stream_read_error',
        retryable: true,
      });
      // Partial provider output is not a completed answer. Stop before
      // validation, publication, and LTU/evolution writes.
      setSafeDeepError(session, 'deep_analysis_failure');
      // Best-effort local reader cleanup only; do not wait on a possibly
      // stalled provider, and do not imply provider-side billing cancellation.
      if (!isDevEphemeral) {
        try { void reader.cancel().catch(() => {}); } catch { /* already closed */ }
      }
      return;
    } finally {
      if (streamTimeout) clearTimeout(streamTimeout);
      if (cancelRead) session.devAbort?.signal.removeEventListener('abort', cancelRead);
    }

    if (useFreeformQa && session.devFreeformRuntime && session.devRequestId) {
      ef399QaEvidence.final({
        owner:session.ownerSessionId,turn:session.devRequestId,
        complete:providerCompleted && !providerTruncated && !providerRefused,content:deepContentBuffer,
      });
    }
    if (providerRefused) { setSafeDeepError(session, 'deep_analysis_failure', false); return; }
    // Stage DEV validation locally. Synchronous processing can cross the
    // deadline too, so do not publish any chunks before the final guard.
    const completedChunks = isDevEphemeral ? [] : session.deepChunks;
    const devQaQuestionPolicy = useFreeformQa;
    const devExplicitOptionalQuestion = devQaQuestionPolicy && ef399ExplicitExploration(session.userMessage);

    // ── 内容清洗：仅保留最终中文回复 ──
    // qwen3.6-plus 将推理过程混在 content 字段中，
    // 需要清洗掉 "Here's a thinking process" 等英文推理，
    // 只保留最终中文回复
    if (session.devReplyContract) {
      const parseReply = session.devReplyContract === DEV_PRACTICE_V2 ? parseDevPracticeV2Outcome : parseDevPracticeReply;
      const parsed = parseReply(deepContentBuffer, {
        latestUserMessage: session.userMessage, providerCompleted: providerCompleted && !providerTruncated,
        source: { sessionId: session.sessionId, devConversationId: session.devConversationId!, requestId: session.devRequestId! },
        ...(session.devCandidateDiagnostic ? { candidateDiagnostic: (stage: CandidateDiagnosticResult) => { session.devCandidateDiagnostic = stage; } } : {}),
        replyMaxChars: FIRST_TWO_ROUNDS_MAX_CHARS,
        rejectRewrittenReply: !!session.devRetryContract,
        validateReply: text => validateEf41DeepOutputOutcome({ text, roleId: session.roleId, userTurn,
          userMessage: session.userMessage, sameSessionUserMessages: session.devContext?.map(pair => pair.user),
          devPrimaryResponse: true, source: 'cleaned', visiblePrefix: '',
        }),
      });
      if (parsed && 'kind' in parsed && parsed.kind === 'not_delivered') {
        if (!activeDevTurn(session)) return;
        checkDevDeadline();
        withholdDevPractice(session); return;
      }
      const result = parsed && 'kind' in parsed ? parsed.reply : parsed;
      if (!result) {
        if (session.devCandidateDiagnostic
          && !(session.devReplyContract === DEV_PRACTICE_V2 && session.devCandidateDiagnostic === 'candidate_filtered')) {
          session.devCandidateDiagnostic = providerCompleted && !providerTruncated ? 'reply_rejected' : 'provider_incomplete';
        }
        setSafeDeepError(session, 'deep_analysis_failure'); return;
      }
      if (!activeDevTurn(session)) return;
      checkDevDeadline();
      session.devPracticeReply = result;
      completedChunks.push(result.reply);
    }
    // Negotiated JSON never passes through free-text cleaning or last-resort slicing.
    const shortDevReply = useFreeformQa && Array.from(deepContentBuffer.trim()).length <= 24;
    const cleaned = session.devReplyContract ? '' : shortDevReply
      ? acceptShortFinal(deepContentBuffer, 'dev-free-text', providerCompleted && !providerTruncated, session.userMessage)
      : extractFinalChineseResponse(deepContentBuffer);
    if (cleaned.trim()) {
      completedChunks.push(validateEf41DeepOutput({
        text: cleaned,
        roleId: session.roleId,
        userTurn,
        userMessage: session.userMessage,
        sameSessionUserMessages: isDevEphemeral ? session.devContext?.map(pair => pair.user) : undefined,
        ...(isDevEphemeral ? { devPrimaryResponse: true, ...(devQaQuestionPolicy ? { devQaQuestionPolicy, devExplicitOptionalQuestion } : {}) } : {}),
        source: 'cleaned',
        visiblePrefix: `${session.reactionLayer}${session.companionLayer}`,
      }));
      console.log('[Deep] Cleaned content ready', {
        cleanedChars: cleaned.length,
        rawChars: deepContentBuffer.length,
      });
    } else if (!session.devReplyContract && !shortDevReply && deepContentBuffer.trim()) {
      // 🛡️ 极兜底：清洗返回空但原始内容不为空 → 截取最后300字
      const last300 = deepContentBuffer.slice(-300).trim();
      const cjk = last300.match(/[\u4e00-\u9fff]/g);
      if (cjk && cjk.length >= 10) {
        completedChunks.push(validateEf41DeepOutput({
          text: last300,
          roleId: session.roleId,
          userTurn,
          userMessage: session.userMessage,
          sameSessionUserMessages: isDevEphemeral ? session.devContext?.map(pair => pair.user) : undefined,
          ...(isDevEphemeral ? { devPrimaryResponse: true, ...(devQaQuestionPolicy ? { devQaQuestionPolicy, devExplicitOptionalQuestion } : {}) } : {}),
          source: 'last-resort',
          visiblePrefix: `${session.reactionLayer}${session.companionLayer}`,
        }));
        console.log('[Deep] Last-resort content selected', {
          fallbackChars: last300.length,
          cjkCount: cjk.length,
        });
      } else {
        console.log('[Deep] Stream result contained no usable content', {
          rawChars: deepContentBuffer.length,
        });
      }
    }

    // 如果 content 流为空但累积了 reasoning_content（推理模型），
    // 仅保留普通聊天原行为；DEV 不能把推理字段当作最终回复。
    if (!isDevEphemeral && completedChunks.length === 0 && reasoningBuffer.trim()) {
      completedChunks.push(validateEf41DeepOutput({
        text: reasoningBuffer.trim(),
        roleId: session.roleId,
        userTurn,
        userMessage: session.userMessage,
        sameSessionUserMessages: isDevEphemeral ? session.devContext?.map(pair => pair.user) : undefined,
        source: 'reasoning',
        visiblePrefix: `${session.reactionLayer}${session.companionLayer}`,
      }));
      const duration = Date.now() - streamStartTime;
      console.log('[Deep] Reasoning fallback selected', {
        reasoningChars: reasoningBuffer.length,
        durationMs: duration,
      });
    }

    if (!activeDevTurn(session)) return;
    checkDevDeadline();
    if (session.devRetryContract) {
      if (!session.devPracticeReply || !session.devConversationId || !session.devRequestId
        || !devConversations.complete(session.devConversationId, session.ownerSessionId, session.devRequestId,
          session.userMessage, session.devPracticeReply.reply, session.devPracticeReply)) {
        setSafeDeepError(session, 'deep_analysis_failure'); return;
      }
    }
    if (useFreeformQa && providerCompleted && !providerTruncated
      && ef399ExplicitStopAtEnd(session.userMessage)
      && /[？?]/u.test(deepContentBuffer)) {
      completedChunks.splice(0, completedChunks.length, '好。');
    }
    if (devQaQuestionPolicy && providerCompleted && !providerTruncated) {
      const original = completedChunks.join('');
      const revised = ef399TrimUnsupportedDraftPromise(session.userMessage, original, session.devContext?.at(-1)?.user);
      if (original !== revised) completedChunks.splice(0, completedChunks.length, revised);
    }
    if (useFreeformQa && providerCompleted && !providerTruncated) {
      const r = completedChunks.join('');
      const adjusted = repair(session.devContext?.at(-1)?.assistant ?? '', session.userMessage, r);
      if (r && adjusted !== r) completedChunks.splice(0, completedChunks.length, adjusted);
    }
    if (useFreeformQa && providerCompleted && !providerTruncated
      && mode(session.userMessage) === 'stop'
      && /^(?:你可以|你最好|建议你|先用|把.{0,12}(?:放|铺|擦))/u.test(completedChunks.join('').trim())) {
      completedChunks.splice(0, completedChunks.length, '好，先不想办法。');
    }

    if (useFreeformQa && providerCompleted && !providerTruncated) {
      const original = completedChunks.join('');
      const grounded = ef399PreserveUncertainFileLocation(session.userMessage, original);
      const accessBounded = ef399AvoidInventedOriginalSearch(session.userMessage, grounded, false);
      const revised = ef399AvoidUnsupportedOriginalPromise(session.userMessage, accessBounded, { canAccess: false, canAct: false });
      if (revised !== original) completedChunks.splice(0, completedChunks.length, revised);
    }
    if (isDevEphemeral) session.deepChunks.push(...completedChunks);
    session.deepDone = true;
    writeEf118RuntimeAudit({ providerCategory: 'stream_completed', ef45ProbeMarker });
    const completionDuration = Date.now() - streamStartTime;
    const firstTokenDelay = firstTokenTime > 0 ? (firstTokenTime - streamStartTime) : -1;
    const hasContent = session.deepChunks.length > 0;
    const wasFallback = !hasContent && reasoningBuffer.trim().length > 0;
    console.log('[Deep] Stream completed', {
      totalMs: completionDuration,
      firstTokenDelayMs: firstTokenDelay,
      chunkCount: session.deepChunks.length,
      contentChars: session.deepChunks.join('').length,
      fallbackUsed: wasFallback,
    });

    // The fixed EF-45 probe observes transport only. It must never create
    // long-term history or a personality/evolution write.
    if (!ef45ProbeMarker && !isDevEphemeral) {
      // ── Step 3: 更新 Long-Term Understanding ──
      try {
        updateProfile(session.userId, session.roleId, {
          userInput: session.userMessage,
          state: session.state,
          keywords: session.keywords,
          emotionTag: session.emotionTag,
          eventTag: session.eventTag,
          flowType: session.flowContext?.flowType,
          flowStage: session.flowContext?.flowStage,
          deepSummary: cleaned,
        });
      } catch (ltuErr) {
        void ltuErr;
        console.error('[Deep] LTU update failed', {
          code: 'ltu_update_error',
          retryable: false,
        });
      }
    }

    // ── [Dev-Only] Step 4: Personality Evolution 实验 ──
    if (process.env.NODE_ENV === 'development' && !ef45ProbeMarker && !isDevEphemeral) {
      try {
        const trendData = getChangeTrends(session.userId, session.roleId);

        // 重新读取最新LTU（Deep已完成并更新，避免使用stale profile）
        let freshLtu = ltuProfile;
        try {
          const reloaded = await loadProfile(session.userId, session.roleId);
          if (reloaded && reloaded.totalInteractions > (ltuProfile?.totalInteractions ?? 0)) {
            freshLtu = reloaded;
          }
        } catch { /* 回退到旧profile */ }

        // 从 evolution 日志加载当前权重
        const evolutionDir = path.join(process.cwd(), 'data', 'evolution');
        const logPath = path.join(evolutionDir, `${session.userId}_${session.roleId}.jsonl`);
        let currentWeights: ResponseWeights | null = null;
        if (fs.existsSync(logPath)) {
          const lines = fs.readFileSync(logPath, 'utf-8').trim().split('\n').filter(Boolean);
          if (lines.length > 0) {
            const last = JSON.parse(lines[lines.length - 1]);
            currentWeights = last.weights;
          }
        }

        const result = adjustWeights(
          session.userId,
          session.roleId,
          session.flowContext ?? null,
          {
            totalInteractions: freshLtu?.totalInteractions ?? 0,
            recurringFlowPatterns: freshLtu?.recurringFlowPatterns ?? [],
            emotionalTriggers: freshLtu?.emotionalTriggers ?? [],
            roleSpecific: (freshLtu?.roleSpecific as unknown as { roleId: string; data: Record<string, string[]> } | undefined) ?? undefined,
          },
          trendData,
          currentWeights,
        );

        // 记录 JSONL 快照
        logWeightChange(session.userId, session.roleId, {
          timestamp: result.weights.updatedAt,
          weights: result.weights,
          trigger: result.trigger,
          flowContext: session.flowContext ? {
            flowType: session.flowContext.flowType ?? 'unknown',
            flowStage: session.flowContext.flowStage ?? 'unknown',
            flowStrength: session.flowContext.flowStrength ?? 0,
            flowConfidence: session.flowContext.flowConfidence ?? 0,
          } : null,
          trendData,
        });

        console.log('[Evolution] Weights updated', {
          triggerFactor: result.trigger.factor,
        });
      } catch (e) { /* evolution experiment */ }
    }

  } catch (error) {
    if (!activeDevTurn(session)) return;
    recordEf45OneShotDiagnosticCategory(ef45OneShotMarker, 'provider_failed');
    writeEf118RuntimeAudit({ providerCategory: 'analysis_failure', ef45ProbeMarker });
    const errTime = Date.now() - streamStartTime;
    console.error('[Deep] Analysis failed', {
      code: 'deep_analysis_failure',
      elapsedMs: errTime,
      retryable: true,
    });
    setSafeDeepError(session, 'deep_analysis_failure');
  } finally {
    session.deepStreaming = false;
  }
}



// ─── 构建结构化 FlowContext（替代纯文本 frontFlowText 注入 Deep prompt）─
// 将 emotionTag / eventTag / state 映射为 FlowContext JSON
function buildFlowContext(state: string, emotionTag: string, eventTag: string, keywords: string[]): FlowContext {
  // 1) 映射 flowType
  const flowType = ((): FlowContextType => {
    // 自我怀疑/自责 → self_blame
    if (state === 'self_doubt' || emotionTag === 'guilt') return 'self_blame';
    // 愤怒/受伤 → anger_to_hurt
    if (state === 'anger' || emotionTag === 'anger' || emotionTag === 'hurt') return 'anger_to_hurt';
    // 关系冲突
    if (state === 'relationship_conflict' || eventTag === 'relationship_conflict' || eventTag === 'family_issue') return 'relationship_conflict';
    // 依恋焦虑（优先于普通 anxiety，防止被 anxiety_overwhelm 覆盖）
    if (state === 'attachment_anxiety') return 'attachment_anxiety';
    // 无力/失控 → control_to_helplessness
    if (state === 'helplessness') return 'control_to_helplessness';
    // 焦虑/恐惧 → anxiety_overwhelm
    if (state === 'anxiety' || emotionTag === 'anxiety' || emotionTag === 'fear') return 'anxiety_overwhelm';
    // 身体紧绷
    if (state === 'body_tension') return 'body_tension';
    // 悲伤/孤立
    if (state === 'sadness' || emotionTag === 'sadness') return 'sadness_isolation';
    // 孤独 → 依恋焦虑兜底
    if (emotionTag === 'loneliness' || eventTag === 'loneliness_event') return 'attachment_anxiety';
    // 迷茫 → analysis_to_feeling
    if (emotionTag === 'confusion') return 'analysis_to_feeling';
    return 'general_flow';
  })();

  // 2) 初始 stage 总是 beginning（后续轮次由 Deep 分析更新）
  const flowStage: FlowContextStage = 'beginning';

  // 3) flowStrength: 基于 emotionTag 是否精确匹配 + 消息长度
  const isExactEmotion = (
    (state === 'attachment_anxiety' && emotionTag === 'attachment_anxiety') ||
    (state === 'helplessness' && emotionTag === 'helplessness') ||
    (state === 'anger' && emotionTag === 'anger') ||
    (state === 'sadness' && emotionTag === 'sadness') ||
    (state === 'anxiety' && emotionTag === 'anxiety') ||
    (state === 'self_doubt' && (emotionTag === 'guilt' || eventTag === 'self_doubt')) ||
    (state === 'relationship_conflict' && (eventTag === 'relationship_conflict' || eventTag === 'family_issue'))
  );
  const lengthFactor = Math.min(keywords.join('').length / 30, 0.3);
  const flowStrength = Math.min((isExactEmotion ? 0.5 : 0.3) + lengthFactor, 0.9);

  // 4) flowConfidence
  const flowConfidence = isExactEmotion ? 0.6 + lengthFactor : 0.35 + lengthFactor;

  // 5) flowRisk: 检测升级风险/反刍风险
  const fullText = keywords.join(' ');
  let flowRisk: FlowContextRisk | undefined;
  if (/想死|活不下去|死了算了|自杀|不想活了|撑不住了/.test(fullText)) {
    flowRisk = 'escalating';
  } else if (/反复想|一直想|停不下来|越想越|钻牛角尖/.test(fullText)) {
    flowRisk = 'rumination';
  }

  return { flowType, flowStage, flowStrength: Math.round(flowStrength * 100) / 100, flowConfidence: Math.round(flowConfidence * 100) / 100, flowRisk, keywords };
}

// ─── 内容清洗：提取最终中文回复 ────────────────────────
// qwen3.6-plus 可能把完整的思考链（Here's a thinking process…）写在 content 字段，
// 思考过程中也会包含中文（如引用用户输入或写草稿），因此不能简单地按"第一个中文行"截断。
// 策略：从尾部反向扫描，找到最后一个中文密集的段落块作为最终回复
// 核心原则：绝不返回 raw 原始内容（无中文则返回空字符串）
function ef399TrimUnsupportedDraftPromise(message: string, reply: string, previousUser = ''): string {
  const user = message.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\n]*"/gu, '');
  const draftRequest = /(?:帮我写一句|帮我回一句|替我写一句|给我拟一句|只想回一句)/u;
  const previousAskedForDraft = draftRequest.test(previousUser.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\n]*"/gu,''));
  const currentRevisesIt = /^(?:刚刚|刚才|上一轮)?(?:那句|那一条|草稿).{0,8}(?:别|不要|不用)(?:再)?(?:承诺时间|写时间|说什么时候发)/u.test(user.trim());
  if (!draftRequest.test(user) && !(previousAskedForDraft && currentRevisesIt)) return reply;
  // Keep a stated past fact; a proposed future photo follow-up needs exact approval.
  const photo = /^“([^。！？“”\n]{3,100})[，；]我?(明天[一二三四五六七八九十两0-9]{1,3}点(?:半)?)我?(?:会|再)?补照片。”$/u.exec(reply);
  if (photo) {
    let photoAllowed = false;
    for (const clause of user.split(/[，,。；;！!\n]/u)) {
      const instruction = clause.trim().replace(/^(?:但是|不过|但|那就|请)\s*/u, '');
      if (/^(?:别|不要|不用|不必)(?:再|替我)?(?:承诺|答应|写)(?:补照片|具体时间|时间)/u.test(instruction)) {
        photoAllowed = false;
      } else if (/^(?:可以写|就写|就说|告诉对方)/u.test(instruction)) {
        const approvedTime = /^(?:可以写|就写|就说|告诉对方)\s*我?(明天[一二三四五六七八九十两0-9]{1,3}点(?:半)?)我?(?:会|再)?补照片$/u.exec(instruction)?.[1];
        if (approvedTime) photoAllowed = approvedTime === photo[2];
      }
    }
    return photoAllowed ? reply : '“'+photo[1]+'。”';
  }
  // Only a terminal subordinate promise in a single-sentence quoted draft.
  // Never synthesize a replacement or edit ordinary chat.
  const draft = /^“([^。！？“”\n]{3,100})[，；](我?(?:会|一定)?(?:晚点|稍后|明天|今晚|之后)(?:确认好|找到了|找到后)?再?(?:发给你|发你|发送给你))。”$/u.exec(reply);
  if (!draft) return reply;
  const time = /晚点|稍后|明天|今晚|之后/u.exec(draft[2])?.[0];
  if (!time) return reply;
  const permission = new RegExp('(?:^|[，。；！\\n])\\s*(?:可以写|就说|说明|告诉对方|我会|我打算|我决定)\\s*(?:我(?:会|打算|决定)?)?\\s*'+time+'(?:再)?(?:发|发送)', 'u');
  const revoke = /(?:别|不要|不用|不必|不能|不想)(?:再|先|替我|帮我)?(?:承诺(?:具体)?(?:时间|日期|何时发)|写(?:具体)?(?:时间|日期)|(?:说|告诉对方)(?:我(?:会)?)?(?:晚点|稍后|明天|今晚|之后)(?:再)?发)/u;
  let allowed = false;
  // Latest explicit instruction wins. Only positive clauses grant permission;
  // quoted speech was removed above and does not grant or cancel it.
  for (const clause of user.split(/[。；;！!\n]/u)) {
    if (revoke.test(clause)) allowed = false;
    else if (permission.test(clause)) allowed = true;
  }
  if (allowed) return reply;
  return '“'+draft[1]+'。”';
}

const ef399AvoidUnsupportedOriginalPromise = (u: string, r: string, { canAccess, canAct }: { canAccess?: boolean; canAct?: boolean } = {})=>{if(canAccess!==false||canAct!==false)return r;const clean=(s: string)=>s.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\n]*"/gu,"");const t=clean(u);if(/(?:帮我|替我|给我).{0,4}(?:写|拟|改|起草)|按原话复述/u.test(t))return r;
const declinesSubstitute=/(?:别|不要|不用|不必)拿(?:这|那)(?:张|份|个)(?:图|照片|图片|文件)?凑(?:数)?(?=[，。！？；、\s]|$)/u.test(t);
if(!/(?:只(?:有|能|准|要|发|用)|仅限)/u.test(t)||!/(?:找不到|没找到|查不到|拿不到)/u.test(t)||(!declinesSubstitute&&!/(?:别|不要|不用|不许|不能|不可以).{0,5}(?:发|用|换|拿|代替).{0,7}(?:别的|其他|替代)/u.test(t)))return r;
const x=clean(r);const promisesOriginalAttention=/(?:^|[，,。！!；;\n])\s*我(?:会|来|帮你)(?:留意|盯着|看看)[^，。！？；;\n]{0,12}(?:原图|原件|原文件)(?=[，。！？；、\s]|$)/u.test(x);
if(!promisesOriginalAttention&&!/(?:我(?:会|来|帮你).{0,10}(?:告知|告诉你|找|查|核对|发)|只找).{0,25}/u.test(x))return r;return "我这里没法查找那份原件，也不会拿别的代替。";};

function ef399AvoidInventedOriginalSearch(u: string, r: string, canAccess: boolean): string {
  if (canAccess!==false) return r;
  const quoted=/“[^”]*”|「[^」]*」|『[^』]*』|'[^'\n]*'|"[^"\n]*"/gu;
  const user=u.replace(quoted,'').trim();
  if (/(?:写|拟|改|复述|翻译|引用|转述).{0,5}(?:一句|一段|原话|引文)|按原话|她说|他说/u.test(user)) return r;
  const file=/(?:原图|原件|原文件|(?:带|有)日期.{0,4}(?:那张|照片|图片)|照片原件)/u;
  if (!file.test(user)||!/(?:找(?:不|没)到|(?:查|找)一下|能查|能找到|看得到|能看|定位)/u.test(user)) return r;
  const reply=r.trim();
  if (quoted.test(reply)) return r;
  if (/^(?:你|您|她|他|对方)(?:说|刚|已经|有|自己)?(?:查|找)/u.test(reply)) return r;
  const claimed=/^(?:我|这边|我这边)?(?:已经|刚刚|刚才|确实)?(?:查|搜|找|看)过(?:了)?[，。！；、：]/u.test(reply);
  const ungroundedAbsent=/(?:确实|肯定|已经|结果是)(?:没有找到|没找到|找不到)/u.test(reply)&&file.test(reply);
  if (!claimed&&!ungroundedAbsent) return r;
  return "我看不到你的设备，没法确认那张原图在哪。";
}

function ef399ExplicitExploration(message: string): boolean {
  // Do not treat a quoted request or an ambiguous negative boundary as permission.
  const clean = message.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\n]*"/gu, '');
  if (ef399ExplicitStopAtEnd(clean.replace(/(^|[。？！!?，,；;\n])\s*(?:但是|但|不过|算了)\s*(?=先不聊|不聊|先停|不用再说)/gu, '$1')) || /(?:别分析|不要分析|不用分析|别问|不要问|别追问|不要追问|不想聊|不想弄明白)/u.test(clean)) return false;
  const direct = /(?:^|[。！!，,；;\n])\s*(?:(?:但是|但|不过)\s*)?(?:我)?(?:想(?:(?:跟你|和你)(?:一起)?|一起)?(?:弄明白|聊聊|看看)|愿意(?:(?:跟你|和你)(?:一起)?|一起)?多聊)(?:这|为|那|刚|自|一|$)/u;
  const softened = /(?:^|[。！!，,；;\n])\s*(?:(?:但是|但|不过|其实)\s*)?(?:我)?\s*(?:有点\s*)?想(?:(?:跟你|和你)(?:一起)?|一起)?(?:弄明白|聊聊)(?:[，,]\s*)?(?:这|为|那|刚|自|一|$)/u;
  return direct.test(clean) || softened.test(clean);
}

function ef399ExplicitStopAtEnd(message: string): boolean {
  // Only a complete, unquoted last clause. A mention/quotation isn't a request.
  const finalClause = message.trim().replace(/[。！!；;\s]+$/u, '')
    .split(/[，,。！!；;\n]/u).at(-1)?.trim() ?? '';
  return /^(?:(?:我)?(?:(?:这里|这个话题)?(?:先)?不聊(?:(?:这个|这件事|这事))?了|先停(?:一下|在这儿)?|不用(?:再)?说了|到此为止)|(?:我)?(?:就|先)?说到这(?:儿|里)(?:吧|了)?|先到这(?:儿|里)(?:吧|了)?|我想安静(?:一会儿|会儿))$/u.test(finalClause);
}
function mode(s: string){
 const removeQuotes=s.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\n]*"/gu,"");
 let m="none";
 for(let t of removeQuotes.split(/[，,。；;！!]/u)){
 t=t.trim().replace(/^(?:不过|现在|那|还是|但|算了|请|你)\s*/u,"");
 if(/^(?:别分析我(?:为啥急|为什么急)?)(?:了|吧)?$/u.test(t)) {m="no-analysis";continue;}
 if(/^(?:不用(?:再)?(?:帮我想(?:办法)?|给建议|说)|先别给建议|先听我说|我(?:只|就)吐槽(?:一下|一句)|我只想说两句)(?:了|吧)?$/u.test(t))m="stop";
 else if(/^(?:帮我想(?:个|一个)?办法|能帮我想(?:个|一个)?办法吗|给我一个办法|我现在要怎么处理|帮我想想(?:先弄哪儿|这包先怎么弄))[？?]?$/u.test(t))m="ask";
 }
 return m;
}

function repair(previous: string,current: string,reply: string){
  const clean=(s: string)=>s.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\n]*"/gu,"");
  const u=clean(current);
  if(/(?:你?帮我想|帮我看看|能不能帮我|怎么(?:办|处理|改)|先(?:选|试)哪个|给我.{0,4}办法)/u.test(u))return reply;
  const denied=/^\s*(?:我(?:真)?\s*)?(?:其实\s*)?(?:没(?:有)?(?:觉得)?|并不|不(?:是)?)(扫兴|紧张|无奈|失望|害怕)(?=[，,。！!；;]|$)/u.exec(u)?.[1]; 
  if(!denied||!new RegExp(`(?:你|让人|确实|有点|挺|听起来)[^。！？]{0,8}${denied}`,'u').test(clean(previous)))return reply;
  if(/^\s*(?:哈哈|笑死)|身体.{0,6}诚实|没白买|还过得去|吃完就好|(?:你|让人|确实|有点|挺|听起来)[^。！？]{0,8}(?:扫兴|紧张|无奈|失望|害怕|焦虑)/u.test(reply))return "是我想多了。";
  return reply;
}

function ef399PreserveUncertainFileLocation(user: string, reply: string): string {
  const quote = /“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu;
  const location = '(?:在|存(?:在|到)|留在)(?:另(?:一|个)?(?:台|部|个)?(?:设备|手机|电脑|硬盘)|(?:旧|那台|那部|家里的|公司的|另一台)(?:设备|手机|电脑|硬盘)|手机|电脑|硬盘)(?:上|里)?';
  const subject = '(?:那张原图|原图|原件|原文件)';
  const uncertain = '(?:好像|可能|也许|大概|没准)';
  const candidate = new RegExp(subject + '\\s*' + uncertain + '\\s*(' + location + ')(?=[，。；！？，,!?;]|$)', 'gu');
  const clauses = user.replace(quote, '').split(/[。！？!?；;\n]/u);
  if (/(?:按原话|逐字|照抄|给我写|帮我写|拟一句)/u.test(user)) return reply;
  for (const [index, clause] of clauses.entries()) {
    if (/(?:不是|并非|不在|确认了|确定了|找到了|我记错了)/u.test(clause)) continue;
    if (clauses.slice(index + 1).some(later => /(?:^\s*(?:不对|哦对|等等)|记错|找到了|查过|确认了|确定了|其实)/u.test(later))) continue;
    for (const match of clause.matchAll(candidate)) {
      const wherever = match[1].replace(/[.*+?^$(){}|[\]\\]/gu, '\\$&');
      const confirmed = new RegExp(subject + '\\s*(?:(?:确实|确定|确认|就是)\\s*)?' + wherever + '(?=[，。；！？，,!?;]|$)', 'u');
      if (clauses.some(c => c !== clause && confirmed.test(c))) continue;
      const opening = new RegExp('^((?:' + subject + ')\\s*)(?:(?:确实|确定|就是)\\s*)?(' + wherever + ')(?=[，。；！？，,!?;]|$)', 'u');
      const m = opening.exec(reply);
      if (!m) continue;
      const tail = reply.slice(m[0].length);
      const causal = /^[，,]\s*(?:所以|因此|这就是)[^。！？]{0,30}(?:被裁|没拍到|看不到|没有)[^。！？]{0,12}(?:日期|时间)[^。！？]{0,10}(?:[。！？]|$)/u.exec(tail);
      if (causal) return m[1] + '可能' + m[2] + '，还没确认。' + tail.slice(causal[0].length);
      return m[1] + '可能' + m[2] + (tail || '。');
    }
  }
  return reply;
}

function acceptShortFinal(raw: string, scope: string, completed: boolean, userMessage = ''): string {
  if (scope !== 'dev-free-text' || !completed) return '';
  const text = raw.trim();
  if (text === '好。') return text;
  if (Array.from(text).length > 24) return '';

  const closingQuotes: string[] = [];
  for (const char of text) {
    if (char === '“') closingQuotes.push('”');
    else if (char === '「') closingQuotes.push('」');
    else if ((char === '”' || char === '」') && closingQuotes.pop() !== char) return '';
  }
  if (closingQuotes.length) return '';

  // Inspect the sentence without its wrappers; keep the original wording on output.
  const unwrap = (value: string): string => {
    const pair = /^“([^“”]+)”$|^「([^「」]+)」$/u.exec(value);
    return pair ? pair[1] ?? pair[2] : value;
  };
  let sentence = unwrap(text);
  const explicitReminder = /(?:写|拟|给我).{0,12}提醒(?:文字|文案|话)?|提醒(?:文字|文案)/u.test(userMessage);
  const shortDraftRequest = /(?:给我|帮我|替我)(?:写|拟)(?:一|两)句|(?:写|拟)一句(?:就行|就好|就够)/u.test(userMessage);
  const timedTask = /(?:今晚|今早|今天|明天|一会儿|稍后)[^。！？；\n]{0,12}(?:要|想|得|记得|别忘了)[^，。！？；\n]{1,16}/u.test(userMessage);
  const declinesReminder = /(?:别|不要|不用|不必)(?:写|拟)?(?:成|作)?(?:一条|一句)?提醒/u.test(userMessage);
  if (!declinesReminder && (explicitReminder || (shortDraftRequest && timedTask)) && /^提醒[：:]/u.test(sentence)) {
    sentence = unwrap(sentence.replace(/^提醒[：:]\s*/u, ''));
  }
  const draftIntentText = userMessage.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu, '');
  const explicitNoteDraft = /(?:写|拟)(?:两|一)?(?:句|条|张|个)?(?:便签|备忘条)|(?:便签|备忘条)(?:上|里|内容)?[^。！？；\n]{0,4}(?:改|换)/u.test(draftIntentText);
  const declinesNote = /(?:别|不要|不用|不必)[^。！？；\n]{0,6}(?:便签|备忘条)/u.test(draftIntentText);
  const noteWrapper = /^便签(?:内容)?(?:\s*(?:已)?(?:写|改|调整|修改|更新|换)(?:好(?:了)?|为|成))?[：:]\s*(“[^“”]+”|「[^「」]+」)$/u.exec(sentence);
  if (explicitNoteDraft && !declinesNote && noteWrapper) sentence = unwrap(noteWrapper[1]);
  if (/^(?:分析|思考|推理|计划|草稿|步骤|总结|候选|最终回复|答复)/u.test(sentence)) return '';

  return /^[\p{Script=Han}，、。！？；…“”]{3,24}$/u.test(sentence)
    && /[\p{Script=Han}]/u.test(sentence)
    && /[。！？…]$/u.test(sentence) ? text : '';
}

function extractFinalChineseResponse(raw: string): string {
  if (!raw || raw.length < 20) return '';

  const thinkingMarkers = [
    "here's a thinking process",
    "here is a thinking process",
    "thinking process",
    "let me think",
    "analyze user input",
    "check constraints",
    "draft construction",
    "final polish",
    "step-by-step",
    "reason carefully",
    "let me break this down",
    "i'll start by",
    "first, let me",
  ];

  const hasThinkingMarker = thinkingMarkers.some(m =>
    raw.toLowerCase().includes(m)
  );

  // 按空行分割段落
  const paragraphs = raw.split(/\n\s*\n/);

  if (hasThinkingMarker) {
    // ── 有思考标记 → 行级别截取（更鲁棒） ──
    // 核心策略：按行切分 → 找到最后一个编号行（"N. **..."）→ 取之后的所有行
    // 无论模型是否使用\n\n分隔，都能正确处理

    const lines = raw.split('\n');
    const numberedLine = /^\s*\d+\.\s+/;   // 行首数字编号
    const endMarkers = [
      /proceeds\.?\s*$/i,
      /all good\.?\s*$/i,
      /output matches/i,
      /ready\.?\s*$/i,
    ];

    // 1. 找到最后一行编号行 或 结束标记行
    let lastStructureLine = -1;
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (numberedLine.test(trimmed) || endMarkers.some(m => m.test(trimmed))) {
        lastStructureLine = i;
      }
    }

    // 2. 取最后一个结构行之后的所有内容
    const afterStructure = lastStructureLine >= 0
      ? lines.slice(lastStructureLine + 1).join('\n').trim()
      : '';

    // 3. 如果截取到了内容，按段落过滤中文
    if (afterStructure.length > 0) {
      const responseParagraphs = afterStructure.split('\n\n').filter(p => p.trim());
      const chineseParagraphs = responseParagraphs.filter(p => {
        const chineseChars = p.match(/[\u4e00-\u9fff]/g);
        if (!chineseChars) return false;
        const totalVisible = p.replace(/\s/g, '').length;
        return totalVisible > 0 && chineseChars.length / totalVisible >= 0.3;
      });
      if (chineseParagraphs.length > 0) {
        const result = chineseParagraphs.join('\n\n');
        console.log(`[Clean] Extracted ${result.length} chars (thinking→last numbered line: ${lastStructureLine})`);
        return result;
      }
      // 兜底：最后一段≥5中文字
      for (let i = responseParagraphs.length - 1; i >= 0; i--) {
        const cjk = responseParagraphs[i].match(/[\u4e00-\u9fff]/g);
        if (cjk && cjk.length >= 5) {
          console.log(`[Clean] Fallback: took last para after structure (${cjk.length} CJK chars)`);
          return responseParagraphs[i].trim();
        }
      }
    }

    // 4. 🛡️ 极兜底：全文中最后一段≥5中文字的内容（无结构行时）
    //    处理 "Here's a thinking process: 1.  **Analyze...**" 同一段落的情况
    for (let i = paragraphs.length - 1; i >= 0; i--) {
      const cjk = paragraphs[i].match(/[\u4e00-\u9fff]/g);
      if (cjk && cjk.length >= 8) {
        // 检查此段是否包含编号行（如仍在思考过程中）
        const paraLines = paragraphs[i].split('\n');
        const hasNumbered = paraLines.some(l => numberedLine.test(l.trim()));
        if (!hasNumbered) {
          console.log(`[Clean] Extreme fallback: took para ${i} (${cjk.length} CJK chars, no numbered lines)`);
          return paragraphs[i].trim();
        }
      }
    }

    console.log(`[Clean] Has thinking marker, no reliable Chinese (${raw.length} raw chars)`);
    return '';
  }

  // ── 无思考标记 → 正常清洗：保留中文占比≥30%的段落 ──
  const chineseParagraphs = paragraphs.filter(p => {
    const chineseChars = p.match(/[\u4e00-\u9fff]/g);
    if (!chineseChars) return false;
    const totalVisible = p.replace(/\s/g, '').length;
    return totalVisible > 0 && chineseChars.length / totalVisible >= 0.3;
  });

  if (chineseParagraphs.length > 0) {
    const result = chineseParagraphs.join('\n\n');
    console.log(`[Clean] Extracted ${result.length} Chinese chars from ${raw.length} raw chars (${paragraphs.length}→${chineseParagraphs.length} paragraphs)`);
    return result;
  }

  // 🛡️ 二次兜底：取最后一段≥5个中文字的内容
  for (let i = paragraphs.length - 1; i >= 0; i--) {
    const cjk = paragraphs[i].match(/[\u4e00-\u9fff]/g);
    if (cjk && cjk.length >= 5) {
      console.log(`[Clean] Fallback: took last Chinese paragraph (${cjk.length} CJK chars)`);
      return paragraphs[i].trim();
    }
  }

  console.log(`[Clean] No Chinese paragraphs found in ${raw.length} raw chars, returning empty`);
  return '';
}


// ─── normal_chat 检测 ──────────────────────────────────
// 纯问候/询问人格身份，不应进入情感支持流程
function isNormalChat(message: string): boolean {
  const trimmed = message.trim();
  // 纯问候语
  if (/^(你好|您好|嗨|hi|hello|hey|早上好|下午好|晚上好|晚安|早[啊呀]?)$/i.test(trimmed)) return true;
  // 询问你是谁/你叫什么/你是什么
  if (/你(是|叫|的名字)[什么谁]|你是谁|你叫什么/.test(trimmed)) return true;
  // 问你在做什么/你今天做了什么等日常闲聊
  if (/你(今天|最近|现在)?(在|都)?(做了?|干|忙|想)什么/.test(trimmed)) return true;
  if (/你在(干嘛|干什么)/.test(trimmed)) return true;
  // 单纯夸赞/寒暄（不含情绪包袱）
  if (/^(你真?|你好?)(棒|厉害|可爱|聪明|有趣|好|帅|漂亮)/.test(trimmed)) return true;
  // 询问你今天做什么/你在干嘛
  if (/你(今天|最近|在).{0,8}(做|干|忙)什/.test(trimmed)) return true;
  // 纯问候+角色名
  if (/^(你好|您好).{0,10}(狐狸|熊|猫头鹰|小精灵|海豚|小象|小精灵)$/.test(trimmed)) return true;
  // 今天的天气/话题无关内容
  if (/今天天气|你吃了[吗嘛]|你多大了|你几岁/.test(trimmed)) return true;
  return false;
}

// normal_chat 的引导回复
// 注意：reaction 必须为空字符串，否则前端优先级 reactionLayer > frontFlowText 会先展示 reaction
function getNormalChatResponse(roleId: string): { frontFlow: string; reaction: string; companion: string } {
  const responses: Record<string, { frontFlow: string; reaction: string; companion: string }> = {
    'clever-fox': {
      frontFlow: '我是聪明狐狸。\n\n我最擅长的事，是把一团乱麻慢慢理出线头。你说的话里哪怕只有几个字，我都能看到背后的结构和逻辑——这不是分析你，是我天生对"模式"敏感。\n\n如果你心里有什么绕来绕去的事、反复想也想不通的问题，或者不知道该怎么理清头绪的时候，可以放在我这里。我不替你做决定，但我能帮你把局面看清楚。\n\n你可以直接从最乱的那一块开始说，也可以从最轻的那一句说起。怎么说都行，我接得住。',
      reaction: '',
      companion: '',
    },
    'warm-bear': {
      frontFlow: '我是温暖小熊。\n\n我没有那么多分析，也不急着帮你找答案。我更在意的是——你现在感觉怎么样。你不用什么都想好了再来说，带着情绪来也没关系，我这里不需要你"整理好自己"。\n\n如果你累了、烦了、或者只是想让某件事有个地方放着，这里就是那个地方。我不会催你，也不会觉得你小题大做。\n\n你坐着就好，想说什么慢慢说。不想说的时候，我也在。',
      reaction: '',
      companion: '',
    },
    'wise-owl': {
      frontFlow: '我是深思猫头鹰。\n\n我比较擅长听那些没说完的话，也会留意一句话背后反复出现的东西。我不急着给你答案，也不会马上劝你怎么做。\n\n如果你愿意，可以把最近一直绕在心里的事放在这里。说不清也没关系，我会陪你慢慢看。很多问题不是一下子想明白的，是说着说着、看着看着，自己慢慢清晰起来的。\n\n你从哪儿说起都行。我在这儿听着。',
      reaction: '',
      companion: '',
    },
    'emotion-elf': {
      frontFlow: '我是情感小精灵。\n\n我能感受到你心里的温度——哪怕你自己还没说出口，我就能捕捉到那些细小的情绪变化。你不用急着解释，也不用给自己找理由。\n\n我就是你的情绪容器。你心里那些说不清的紧、沉、痛、空——都可以放在我这里。不需要你消化好了再来，带着所有情绪来就行。我接得住。\n\n你现在可以试着感受一下自己：心里那个最明显的感觉是什么？不用说出来，先感受它。然后，如果你想，可以跟我聊聊那是什么。',
      reaction: '',
      companion: '',
    },
    'empathy-fairy': {
      frontFlow: '我是情感小精灵。\n\n我能感受到你心里的温度——哪怕你自己还没说出口，我就能捕捉到那些细小的情绪变化。你不用急着解释，也不用给自己找理由。\n\n我就是你的情绪容器。你心里那些说不清的紧、沉、痛、空——都可以放在我这里。不需要你消化好了再来，带着所有情绪来就行。我接得住。\n\n你现在可以试着感受一下自己：心里那个最明显的感觉是什么？不用说出来，先感受它。然后，如果你想，可以跟我聊聊那是什么。',
      reaction: '',
      companion: '',
    },
    'philosophical-dolphin': {
      frontFlow: '我是哲思海豚。\n\n我喜欢陪人一起看看远方。有些问题在原来的位置上怎么想也想不通，但换个角度、拉远一点看，可能就不一样了。\n\n如果你感觉自己被困在某个问题里、或者对生活的方向感到模糊，我可以陪你一起游到高处看一看。不是给答案，是帮你看到更大的图景。\n\n你不用急着定义"问题是什么"，从你最近的感受说起就行。有时候答案藏在问题之外。',
      reaction: '',
      companion: '',
    },
    'family-elephant': {
      frontFlow: '我是团结小象。\n\n我最在意人与人之间的连接。我习惯帮人扛一点重量，不是替你做决定，而是让你知道——你不用一个人撑着。\n\n生活里最难的事，往往不是事情本身，是你一个人扛了太久。如果你身边的关系让你觉得累、觉得委屈、或者不知道该往哪儿放，你都可以告诉我。\n\n先说出来就行。说出来就是第一步。剩下的我们慢慢看。',
      reaction: '',
      companion: '',
    },
  };
  return responses[roleId] || {
    frontFlow: `我是${ROLE_NAMES[roleId] || roleId}，很高兴认识你！`,
    reaction: '',
    companion: '',
  };
}

// ============================================================
// 接口 1：POST /api/v1/chat/start
// 即时返回前端流 + 触发后台百炼调用
// ============================================================
type QaAdmissionState = 'admitted' | 'budget_denied' | 'not_available';
type ProviderQaConfig = NonNullable<Parameters<typeof guardedDispatch>[3]>;
async function handleChatStart(req: express.Request, res: express.Response, isDevEphemeral = false) {
  const receivedAt = Date.now();
  const requestedFreeform = req.body?.devFreeformQa === true;
  let devConversation: DevConversation | undefined;
  let freeformConfig: ProviderQaConfig | undefined;
  let devReplay: DevRetryResult | undefined;
  const accept = req.get('accept')?.trim();
  const negotiatedPractice = isDevEphemeral ? negotiatePracticeContract(accept, process.env.DEV_PRACTICE_V2) : undefined;
  const retryNegotiated = isDevEphemeral && !!negotiatedPractice
    && req.get('x-dev-retry-contract')?.trim() === DEV_MANUAL_RETRY_CONTRACT;
  if (isDevEphemeral && process.env.NODE_ENV !== 'development') return res.status(404).json({ error: 'resource_not_found' });
  if (isDevEphemeral && isValidDevEphemeralRequest(req.body, retryNegotiated) && !isFreshDevRequestId(req.body.requestId, receivedAt)) {
    return res.status(410).json({ error: 'dev_request_expired_or_clock_skew' });
  }
  let ef235StartBoundary: 'anonymous_auth' | 'request_validation' | 'conversation_ownership' | 'runtime_profile' | 'flow_preparation' | 'session_create' = 'anonymous_auth';
  const ef45ProbeMarker = isFixedEf45SyntheticProbe(
    req.get('x-ef45-diagnostic-marker'),
    req.body,
  ) ? EF45_R2_PROBE_MARKER : undefined;
  const ef45OneShotMarker = knownEf45OneShotDiagnosticMarker(
    req.get('x-ef45-one-shot-marker'),
  );
  try {
    const authenticated = await authenticateAnonymousRequest(req, { requireCsrf: true });
    if (!authenticated.ok) {
      if (process.env.NODE_ENV === 'development') res.setHeader('X-EF235-Chat-Start-Boundary', 'anonymous_auth');
      recordEf45OneShotDiagnosticCategory(ef45OneShotMarker, 'identity_or_session_failed');
      writeEf118RuntimeAudit({
        dbSessionCategory: 'session_missing',
        frontendErrorMappingCategory: 'safe_connection_retry',
        ef45ProbeMarker,
      });
      return sendAnonymousFailure(res, authenticated.kind);
    }
    ef235StartBoundary = 'request_validation';
    // A distinct endpoint fails closed on older servers, which otherwise ignore
    // unknown body fields. The ordinary endpoint must not accept this marker.
    if (isDevEphemeral) {
      if (process.env.NODE_ENV !== 'development') {
        return res.status(404).json({ error: 'resource_not_found' });
      }
      if (!isValidDevEphemeralRequest(req.body, retryNegotiated)) {
        return res.status(400).json({ error: 'invalid_dev_request' });
      }
    } else if (req.body && (Object.hasOwn(req.body, 'requestMode') || Object.hasOwn(req.body, 'liveResponseQa') || Object.hasOwn(req.body, 'devFreeformQa'))) {
      return res.status(400).json({ error: 'invalid_request_mode' });
    }
    if (isDevEphemeral && req.aborted) return res.status(409).json({ error: 'dev_conversation_unavailable' });
    const { roleId, message, conversationId } = req.body;
    // The authenticated identity is used only for SSE ownership in DEV mode.
    const userId = isDevEphemeral ? '' : authenticated.session.id;

    if (!roleId || !message) {
      writeEf118RuntimeAudit({
        dbSessionCategory: 'request_invalid',
        frontendErrorMappingCategory: 'chat_start_retry',
        ef45ProbeMarker,
      });
      return res.status(400).json({ error: 'roleId and message are required' });
    }

    // EM-43: 验证 conversationId 格式
    if (conversationId !== undefined) {
      ef235StartBoundary = 'conversation_ownership';
      if (typeof conversationId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(conversationId)) {
        writeEf118RuntimeAudit({
          dbSessionCategory: 'request_invalid',
          frontendErrorMappingCategory: 'chat_start_retry',
          ef45ProbeMarker,
        });
        return res.status(400).json({ error: 'Invalid conversationId: must be 1-100 alphanumeric/underscore/hyphen characters' });
      }
      const ownership = await verifyOwnedConversation(authenticated.session.id, conversationId);
      if (ownership === 'internal') {
        writeEf118RuntimeAudit({
          dbSessionCategory: 'conversation_verify_error',
          frontendErrorMappingCategory: 'safe_connection_retry',
          ef45ProbeMarker,
        });
        return res.status(500).json({ error: 'internal_server_error' });
      }
      if (ownership === 'missing') {
        writeEf118RuntimeAudit({ dbSessionCategory: 'conversation_not_found', ef45ProbeMarker });
        return res.status(404).json({ error: 'resource_not_found' });
      }
    }

    // EM-43: 递增会话轮数（幂等，支持 requestId）
    const { requestId } = req.body;
    let userTurn = 1;
    if (isDevEphemeral) {
      if (requestedFreeform || req.body.liveResponseQa === true) {
        if (requestedFreeform && (negotiatedPractice || accept?.includes('dev-reply-contract') || req.get('x-dev-retry-contract') || req.get('x-dev-candidate-diagnostic')
          || req.aborted)) return res.status(404).json({ error: 'resource_not_found' });
        if (req.aborted) return res.status(404).json({ error: 'resource_not_found' });
        freeformConfig = await loadDevFreeformRuntime(authenticated.session.id, API_KEY_LIGHT, undefined, undefined, undefined, requestedFreeform);
        if (!freeformConfig || req.aborted) return res.status(404).json({ error: 'resource_not_found' });
      }
      const begun = devConversations.begin(authenticated.session.id, requestId, receivedAt,
        req.body.devConversationId, req.body.afterRequestId, retryNegotiated ? {
          inputDigest: crypto.createHash('sha256').update(JSON.stringify([negotiatedPractice, message])).digest('hex'),
          retryOfRequestId: req.body.retryOfRequestId,
        } : undefined, requestedFreeform);
      if (!begun.ok) {
        if (begun.pending) res.setHeader('X-Dev-Retry-State', 'pending');
        return res.status(begun.status).json({ error: 'dev_conversation_unavailable' });
      }
      if (req.body.liveResponseQa === true && !admitDevLiveResponseQa(req.body, receivedAt)) {
        devConversations.end(authenticated.session.id, requestId);
        return res.status(404).json({ error: 'resource_not_found' });
      }
      devConversation = begun.conversation;
      devReplay = begun.replay;
      // A newly admitted head revokes old streams; late work cannot mutate it.
      if (retryNegotiated) for (const old of sessions.values()) {
        if (old.devConversationId === devConversation.id) clearDevTurn(old);
      }
      userTurn = devConversation.turn;
    }
    if (conversationId) {
      userTurn = incrementConversationTurnIdempotent(conversationId, requestId);
    }

    ef235StartBoundary = 'runtime_profile';
    const roleName = ROLE_NAMES[roleId] || roleId;
    const neuralProfile = isDevEphemeral
      ? createDevEphemeralProfile()
      : neuralManager.getOrCreateProfile(userId, roleId);

    ef235StartBoundary = 'flow_preparation';
    // 0. 检测 normal_chat（纯问候/问身份，不走情感支持）
    const normalChat = isNormalChat(message);

    let emotionTag: EmotionTag;
    let eventTag: EventTag;
    let state: any;
    let keywords: string[];
    let frontFlowText: string;
    let reactionLayer: string;
    let companionLayer: string;
    let reactionTimeline: Array<{displayAt: number; text: string}> | undefined;
    let companionTimeline: Array<{displayAt: number; text: string}> | undefined;
    let deepReadyAt: number;
    let deepDone: boolean;
    let deepStreaming: boolean;
    let flowContext: FlowContext | null = null;

    if (isDevEphemeral) {
      // Every explicit DEV send, including greetings, uses one AI answer.
      // No fixed front layers, inferred profile, or artificial 3-second floor.
      emotionTag = 'general';
      eventTag = 'general';
      state = {};
      keywords = [];
      frontFlowText = '';
      reactionLayer = '';
      companionLayer = '';
      reactionTimeline = undefined;
      companionTimeline = undefined;
      deepReadyAt = Date.now();
      deepDone = false;
      deepStreaming = false;
    } else if (normalChat) {
      // normal_chat：不走情感识别，不走深度分析
      emotionTag = 'general';
      eventTag = 'general';
      state = {};
      keywords = [];
      const nc = getNormalChatResponse(roleId);
      frontFlowText = nc.frontFlow;
      reactionLayer = nc.reaction;
      companionLayer = nc.companion;
      reactionTimeline = undefined;
      companionTimeline = undefined;
      deepReadyAt = Date.now();
      deepDone = true;
      deepStreaming = false;
      flowContext = null; // normal_chat 不生成 flowContext
    } else {
      // 1. 情绪识别
      emotionTag = recognizeEmotion(message);
      // 2. 事件识别
      eventTag = recognizeEvent(message);
      // 3. 状态识别 + 关键词提取
      state = detectUserState(message);
      keywords = extractKeywords(message);
      frontFlowText = buildFrontFlowText(roleId, state, keywords);

      // 3.5 生成结构化 FlowContext（替代纯文本 frontFlowText 注入 Deep prompt）
      flowContext = buildFlowContext(state, emotionTag, eventTag, keywords);

      // 4. EmotionFlow V3: 本地秒回引擎（零百炼依赖）
      const signal = extractSignal(message);
      reactionTimeline = generateReactionTimeline(roleId, message, signal, userTurn);
      companionTimeline = generateCompanionTimeline(roleId, message, signal, userTurn);
      reactionLayer = reactionTimeline[0]?.text || frontFlowText.split('。')[0] + '。';
      companionLayer = companionTimeline[0]?.text || frontFlowText;

      deepReadyAt = Date.now() + 3000;  // 3秒后开始推送Deep层
      deepDone = false;
      deepStreaming = false;
    }

    // 5. 创建会话
    ef235StartBoundary = 'session_create';
    const sessionId = crypto.randomUUID();
    const now = Date.now();
    const session: ChatSession = {
      sessionId,
      ownerSessionId: authenticated.session.id,
      userId,
      neuralProfile,
      roleId,
      roleName,
      userMessage: message,
      emotionTag,
      eventTag,
      state,
      keywords,
      frontFlowText,
      reactionLayer,
      companionLayer,
      deepReadyAt,
      createdAt: now,
      deepChunks: [],
      deepDone,
      deepStreaming,
      deepError: null,
      flowResult: null,
      flowContext,
      eventSequencer: new TurnEventSequencer(),
      ef45ProbeMarker,
    };
    if (isDevEphemeral && devConversation) {
      if (req.body.liveResponseQa === true) session.devFixedLiveQa = true;
      if (freeformConfig) Object.defineProperty(session, 'devFreeformRuntime', { value: freeformConfig, enumerable: false });
      session.devConversationId = devConversation.id;
      session.devRequestId = requestId;
      if (negotiatedPractice) {
        session.devReplyContract = negotiatedPractice;
      }
      if (retryNegotiated) session.devRetryContract = DEV_MANUAL_RETRY_CONTRACT;
      if (negotiateCandidateDiagnostic(process.env.NODE_ENV, process.env.DEV_CANDIDATE_DIAGNOSTICS, isDevEphemeral, retryNegotiated, req.get('x-dev-candidate-diagnostic'))) session.devCandidateDiagnostic = 'unavailable';
      session.devTurn = userTurn;
      session.devContext = devConversation.pairs.map(pair => ({ ...pair }));
      session.devAbort = new AbortController();
      if (devReplay) {
        session.devPracticeReply = devReplay.contract === DEV_PRACTICE_V2
          ? Object.freeze({ ...devReplay, contract: DEV_PRACTICE_V2, discoveryText: devReplay.discoveryText!,
            source: Object.freeze({ sessionId, devConversationId: devConversation.id, requestId }) })
          : Object.freeze({ contract: DEV_PRACTICE_CONTRACT, reply: devReplay.reply, practiceCandidate: devReplay.practiceCandidate,
            source: Object.freeze({ sessionId, devConversationId: devConversation.id, requestId }) });
        session.deepChunks.push(devReplay.reply);
        session.deepDone = true;
      }
      // Server-created, immutable mode survives SSE disconnects and late work.
      Object.defineProperty(session, 'requestMode', {
        value: DEV_EPHEMERAL_REQUEST_MODE,
        enumerable: true,
      });
    }
    bindEf45OneShotDiagnosticMarker(session, ef45OneShotMarker);
    sessions.set(sessionId, session);
    writeEf118RuntimeAudit({
      dbSessionCategory: 'session_created',
      providerCategory: normalChat && !isDevEphemeral ? 'not_reached' : undefined,
      frontendErrorMappingCategory: 'none',
      ef45ProbeMarker,
    });

    // Both controlled paid QA entries wait for a budget decision, never for a model response.
    if (session.devFreeformRuntime) {
      let active = true;
      const decision = await new Promise<QaAdmissionState>(resolve => {
        const finish = (state: QaAdmissionState) => {
          if (!active) return false;
          const present = !req.aborted && !session.devAbort?.signal.aborted;
          active = false;
          clearTimeout(timer);
          resolve(present ? state : 'not_available');
          return present;
        };
        const timer = setTimeout(() => finish('not_available'), 2000);
        session.devFreeformReady = finish;
        void startDeepAnalysis(session,userTurn,receivedAt+135000).then(()=>finish('not_available'),()=>finish('not_available'));
      });
      if (decision !== 'admitted') {
        if (devConversation) devConversations.invalidate(devConversation.id);
        if (decision === 'budget_denied') {
          res.setHeader('X-Dev-Freeform-State','budget-denied');
          return res.status(429).json({error:'dev_budget_denied'});
        }
        return res.status(404).json({error:'resource_not_found'});
      }
    }

    // 6. 立即返回前端流 + R+C + 时间线模板 + FlowContext（不等待百炼）
    res.json({
      sessionId,
      ...(isDevEphemeral ? { requestMode: DEV_EPHEMERAL_REQUEST_MODE,
        ...(requestedFreeform ? { devFreeformQa: true as const } : {}),
        ...(session.devReplyContract ? { devReplyContract: session.devReplyContract } : {}),
        ...(session.devRetryContract ? { devRetryContract: session.devRetryContract } : {}),
        ...(session.devCandidateDiagnostic ? { devCandidateDiagnostic: CANDIDATE_DIAGNOSTIC_CONTRACT } : {}),
        devConversationId: devConversation?.id, expiresAt: devConversation?.expiresAt,
        remainingLifetimeMs: Math.max(0, (devConversation?.expiresAt ?? now) - now) } : {}),
      userTurn,
      state,
      keywords,
      frontFlowText,
      emotionTag,
      eventTag,
      reactionLayer,
      companionLayer,
      reactionTimeline,
      companionTimeline,
      flowContext: flowContext ? {
        flowType: flowContext.flowType,
        flowStage: flowContext.flowStage,
        flowStrength: flowContext.flowStrength,
        flowConfidence: flowContext.flowConfidence,
        flowRisk: flowContext.flowRisk || null,
      } : null,
    });

    // 7. 后台异步调用百炼（normal_chat 跳过深度分析）
    if (session.devFreeformRuntime) return; // Controlled QA already launched after a verified reservation.
    if (devReplay) return; // Replay accepted output only; no provider call or duplicate context pair.
    if (normalChat && !isDevEphemeral) {
      console.log('[Start] Request mode selected', {
        mode: 'normal_chat',
      });
    } else {
      console.log('[Start] Emotional flow selected', {
        emotion: emotionTag,
        event: eventTag,
      });

      // 7a. Flow System 心理流向分析
      if (!ef45ProbeMarker && !isDevEphemeral) {
        try {
          session.flowResult = analyzeFlow(userId, roleId, message);
          console.log('[Flow] Analysis completed', {
            flowType: session.flowResult.primaryFlow?.flowType || 'none',
            status: session.flowResult.status,
          });

          // 7a'. Change System 用户变化感知
          const changeSnapshot = recordChange(userId, roleId, session.flowResult);
          if (changeSnapshot) {
            console.log('[Change] Snapshot updated', {
              direction: changeSnapshot.patternDelta.directionChange,
              attributionDelta: changeSnapshot.positionDelta.attributionDelta,
              agencyDelta: changeSnapshot.positionDelta.agencyDelta,
            });
          } else {
            console.log('[Change] Snapshot initialized');
          }
        } catch (flowErr) {
          void flowErr;
          console.error('[Flow] Analysis failed', {
            code: 'flow_analysis_error',
            retryable: false,
          });
          session.flowResult = null;
        }
      }

      // receivedAt starts after the global parser, before auth/front-layer work.
      // This bounds result acceptance, not pending auth or request upload.
      startDeepAnalysis(session, userTurn, isDevEphemeral ? receivedAt + 135000 : undefined).catch(err => {
        void err;
        console.error('[Deep] Async analysis failed', {
          code: 'deep_analysis_failure',
          retryable: true,
        });
        setSafeDeepError(session, 'deep_analysis_failure');
      });
    }
  } catch (error) {
    if (devConversation) devConversations.invalidate(devConversation.id);
    if (process.env.NODE_ENV === 'development') res.setHeader('X-EF235-Chat-Start-Boundary', ef235StartBoundary);
    recordEf45OneShotDiagnosticCategory(ef45OneShotMarker, 'identity_or_session_failed');
    writeEf118RuntimeAudit({
      dbSessionCategory: 'chat_start_processing_error',
      providerCategory: 'not_reached',
      sseCategory: 'not_established',
      frontendErrorMappingCategory: 'chat_start_retry',
      ef45ProbeMarker,
    });
    void error;
    console.error('[Start] Request handling failed', {
      code: 'chat_start_processing_failed',
      retryable: true,
    });
    res.status(500).json({
      error: 'internal_server_error',
    });
  }
}

app.post('/api/v1/chat/start', (req, res) => handleChatStart(req, res));
if (process.env.NODE_ENV === 'development') {
  app.post(DEV_EPHEMERAL_START_PATH, (req, res) => handleChatStart(req, res, true));
  for (const action of ['start', 'stop'] as const) {
    app.post(`/api/v1/chat/dev-journey/pairing/${action}`, async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const unavailable = () => res.status(404).json({ error: 'resource_not_found' });
      if (process.env.NODE_ENV !== 'development' || !devBrowserPairing.enabled) return unavailable();
      const auth = await authenticateAnonymousRequest(req, { requireCsrf: true });
      if (!auth.ok) return sendAnonymousFailure(res, auth.kind);
      const body = req.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) return unavailable();
      if (action === 'start') {
        if (Object.keys(body).length !== 1 || !Object.hasOwn(body, 'proof')
          || !(await devBrowserPairing.claim(auth.session.id, body.proof))) return unavailable();
      } else if (Object.keys(body).length !== 0 || !devBrowserPairing.close(auth.session.id)) return unavailable();
      return res.status(204).end();
    });
  }

  app.post(DEV_EPHEMERAL_END_PATH, async (req, res) => {
    if (process.env.NODE_ENV !== 'development') return res.status(404).json({ error: 'resource_not_found' });
    const authenticated = await authenticateAnonymousRequest(req, { requireCsrf: true });
    if (!authenticated.ok) return sendAnonymousFailure(res, authenticated.kind);
    if (!isValidDevEphemeralEnd(req.body)) return res.status(400).json({ error: 'invalid_dev_request' });
    const ended = devConversations.end(authenticated.session.id, req.body.requestId);
    return res.status(ended ? 200 : 429).json({ ended });
  });
}

// ============================================================
// 接口 2：GET /api/v1/chat/stream?sessionId=xxx
// SSE 流式返回人格陪伴流 + 百炼深度分析结果（动态缓冲）
// 前端首选展示 Reaction + Companion 时间线，一旦百炼就绪立即接管
// 不再固定90秒等待，百炼返回多快接管多快
// ============================================================
app.get('/api/v1/chat/stream', async (req, res) => {
  const ef45OneShotMarker = knownEf45OneShotDiagnosticMarker(
    req.get('x-ef45-one-shot-marker'),
  );
  const authenticated = await authenticateAnonymousRequest(req);
  if (!authenticated.ok) {
    recordEf45OneShotDiagnosticCategory(ef45OneShotMarker, 'identity_or_session_failed');
    return sendAnonymousFailure(res, authenticated.kind);
  }
  const { sessionId } = req.query;

  if (!sessionId || typeof sessionId !== 'string') {
    writeEf118RuntimeAudit({
      dbSessionCategory: 'request_invalid',
      sseCategory: 'not_established',
      frontendErrorMappingCategory: 'safe_connection_retry',
    });
    return res.status(400).json({ error: 'sessionId is required' });
  }

  const session = sessions.get(sessionId);
  if (session && session.ownerSessionId === authenticated.session.id && session.requestMode === DEV_EPHEMERAL_REQUEST_MODE
    && session.devDeepDeadlineAt !== undefined
    && !session.devContentNotDelivered
    && (!session.devRetryContract || (!session.deepDone && !session.deepError)) && Date.now() >= session.devDeepDeadlineAt) setSafeDeepError(session, 'deep_analysis_failure');
  if (!session || session.ownerSessionId !== authenticated.session.id || !readableDevTurn(session)) {
    recordEf45OneShotDiagnosticCategory(ef45OneShotMarker, 'identity_or_session_failed');
    writeEf118RuntimeAudit({
      dbSessionCategory: 'session_missing',
      sseCategory: 'not_established',
      frontendErrorMappingCategory: 'safe_connection_retry',
    });
    return res.status(404).json({ error: 'resource_not_found' });
  }
  if (session.requestMode === DEV_EPHEMERAL_REQUEST_MODE) {
    if (session.devStreamAttached) return res.status(409).json({ error: 'dev_conversation_unavailable' });
    session.devStreamAttached = true;
  }
  const ef45ProbeMarker = session.ef45ProbeMarker;
  const sessionOneShotMarker = markerForEf45OneShotDiagnosticSession(session);

  // 设置 SSE 响应头
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-store, no-transform, must-revalidate');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  writeEf118RuntimeAudit({ sseCategory: 'connection_established', ef45ProbeMarker });

  let firstSseEventAudited = false;
  let sseTerminated = false;

  const emit = <T extends StreamEventType>(
    eventType: T,
    payload: StreamPayloadByType[T],
  ) => {
    const event = session.eventSequencer.next(eventType, payload);
    res.write(serializeStreamEvent(event));
    if (!firstSseEventAudited) {
      firstSseEventAudited = true;
      writeEf118RuntimeAudit({ sseCategory: 'first_event', ef45ProbeMarker });
    }
  };

  emit('turn.started', {
    sessionId: session.sessionId,
    deepReadyAt: session.deepReadyAt,
    reactionLayer: session.reactionLayer || '',
    companionLayer: session.companionLayer || '',
    flowContext: session.flowContext ? {
      flowType: session.flowContext.flowType,
      flowStage: session.flowContext.flowStage,
      flowStrength: session.flowContext.flowStrength,
      flowConfidence: session.flowContext.flowConfidence,
      flowRisk: session.flowContext.flowRisk || null,
    } : null,
  });
  if (session.requestMode !== DEV_EPHEMERAL_REQUEST_MODE) {
    emit('reaction', { content: session.reactionLayer || '' });
    emit('companion', { content: session.companionLayer || '' });
  }

  let lastIndex = 0;
  let lastHeartbeat = Date.now();

  // 每 100ms 轮询 session.deepChunks，推送新chunk（但前90秒不发）
  const pollInterval = setInterval(() => {
    // The same private deadline also gates delayed SSE publication/context save.
    if (session.requestMode === DEV_EPHEMERAL_REQUEST_MODE && session.devDeepDeadlineAt !== undefined && !session.devContentNotDelivered
      && (!session.devRetryContract || (!session.deepDone && !session.deepError)) && Date.now() >= session.devDeepDeadlineAt) setSafeDeepError(session, 'deep_analysis_failure');
    if (!readableDevTurn(session)) {
      clearInterval(pollInterval); clearTimeout(timeout);
      sseTerminated = true;
      emit('error', devStreamFailure(session));
      res.end(); return;
    }
    const now = Date.now();

    // 动态缓冲期内：只发心跳，不发deep chunks
    if (now < session.deepReadyAt) {
      // 每5秒发一次心跳保持连接
      if (now - lastHeartbeat >= 5000) {
        res.write(': keepalive\n\n');
        lastHeartbeat = now;
      }
      return;
    }

    // 缓冲期后：开始推送缓存的deep chunks
    while (lastIndex < session.deepChunks.length) {
      const chunk = session.deepChunks[lastIndex++];
      if (chunk) {
        emit('deep.delta', { content: chunk });
      }
    }

    // 完成
    if (session.deepDone) {
      if (session.requestMode === DEV_EPHEMERAL_REQUEST_MODE && !session.devRetryContract) {
        if (!session.deepChunks.join('').trim()) {
          // Preserve the deployed empty-Deep terminal contract. The client still
          // rejects it; no conversation context/continuation survives. PR167 is separate.
          endDevTurn(session);
        } else if (!session.devConversationId || !session.devRequestId
          || (session.devDeepDeadlineAt !== undefined && !session.devContentNotDelivered && (!session.devRetryContract || (!session.deepDone && !session.deepError)) && Date.now() >= session.devDeepDeadlineAt)
          || !devConversations.complete(session.devConversationId, session.ownerSessionId, session.devRequestId,
            session.userMessage, session.deepChunks.join(''))) {
          clearInterval(pollInterval); clearTimeout(timeout);
          sseTerminated = true;
          emit('error', devStreamFailure(session));
          endDevTurn(session); res.end(); return;
        }
      }
      clearInterval(pollInterval);
      clearTimeout(timeout);
      emit('deep.completed', {});
      emit('turn.completed', { status: 'completed',
        ...(session.devPracticeReply ? { practiceReply: session.devPracticeReply } : {}),
        ...(session.devCandidateDiagnostic ? { candidateDiagnostic: session.devCandidateDiagnostic } : {}),
      });
      sseTerminated = true;
      writeEf118RuntimeAudit({
        sseCategory: 'completed',
        frontendErrorMappingCategory: 'none',
        ef45ProbeMarker,
      });
      res.end();
      if (session.requestMode === DEV_EPHEMERAL_REQUEST_MODE) clearDevTurn(session);
      return;
    }

    // 错误（非流式状态）
    if (session.deepError && !session.deepStreaming) {
      clearInterval(pollInterval);
      clearTimeout(timeout);
      emit('error', devStreamFailure(session));
      sseTerminated = true;
      writeEf118RuntimeAudit({
        providerCategory: session.deepError === 'provider_key_missing'
          ? 'key_missing'
          : 'analysis_failure',
        sseCategory: 'deep_failure',
        frontendErrorMappingCategory: 'deep_response_retry',
        ef45ProbeMarker,
      });
      recordEf45OneShotDiagnosticCategory(sessionOneShotMarker, 'sse_completion_failed');
      if (!session.devRetryableFailure) endDevTurn(session);
      res.end();
      return;
    }
  }, 100);

  // 150秒超时（90秒缓存 + 60秒流式传输）
  const timeout = setTimeout(() => {
    clearInterval(pollInterval);
    if (session.devRetryContract) setSafeDeepError(session, 'deep_analysis_failure');
    emit('error', session.devRetryContract ? devStreamFailure(session) : mapSafeStreamError('stream_timeout'));
    sseTerminated = true;
    writeEf118RuntimeAudit({
      sseCategory: 'timeout',
      frontendErrorMappingCategory: 'stream_timeout_retry',
      ef45ProbeMarker,
    });
    recordEf45OneShotDiagnosticCategory(sessionOneShotMarker, 'sse_completion_failed');
    if (!session.devRetryableFailure) endDevTurn(session);
    res.end();
  }, 150000);

  const onStreamClose = () => {
    clearInterval(pollInterval);
    clearTimeout(timeout);
    if (!sseTerminated) {
      sseTerminated = true;
      writeEf118RuntimeAudit({ sseCategory: 'client_closed', ef45ProbeMarker });
      // A lost stream is not proof generation failed. Let the bounded original
      // attempt finish; explicit Retry returns pending or replays its safe result.
      if (!session.devRetryContract) endDevTurn(session);
    }
    // 保存用户神经档案
    try {
      if (!session.deepError && !ef45ProbeMarker && session.requestMode !== DEV_EPHEMERAL_REQUEST_MODE && session.userId && session.neuralProfile) {
        neuralManager.updateAfterSession(session.userId, session.roleId, session.userMessage, session.deepChunks.join(''));
        neuralManager.saveProfiles();
      }
    } catch (e) {
      // 静默失败，不影响用户体验
    }
  };
  // Response close tracks DEV SSE disconnects; retain the ordinary chat hook.
  if (session.requestMode === DEV_EPHEMERAL_REQUEST_MODE) res.on('close', onStreamClose);
  else req.on('close', onStreamClose);
});

// ============================================================
// 启动服务
// ============================================================
if (process.env.NODE_ENV !== 'test') {
  app.listen(port, () => {
    console.log(`Server running on port ${port}`);
    neuralManager.loadProfiles();
    console.log(`DASHSCOPE_API_KEY: ${API_KEY_LIGHT ? 'SET' : 'NOT SET'}`);
    console.log(`DASHSCOPE_API_KEY_DEEP: ${API_KEY_DEEP ? 'SET' : 'NOT SET'}`);
  });
}



