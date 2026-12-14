import type {
  CameraPath,
  Degradation,
  DeliverySpec,
  ProviderCapabilities,
  ProviderId,
} from "@sayai/contracts";

export type RefImage = {
  path: string;
  label: string;
  description: string;
  bytes: number;
};

export type PlanContinuation = {
  mode: "native" | "tail_frame";
  remoteVideoUrl?: string;
  tailFramePath?: string;
  reason: string;
};

export type PlanInput = {
  provider: ProviderId;
  model: string;
  freePrompt: string;
  shotPrompt: string;
  directorScript: string;
  shotNote: string;
  voiceoverScript: string;
  sceneText: string | null;
  styleText: string | null;
  camera: CameraPath | null;
  durationSec: number;
  delivery: DeliverySpec;
  refs: RefImage[];
  keyframePath?: string | null;
  continuation: PlanContinuation | null;
  hasVoiceAudio: boolean;
  transport: "poll" | "webhook";
};

export type PlannedImage = {
  role: "first_frame" | "reference_image";
  path: string;
  label: string;
};

export type ShotPlan = {
  prompt: string;
  duration: number;
  ratio: string;
  resolution: string;
  generateAudio: boolean;
  cameraFixed: boolean | null;
  continuationMode: "none" | "native" | "tail_frame";
  continuationReason: string | null;
  remoteVideoUrl: string | null;
  images: PlannedImage[];
  referenceTaskType: "auto" | "reference" | "extend";
  degradations: Degradation[];
  blocking: string | null;
};

export type CreateResult =
  | { ok: true; taskId: string }
  | { ok: false; transient: boolean; message: string };

export type RemoteView =
  | { kind: "pending" }
  | { kind: "succeeded"; videoUrl: string; lastFrameUrl?: string | null }
  | { kind: "failed"; message: string }
  | { kind: "transient"; message: string }
  | { kind: "ignored" };

export type ResolvedProviderRuntime = {
  id: ProviderId;
  label: string;
  key: string | null;
  keyEnvName: string;
  model: string;
  origin: string | null;
  workspaceId: string;
  region: string;
  enabled: boolean;
  source: "ui" | "env" | "none";
  mode: "webhook" | "poll";
};

export type ProviderAdapter = {
  readonly id: ProviderId;
  readonly label: string;
  readonly description: string;
  readonly keyEnvName: string;
  readonly defaultBaseUrl: string | null;
  readonly defaultRegion?: string;
  readonly mode: "webhook" | "poll";
  readonly maxPromptLength: number;
  readonly capabilities: ProviderCapabilities;
  resolveOrigin(input: { baseUrl: string | null; workspaceId: string | null; region: string }): string | null;
  resolveDurationRange(model: string): [number, number];
  resolveResolution(height: number, degradations: Degradation[]): string;
  supportsCameraFixed(model: string): boolean;
  nativeExtendPromptPrefix?: string;
  nativeExtendReason?: string;
  createTask(runtime: ResolvedProviderRuntime, plan: ShotPlan, callbackUrl: string | null): Promise<CreateResult>;
  pollTask(runtime: ResolvedProviderRuntime, taskId: string): Promise<RemoteView>;
  parsePayload(body: unknown): RemoteView;
  extractTaskId(body: unknown): string | null;
  handleCallbackChallenge?(body: unknown): unknown | null;
};
