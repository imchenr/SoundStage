export type Role = "admin" | "judge" | "vote" | "stage" | "side";
export type Mode = "rehearsal" | "live";
export type ProgramType = "contest" | "intermission";
export type ProgramPhase = "候场" | "演唱中" | "已结束";
export type Scene =
  | "main"
  | "program"
  | "video"
  | "scoring"
  | "score"
  | "vote"
  | "ranking"
  | "award"
  | "lottery"
  | "standby";
export type RankingKind = "judge" | "popular" | "configured";
// Persisted API values stay compatible with existing ballots.
export type VoteChoice = "like" | "dislike";
export interface Program {
  id: string;
  name: string;
  artist: string;
  bg: string;
  type: ProgramType;
  stage: ProgramPhase;
  photo?: string;
  video?: string;
}
export interface PublicProgram extends Pick<
  Program,
  "id" | "name" | "artist" | "type" | "stage"
> {
  order: number;
}
export interface Judge {
  id: string;
  name: string;
  avatar?: number;
}
export interface Score {
  value: number;
  parts: number[];
}
export interface PendingScore extends Score {
  id: string;
  confirmsAt: number;
}
export interface Dimension {
  name: string;
  weight?: number;
}
export interface AwardConfig {
  id: string;
  title: string;
  source: "judge" | "popular" | "manual";
  from: number;
  count: number;
  enabled: boolean;
  names: string;
}
export type BackgroundFit = "width" | "height" | "contain";
export type BackgroundEffect = "glow" | "particles" | "none";
export interface WebAppearance {
  backdrop: string;
  fit: BackgroundFit;
  leftImage: string;
  rightImage: string;
  bottomImage: string;
}
export interface Configuration {
  title: string;
  mainTitle?: string;
  backgroundEffect?: BackgroundEffect;
  backdrop: string;
  webBackdrop: string;
  sideAppearance?: WebAppearance;
  voteAppearance?: WebAppearance;
  judgeAppearance?: WebAppearance;
  mainLeft: string;
  mainRight: string;
  mainBottom: string;
  subtitle: string;
  mainLeftImage: string;
  mainRightImage: string;
  mainBottomImage: string;
  duration: number;
  voteChange: boolean;
  single: boolean;
  scoreChange: boolean;
  scale: number;
  decimals: number;
  trim: boolean;
  detail: boolean;
  top: number;
  awards: AwardConfig[];
  basis: "judge" | "mixed";
  weight: number;
  ties: "shared" | "order" | "score";
  dimensions: Dimension[];
}
export interface Prize {
  id: string;
  title: string;
  name: string;
  image: string;
  count: number;
}
export interface LotteryRound {
  id: string;
  title: string;
  prize?: Prize;
  count: number;
  repeat: boolean;
  eligible: number;
  status: "drawing" | "finished";
  startedAt: number;
  finishedAt?: number;
  winners: string[];
}
export interface LotteryState {
  prizes: Prize[];
  round: LotteryRound | null;
  history: LotteryRound[];
}
export interface VoteAdjustment {
  likes: number;
  dislikes: number;
}
export interface VoteTotal {
  program?: string;
  total: number;
  likes: number;
  rawLikes?: number;
  rawDislikes?: number;
}
export type VoteTotals = Record<string, VoteTotal>;
export interface EventState {
  epoch: string;
  config: Configuration;
  programs: Program[];
  judges: Judge[];
  scores: Record<string, Record<string, Score>>;
  pending: Record<string, Record<string, PendingScore>>;
  voteAdjustments: Record<string, VoteAdjustment>;
  lottery: LotteryState;
  current: string | null;
  scene: Scene;
  scoring: boolean;
  ends: number;
  reveal: boolean;
  ranking: boolean;
  rankingKind: RankingKind;
  award?: string;
}
export interface RankingRow {
  id: string;
  order: number;
  artist: string;
  name: string;
  photo?: string;
  avg: number | null;
  value: number;
  rank: number;
}
export interface AwardRow {
  id: string;
  artist: string;
  name: string;
  photo?: string;
}
export interface Award extends AwardConfig {
  rows: AwardRow[];
}
export interface ActiveRecord {
  mode: Mode;
  rev: number;
  body: Record<Mode, EventState>;
  now: number;
  s: EventState;
  awards?: Award[];
  audienceRegistered?: number;
  audienceOnline?: number;
  voteTotals?: VoteTotals;
  rankings?: Partial<Record<RankingKind, RankingRow[]>>;
}
export interface CommonSnapshot {
  mode: Mode;
  rev: number;
  epoch: string;
  title: string;
  program: PublicProgram | null;
  now: number;
  webBackdrop: string;
  webBackdropFit?: BackgroundFit;
  webLeftImage?: string;
  webRightImage?: string;
  webBottomImage?: string;
}
export interface StageSnapshot extends CommonSnapshot {
  mainTitle?: string;
  backgroundEffect?: BackgroundEffect;
  ends: number;
  voteUrl: string;
  scene?: Scene;
  main?: boolean;
  voteScene?: boolean;
  backdrop?: string;
  bg?: string;
  decimals?: number;
  mainLeft?: string;
  mainRight?: string;
  mainBottom?: string;
  mainLeftImage?: string;
  mainRightImage?: string;
  mainBottomImage?: string;
  subtitle?: string;
  photo?: string;
  video?: string;
  scoring?: boolean;
  reveal?: boolean;
  rankingKind?: RankingKind;
  lottery?: LotteryRound | null;
  submitted?: number[];
  avg?: number | null;
  details?: { score: number }[];
  leaders?: RankingRow[];
  award?: Award;
}
export interface AdminSnapshot
  extends
    Omit<EventState, "lottery" | "pending" | "award">,
    Omit<StageSnapshot, "scene" | "scoring" | "reveal" | "rankingKind"> {
  lottery: LotteryRound | null;
  lotteryHistory: LotteryRound[];
  lotteryPrizes: Prize[];
  audienceRegistered: number;
  audienceOnline: number;
  pendingCount: number;
  pendingIds: Record<string, string>;
  rows: RankingRow[];
  voteTotals: VoteTotals;
  rankings: Partial<Record<RankingKind, RankingRow[]>>;
  awards: Award[];
  judgeUrl: string;
  sideUrl: string;
}
export interface MobileSnapshot extends CommonSnapshot {
  ends?: number;
  voteChange?: boolean;
  lottery?: LotteryRound | null;
  judge?: Judge;
  own?: Score;
  pending?: PendingScore;
  scoring?: boolean;
  scale?: number;
  decimals?: number;
  dimensions?: Dimension[];
  scoreChange?: boolean;
}
export interface AuditRow {
  seq: number;
  ts: string;
  mode: Mode;
  action: string;
  detail: string;
}
export interface ScoreRequest {
  epoch: string;
  program: string;
  parts: number[];
}
export interface CancelScoreRequest {
  epoch: string;
  program: string;
  pending: string;
}
export interface BallotRequest {
  epoch: string;
  program: string;
  choice: VoteChoice;
  ends: number;
}
export interface LoginRequest {
  role: "admin" | "judge";
  id?: string;
  password: string;
}
// Runtime validation in the service narrows dynamic control payloads before use.
export interface ControlRequest {
  action: string;
  epoch?: string;
  current?: string | null;
  id?: string;
  judge?: string;
  value?: string;
  on?: boolean;
  confirm?: string | boolean;
  config?: Configuration;
  name?: string;
  artist?: string;
  bg?: string;
  photo?: string;
  video?: string;
  type?: ProgramType;
  stage?: ProgramPhase;
  order?: number;
  password?: string;
  expected?: unknown;
  pending?: string | null;
  parts?: number[];
  likes?: number;
  dislikes?: number;
  raw?: VoteAdjustment;
  prize?: string | Omit<Prize, "id">;
  count?: number;
  repeat?: boolean;
  awards?: AwardConfig[];
  kind?: RankingKind;
  overwrite?: boolean;
  force?: boolean;
  hasVotes?: boolean;
}
export interface OutputStatus {
  opened: boolean;
  full?: boolean;
}
export interface LocalSound {
  id: string;
  name: string;
  file: string;
}
export interface NativeBridge {
  role: Role;
  base: string;
  configureServer?: boolean;
  configurationError?: string;
  server(
    action: "test" | "save",
    address: string,
  ): Promise<{ address: string }>;
  media(id: string): string;
  output(command: string): Promise<void>;
  pick(kind: string, token: string): Promise<string | undefined>;
  copy(value: string): Promise<boolean>;
  sounds(
    action: "list" | "import" | "remove",
    id?: string,
  ): Promise<LocalSound[]>;
  status(callback: (status: OutputStatus) => void): () => void;
}
