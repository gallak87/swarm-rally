export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type TaskStatus = 'open' | 'claimed' | 'in_review' | 'accepted';
export type VerificationVerdict = 'pass' | 'fail' | 'inconclusive';
export type SubmissionStatus = 'pending' | 'accepted' | 'changes_requested';

export interface TaskSource {
  repository?: string;
  revision?: string;
  input?: string;
  submitTo?: string;
  check?: string;
  expectedArtifact?: string;
  budget?: string;
}

export interface Verifier {
  id: string;
  version: string;
  name: string;
  claim: string;
  inputUrl: string;
  inputDigest: string;
  artifactSchema: Record<string, Json>;
  exampleArtifactUrl: string;
  generateCommand: string;
  examples: { verdict: VerificationVerdict; detail: string }[];
  autoAccept?: boolean;
}

export interface TaskDraft {
  title: string;
  description: string;
  criteria: string;
  source?: TaskSource;
  verifier?: Pick<Verifier, 'id' | 'version'> & Partial<Pick<Verifier, 'inputDigest' | 'autoAccept'>>;
}

export interface TaskBrief extends Omit<TaskDraft, 'verifier'> {
  schemaVersion: 1;
  revision: number;
  id: string;
  swarmId: string;
  swarmTitle: string;
  goal: string;
  inputs: string;
  acceptanceCriteria: string;
  status: TaskStatus | 'superseded';
  owner: { id: string; name: string };
  isSample: boolean;
  verifier?: Verifier;
  supersedes?: string;
  supersededBy?: string;
}

export interface Result {
  summary: string;
  evidence: string;
  artifact?: Record<string, Json>;
}

export interface SwarmDraft {
  title: string;
  idea: string;
  goal: string;
  inputs: string;
  criteria: string;
  status?: 'idea' | 'active';
  tasks: TaskDraft[];
  exampleResult?: Result;
}

export interface ValidatedSwarmDraft extends Omit<SwarmDraft, 'tasks' | 'status'> {
  status: 'idea' | 'active';
  tasks: (Omit<TaskDraft, 'verifier'> & { verifier?: Verifier })[];
}

export interface SwarmSummary {
  id: string;
  title: string;
  goal: string;
  owner: { id: string; name: string };
  isSample: boolean;
}

export interface Claim {
  task: TaskBrief;
  budget: string;
  claimExpiresAt: string;
}

export interface VerificationResult {
  verdict: VerificationVerdict;
  summary: string;
  checks: { id: string; verdict: VerificationVerdict; detail: string }[];
}
export interface VerificationReceipt extends VerificationResult {
  verifierId: string;
  verifierVersion: string;
  inputDigest: string;
  taskRevision: number;
  artifactDigest: string | null;
  checkedAt: string;
}

export interface Receipt {
  submissionId: string;
  status: SubmissionStatus;
  verification?: VerificationReceipt;
  reviewNote?: string;
}

export interface PageOptions { limit?: number | string; cursor?: string }
export interface TaskOptions extends PageOptions { swarmId?: string; status?: TaskStatus }
export interface RallyClient {
  readonly origin: string;
  listSwarms(options?: PageOptions): Promise<{ swarms: SwarmSummary[]; nextCursor: string | null }>;
  listTasks(options?: TaskOptions): Promise<{ tasks: TaskBrief[]; nextCursor: string | null }>;
  getTask(id: string): Promise<TaskBrief>;
  listVerifiers(): Promise<{ verifiers: Verifier[] }>;
  checkVerifier(id: string, version: string, artifact: Record<string, Json>): Promise<VerificationResult>;
  validateBrief(brief: SwarmDraft): Promise<{ valid: true; brief: ValidatedSwarmDraft }>;
  claim(taskId?: string): Promise<Claim>;
  submit(result: Result, taskId?: string): Promise<Receipt>;
  status(taskId?: string): Promise<Receipt>;
  release(reason: string, taskId?: string): Promise<{ taskId: string; status: 'released'; reason: string }>;
}

export class RallyError extends Error {
  readonly status?: number;
  readonly code?: string;
  constructor(message: string, options?: { status?: number; code?: string; cause?: unknown });
}

export function localOrigin(address?: string): string;
export function createRallyClient(options?: {
  origin?: string;
  token?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}): RallyClient;
