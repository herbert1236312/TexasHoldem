export type StudyJobKind = 'preflop' | 'postflop3';

export type StudyJobStatus =
  | 'queued'
  | 'running'
  | 'cancelling'
  | 'done'
  | 'failed'
  | 'cancelled';

export interface StudySolverVersion {
  version: string;
  server_level: number;
  date?: string;
  commit?: string | null;
  changelog_url?: string;
}

export interface StudyErrorInfo {
  code: string;
  message: string;
}

export interface StudyProgress {
  iteration: number;
  maxIterations: number;
  metricName: string;
  metricValue: number | null;
  target: number;
  elapsedSeconds: number;
  iterationsPerSecond: number | null;
  solverPhase: string;
}

export interface StudySummary {
  iterations: number;
  maxIterations: number;
  metricName: string;
  metricValue: number | null;
  target: number;
  elapsedSeconds: number;
  iterationsPerSecond: number | null;
  solverState: string | null;
  solverPhase: string | null;
}

export interface StudyOptions {
  iterations?: number;
  targetGap?: number;
  checkEvery?: number;
  maxIterations?: number;
  targetExploitPct?: number;
}

export interface StudyAction {
  label: string;
  kind: string;
  to?: number;
  amount?: number;
  freq?: number;
}

export interface StudyNode {
  kind?: string;
  node_type?: string;
  actor?: number;
  actor_pos?: string;
  positions?: string[];
  pot?: number;
  board?: string[];
  street?: number;
  actions?: StudyAction[];
  player?: number;
  players?: Array<{ hands?: Array<Record<string, unknown>> }>;
  [key: string]: unknown;
}

export interface StudyResult {
  kind: StudyJobKind;
  solver: StudySolverVersion;
  options: StudyOptions;
  tree: Record<string, unknown>;
  status: Record<string, unknown>;
  root: StudyNode;
  summary: StudySummary;
}

export interface StudyJobSummary {
  id: string;
  kind: StudyJobKind;
  label: string;
  presetId: string | null;
  status: StudyJobStatus;
  phase: string;
  progress: StudyProgress | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  cacheHit: boolean;
  cacheSaved: boolean;
  cacheKey: string;
  solver: StudySolverVersion;
  error: StudyErrorInfo | null;
  summary: StudySummary | null;
}

export interface StudyJob extends StudyJobSummary {
  input: Record<string, unknown>;
  options: StudyOptions;
  result: StudyResult | null;
}

export interface StudyCapabilities {
  preflop: boolean;
  postflop3: boolean;
  postflopHu: boolean;
  maxPlayersPostflop: number;
  preflopModel: string;
  note: string;
}

export interface StudyHealth {
  ok: boolean;
  service: {
    name: string;
    version: string;
    now: string;
  };
  gtopen: {
    ok: boolean;
    baseUrl: string;
    version: StudySolverVersion | null;
    error: StudyErrorInfo | null;
  };
  queue: {
    counts: {
      running: number;
      waiting: number;
    };
    active: StudyJobSummary | null;
    queued: StudyJobSummary[];
  };
  capabilities: StudyCapabilities;
  cache: {
    schemaVersion: number;
  };
}

export interface StudyPreset {
  id: string;
  kind: StudyJobKind;
  kindLabel: string;
  title: string;
  description: string;
  notes: string[];
  input: Record<string, unknown>;
  options: StudyOptions;
}

export interface CreateStudyJobRequest {
  kind: StudyJobKind;
  input: Record<string, unknown>;
  options?: StudyOptions;
  label?: string;
  presetId?: string;
}

export interface DrillSummary {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  stackBB: number;
  anteBB: number;
  payouts: number[];
  positions: string[];
  treeNote: string;
  modelNote: string;
  spotCount: number;
  questionCount: number;
  solverVersion: string;
  solverServerLevel: number | null;
  solvedAt: string | null;
  gapTotal: number | null;
  targetGap: number | null;
  stopReason: string | null;
  order: number;
}

export interface DrillSolver {
  name: string;
  version: string;
  serverLevel: number | null;
  commit: string | null;
  iterations: number | null;
  targetGap: number | null;
  gapTotal: number | null;
  stopReason: string | null;
}

export interface DrillAction {
  kind: string;
  label: string;
  to: number | null;
  rangeFrequency: number | null;
}

export interface DrillHand {
  hand: string;
  combos: number;
  frequencies: number[];
  evs: (number | null)[];
}

export interface DrillSpot {
  id: string;
  label: string;
  group: string;
  path: number[];
  position: string;
  potBB: number | null;
  branchProbability: number | null;
  actions: DrillAction[];
  hands: DrillHand[];
}

export interface DrillDeck {
  schemaVersion: number;
  id: string;
  order?: number;
  title: string;
  subtitle: string;
  description: string;
  stackBB: number;
  anteBB: number;
  payouts: number[];
  positions: string[];
  treeNote: string;
  icmNote?: string;
  modelNote: string;
  configuration?: Record<string, unknown>;
  solvedAt: string;
  solver: DrillSolver;
  spots: DrillSpot[];
  skippedSpots?: Array<{ id: string; label: string; reason: string }>;
}
