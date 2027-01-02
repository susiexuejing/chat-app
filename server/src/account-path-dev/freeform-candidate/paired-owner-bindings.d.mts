import type { Server } from 'node:net';
import type { guardedDispatch } from '../../ef399GuardedDispatch';

type Guard = typeof guardedDispatch;
type ProviderConfig = NonNullable<Parameters<Guard>[3]>;
type StandingAccountBindings = {
  connectBudgetHandoff: (args: {
    resolveScope: (proof: unknown) => Promise<{ owner: string; thread: string; session: string } | null>;
  }) => ((payload: unknown) => Promise<unknown>) | undefined;
  verifyBudgetChannel: () => Promise<boolean>;
  verifyCognitionBudgetChannel?: () => Promise<boolean>;
};

export function bindStandingAccountToOwner(options: {
  enabled?: boolean;
  enableCognition?: boolean;
  environment?: string;
  ownerUid?: number;
  accountUid?: number;
  accountGid?: number;
}): StandingAccountBindings | undefined;

export function bindStandingBudgetOwner(options: {
  enabled?: boolean;
  enableCognition?: boolean;
  environment?: string;
  ownerUid?: number;
  accountUid?: number;
  accountGid?: number;
  server: Server;
  getApprovedConfig: (owner: string) => ProviderConfig | undefined | Promise<ProviderConfig | undefined>;
  guardedDispatch: Guard;
  dispatchProvider: Parameters<Guard>[4];
  onProviderTiming?: (receipt: Readonly<{
    event:'ef403.bailian.request';requestId:string;outcome:'success'|'failure'|'timeout'|'cancelled';
    elapsedMs:number;firstSegmentMs:number|null;
  }>)=>void;
  verifyBudgetReadiness: () => boolean | Promise<boolean>;
  getApprovedCognitionConfig?: (owner: string, session: string) => {owner:string;config:ProviderConfig;experimentalCognitionApproved:boolean;approvedModel:string;approvedOutputCap:number} | undefined;
  verifyCognitionReadiness?: () => boolean | Promise<boolean>;
}): Readonly<{ ready: true }> | undefined;
