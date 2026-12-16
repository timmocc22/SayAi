import { create } from "zustand";
import { toast as sonnerToast } from "sonner";
import { aiApi, buildDraftFromBundle, studioApi, subscribeStudioEvents } from "../helper";
import type {
  AppRoute,
  Asset,
  AssetKind,
  BottomTab,
  CameraAmplitude,
  CameraMove,
  CameraPreset,
  CameraSpeed,
  DeletedShotRecord,
  DeliverySpec,
  DirectorSession,
  HubTab,
  LeftTab,
  Project,
  ProjectBundle,
  PromptPreset,
  PromptPresetCategory,
  ProviderId,
  ProviderSettingsInput,
  SceneMeta,
  SeriesWithEpisodes,
  Shot,
  SystemHealth,
  TimelineConfig,
  ToastAction,
  ToastMessage,
  VoiceProfile,
  WorkspaceTab,
} from "../types";

export type StudioState = {
  route: AppRoute;
  hubTab: HubTab;
  health: SystemHealth | null;
  seriesList: SeriesWithEpisodes[];
  projects: Project[];
  globalStyles: Asset[];
  promptPresets: PromptPreset[];
  cameraPresets: CameraPreset[];
  bundle: ProjectBundle | null;
  shotId: string | null;
  previewGenerationId: string | null;
  previewMasterPath: string | null;
  provider: ProviderId;
  model: string;
  activeView: WorkspaceTab;
  leftTab: LeftTab;
  bottomTab: BottomTab;
  settingsOpen: boolean;
  loginOpen: boolean;
  jobsOpen: boolean;
  historyOpen: boolean;
  agentOpen: boolean;
  dirty: boolean;
  saveLabel: string;
  toast: ToastMessage | null;
  deletedShotStack: DeletedShotRecord[];
  restoringShot: boolean;
  directorSession: DirectorSession | null;
  directorSessionMinimized: boolean;
  directorBusy: boolean;
  directorCommitting: boolean;
  timer: number;
  unsubscribeEvents: (() => void) | null;

  boot: () => Promise<void>;
  dispose: () => void;
  enterHub: (tab?: HubTab) => Promise<void>;
  setHubTab: (tab: HubTab) => void;
  openProject: (id: string) => Promise<void>;
  createSeries: (
    name: string,
    stylePrompt?: string,
    opts?: { logline?: string; defaultDelivery?: DeliverySpec; openAfterCreate?: boolean },
  ) => Promise<string | null>;
  updateSeriesInfo: (
    id: string,
    input: { name?: string; logline?: string; stylePrompt?: string; defaultDelivery?: DeliverySpec },
  ) => Promise<void>;
  updateSeriesStyle: (stylePrompt: string, logline?: string) => Promise<void>;
  createEpisode: (name?: string, seriesId?: string, opts?: { openAfterCreate?: boolean }) => Promise<void>;
  createProject: (name: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  createStylePreset: (body: { name: string; description: string }) => Promise<void>;
  updateStylePreset: (id: string, body: { name?: string; description?: string }) => Promise<void>;
  deleteStylePreset: (id: string) => Promise<void>;
  createPromptPreset: (body: {
    name: string;
    category: PromptPresetCategory;
    content: string;
    description?: string;
  }) => Promise<void>;
  updatePromptPreset: (
    id: string,
    body: { name?: string; category?: PromptPresetCategory; content?: string; description?: string },
  ) => Promise<void>;
  deletePromptPreset: (id: string) => Promise<void>;
  createCameraPreset: (body: {
    name: string;
    move: CameraMove;
    speed: CameraSpeed;
    amplitude: CameraAmplitude;
    promptSuffix?: string;
    description?: string;
  }) => Promise<void>;
  updateCameraPreset: (
    id: string,
    body: {
      name?: string;
      move?: CameraMove;
      speed?: CameraSpeed;
      amplitude?: CameraAmplitude;
      promptSuffix?: string;
      description?: string;
    },
  ) => Promise<void>;
  deleteCameraPreset: (id: string) => Promise<void>;
  selectShot: (id: string | null) => void;
  setPreviewGeneration: (id: string | null) => void;
  setPreviewMaster: (path: string | null) => void;
  setProvider: (provider: ProviderId) => void;
  setModel: (model: string) => void;
  setActiveView: (view: WorkspaceTab) => void;
  setLeftTab: (tab: LeftTab) => void;
  setBottomTab: (tab: BottomTab) => void;
  setSettingsOpen: (open: boolean) => void;
  setLoginOpen: (open: boolean) => void;
  setJobsOpen: (open: boolean) => void;
  setHistoryOpen: (open: boolean) => void;
  setAgentOpen: (open: boolean) => void;
  notify: (
    text: string,
    type?: "info" | "error",
    options?: { action?: ToastAction; durationMs?: number },
  ) => void;
  dismissToast: () => void;

  patchProject: (partial: Partial<Project>) => void;
  patchShot: (id: string, partial: Partial<Shot>) => void;
  toggleShotAsset: (shotId: string, assetId: string) => void;
  setShotAssetVariant: (shotId: string, assetId: string, variantId: string | null) => void;
  uploadShotKeyframe: (shotId: string, dataUrl: string) => Promise<void>;
  clearShotKeyframe: (shotId: string) => Promise<void>;
  updateTimeline: (timeline: TimelineConfig) => Promise<void>;
  syncTimelineFromShots: () => Promise<void>;

  scheduleSave: () => void;
  flush: () => Promise<void>;
  addShot: (title?: string, prompt?: string) => Promise<void>;
  splitScriptToShots: () => Promise<void>;
  removeShot: (id: string) => Promise<void>;
  undoRemoveShot: (shotId?: string) => Promise<void>;
  moveShot: (id: string, dir: number) => Promise<void>;

  generate: (shotId: string, kind: "generate" | "continue") => Promise<void>;
  generateBatch: (options?: { onlyPending?: boolean; chainContinue?: boolean }) => Promise<void>;
  renderStatic: (shotId: string) => Promise<void>;
  deliver: (generationId: string, scale: boolean, interpolate: boolean) => Promise<void>;
  chooseGeneration: (shotId: string, generationId: string) => Promise<void>;
  cancelJob: (jobId: string) => Promise<void>;
  retryJob: (jobId: string) => Promise<void>;

  addAsset: (body: {
    kind: AssetKind;
    name: string;
    description: string;
    angles: { label: string; dataUrl: string }[];
    voice?: VoiceProfile | null;
    sceneMeta?: SceneMeta | null;
    global?: boolean;
  }) => Promise<void>;
  addAssetVariant: (
    assetId: string,
    body: { name: string; description: string; angles: { label: string; dataUrl: string }[] },
  ) => Promise<void>;
  removeAsset: (id: string) => Promise<void>;
  addAudio: (name: string, dataUrl: string) => Promise<void>;
  removeAudio: (id: string) => Promise<void>;
  renderMaster: () => Promise<void>;
  restoreHistory: (historyId: string) => Promise<void>;
  saveProviderSettings: (id: ProviderId, input: ProviderSettingsInput) => Promise<void>;
  refresh: () => Promise<void>;

  sendDirectorMessage: (input: {
    message: string;
    displayText?: string;
    stylePrompt?: string;
    sourceScriptOverride?: string;
  }) => Promise<boolean>;
  updateDirectorPlanTitle: (title: string) => void;
  setDirectorSessionMinimized: (minimized: boolean) => void;
  resetDirectorSession: () => void;
  commitDirectorPlanAndGenerate: (opts: {
    targetSeriesId: string | null;
    stylePrompt: string;
    delivery: DeliverySpec;
  }) => Promise<boolean>;
  autoGenerateCurrentProject: () => Promise<void>;
};

let refreshDebounce = 0;
let toastSeq = 0;
let toastTimer = 0;
let bootRetryTimer = 0;

const DIRECTOR_SESSION_STORAGE_KEY = "sayai-director-session:v1";

function loadStoredDirectorState(): { session: DirectorSession | null; minimized: boolean } {
  try {
    const raw = localStorage.getItem(DIRECTOR_SESSION_STORAGE_KEY);
    if (!raw) return { session: null, minimized: false };
    const parsed = JSON.parse(raw) as { session?: DirectorSession | null; minimized?: boolean };
    if (parsed?.session && Array.isArray(parsed.session.messages)) {
      return { session: parsed.session, minimized: Boolean(parsed.minimized) };
    }
  } catch {
    /* ignore malformed storage */
  }
  return { session: null, minimized: false };
}

function saveStoredDirectorState(session: DirectorSession | null, minimized: boolean): void {
  try {
    if (!session) {
      localStorage.removeItem(DIRECTOR_SESSION_STORAGE_KEY);
    } else {
      localStorage.setItem(DIRECTOR_SESSION_STORAGE_KEY, JSON.stringify({ session, minimized }));
    }
  } catch {
    /* ignore quota errors */
  }
}

const initialDirectorState = loadStoredDirectorState();

export const useStudio = create<StudioState>((set, get) => ({
  route: "hub",
  hubTab: "series",
  health: null,
  seriesList: [],
  projects: [],
  globalStyles: [],
  promptPresets: [],
  cameraPresets: [],
  bundle: null,
  shotId: null,
  previewGenerationId: null,
  previewMasterPath: null,
  provider: "seedance",
  model: "doubao-seedance-2-0-260128",
  activeView: "storyboard",
  leftTab: "script",
  bottomTab: "storyboard",
  settingsOpen: false,
  loginOpen: false,
  jobsOpen: false,
  historyOpen: false,
  agentOpen: false,
  dirty: false,
  saveLabel: "",
  toast: null,
  deletedShotStack: [],
  restoringShot: false,
  directorSession: initialDirectorState.session,
  directorSessionMinimized: initialDirectorState.minimized,
  directorBusy: false,
  directorCommitting: false,
  timer: 0,
  unsubscribeEvents: null,

  notify(text, type = "info", options) {
    if (type === "error") sonnerToast.error(text);
    else sonnerToast.success(text);
    const id = ++toastSeq;
    window.clearTimeout(toastTimer);
    set({ toast: { id, text, type, action: options?.action } });
    const durationMs = options?.durationMs ?? (options?.action ? 6000 : 3600);
    toastTimer = window.setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, durationMs);
  },

  dismissToast() {
    window.clearTimeout(toastTimer);
    set({ toast: null });
  },

  async boot() {
    window.clearTimeout(bootRetryTimer);
    try {
      const [health, listed, seriesRes, assetsRes, presetsRes] = await Promise.all([
        studioApi.getHealth(),
        studioApi.listProjects(),
        studioApi.listSeries(),
        studioApi.listAssets(),
        studioApi.listPresets(),
      ]);
      const defaultProvider = health.providers.find((p) => p.configured) || health.providers[0];
      const globalStyles = assetsRes.assets.filter((asset) => asset.kind === "style" && asset.seriesId === null);
      set({
        health,
        projects: listed.projects,
        seriesList: seriesRes.series,
        globalStyles,
        promptPresets: presetsRes.prompts,
        cameraPresets: presetsRes.cameras,
        provider: defaultProvider?.id || "seedance",
        model: defaultProvider?.model || "doubao-seedance-2-0-260128",
      });

      get().unsubscribeEvents?.();
      const unsub = subscribeStudioEvents((event) => {
        if (event.type === "connected") return;
        window.clearTimeout(refreshDebounce);
        refreshDebounce = window.setTimeout(() => {
          void get().refresh().catch(() => {});
        }, 180);
      });
      set({ unsubscribeEvents: unsub });
    } catch {
      // 后端重启期间自动重试，避免页面停留在空列表
      bootRetryTimer = window.setTimeout(() => {
        void get().boot();
      }, 2000);
    }
  },

  dispose() {
    window.clearTimeout(bootRetryTimer);
    get().unsubscribeEvents?.();
    set({ unsubscribeEvents: null });
  },

  async enterHub(tab) {
    if (get().dirty) await get().flush();
    set((state) => ({
      route: "hub",
      hubTab: tab ?? state.hubTab,
    }));
    await get().refresh();
  },

  setHubTab(hubTab) {
    set({ hubTab });
  },

  async openProject(id) {
    if (get().dirty) await get().flush();
    let bundle = await studioApi.getBundle(id);
    const localRaw = localStorage.getItem(`sayai-draft:${id}`);
    const local = localRaw ? JSON.parse(localRaw) : null;
    let saveLabel = "已同步";
    if (local?.draft && local.savedAt > (bundle.project.draftSavedAt || 0) + 1200) {
      await studioApi.saveDraft(id, local.draft);
      bundle = await studioApi.getBundle(id);
      saveLabel = "已恢复本机草稿";
    }
    const firstShot = bundle.shots[0] ?? null;
    set({
      route: "workspace",
      bundle,
      shotId: firstShot?.id ?? null,
      previewGenerationId: firstShot?.selectedGenerationId ?? null,
      previewMasterPath: null,
      projects: get().projects.map((item) => (item.id === id ? bundle.project : item)),
      dirty: false,
      saveLabel,
    });
  },

  async createSeries(name, stylePrompt = "", opts) {
    const created = await studioApi.createSeries({
      name: name.trim() || "未命名剧目",
      logline: opts?.logline,
      stylePrompt,
      defaultDelivery: opts?.defaultDelivery,
    });
    const [seriesRes, listed] = await Promise.all([studioApi.listSeries(), studioApi.listProjects()]);
    set({ seriesList: seriesRes.series, projects: listed.projects });
    if (opts?.openAfterCreate !== false) {
      await get().openProject(created.episode.id);
    }
    get().notify(`已创建剧目「${created.series.name}」及第 1 集`);
    return created.series.id;
  },

  async updateSeriesInfo(id, input) {
    await studioApi.updateSeries(id, input);
    await get().refresh();
    get().notify("已更新剧目信息");
  },

  async updateSeriesStyle(stylePrompt, logline) {
    const seriesId = get().bundle?.series.id;
    if (!seriesId) return;
    await studioApi.updateSeries(seriesId, { stylePrompt, logline });
    await get().refresh();
    get().notify("已更新剧目全局画风设定");
  },

  async createEpisode(name, targetSeriesId, opts) {
    const seriesId = targetSeriesId ?? get().bundle?.series.id;
    if (!seriesId) return;
    const created = await studioApi.createEpisode(seriesId, name);
    const [seriesRes, listed] = await Promise.all([studioApi.listSeries(), studioApi.listProjects()]);
    set({ seriesList: seriesRes.series, projects: listed.projects });
    if (opts?.openAfterCreate !== false) {
      await get().openProject(created.project.id);
    }
    get().notify(`已新建分集「${created.project.name}」`);
  },

  async createStylePreset(body) {
    await studioApi.createAsset({
      seriesId: null,
      kind: "style",
      name: body.name.trim(),
      description: body.description.trim(),
      angles: [],
    });
    await get().refresh();
    get().notify(`已新建风格「${body.name.trim()}」`);
  },

  async updateStylePreset(id, body) {
    await studioApi.updateAsset(id, {
      name: body.name?.trim(),
      description: body.description?.trim(),
    });
    await get().refresh();
    get().notify("已更新风格配置");
  },

  async deleteStylePreset(id) {
    await studioApi.deleteAsset(id);
    await get().refresh();
    get().notify("已删除风格");
  },

  async createPromptPreset(body) {
    await studioApi.createPromptPreset(body);
    await get().refresh();
    get().notify(`已新建提示词模板「${body.name.trim()}」`);
  },

  async updatePromptPreset(id, body) {
    await studioApi.updatePromptPreset(id, body);
    await get().refresh();
    get().notify("已更新提示词模板");
  },

  async deletePromptPreset(id) {
    await studioApi.deletePromptPreset(id);
    await get().refresh();
    get().notify("已删除提示词模板");
  },

  async createCameraPreset(body) {
    await studioApi.createCameraPreset(body);
    await get().refresh();
    get().notify(`已新建运镜预设「${body.name.trim()}」`);
  },

  async updateCameraPreset(id, body) {
    await studioApi.updateCameraPreset(id, body);
    await get().refresh();
    get().notify("已更新运镜预设");
  },

  async deleteCameraPreset(id) {
    await studioApi.deleteCameraPreset(id);
    await get().refresh();
    get().notify("已删除运镜预设");
  },

  async createProject(name) {
    const created = await studioApi.createProject(name.trim() || "未命名分集");
    await studioApi.addShot(created.project.id, { title: "分镜 1", prompt: "" });
    const [listed, seriesRes] = await Promise.all([studioApi.listProjects(), studioApi.listSeries()]);
    set({ projects: listed.projects, seriesList: seriesRes.series });
    await get().openProject(created.project.id);
    get().notify(`已创建「${created.project.name}」`);
  },

  async deleteProject(id) {
    await studioApi.deleteProject(id);
    const [listed, seriesRes] = await Promise.all([studioApi.listProjects(), studioApi.listSeries()]);
    set({
      projects: listed.projects,
      seriesList: seriesRes.series,
      bundle: null,
      shotId: null,
      deletedShotStack: get().deletedShotStack.filter((item) => item.projectId !== id),
    });
    if (listed.projects[0]) {
      await get().openProject(listed.projects[0].id);
    } else {
      await get().createProject("第 1 集");
    }
    get().notify("已删除分集");
  },

  selectShot(id) {
    const shot = get().bundle?.shots.find((s) => s.id === id);
    set({
      shotId: id,
      previewGenerationId: shot?.selectedGenerationId ?? null,
      previewMasterPath: null,
    });
  },

  setPreviewGeneration(id) {
    set({ previewGenerationId: id, previewMasterPath: null });
  },

  setPreviewMaster(path) {
    set({ previewMasterPath: path });
  },

  setProvider(provider) {
    const info = get().health?.providers.find((p) => p.id === provider);
    set({ provider, model: info?.model || info?.capabilities.defaultModel || "" });
  },

  setModel(model) {
    set({ model });
  },

  setActiveView(activeView) {
    set({ activeView });
  },

  setLeftTab(leftTab) {
    set({ leftTab });
  },

  setBottomTab(bottomTab) {
    set({ bottomTab });
  },

  setSettingsOpen(settingsOpen) {
    set({ settingsOpen });
  },

  setLoginOpen(loginOpen) {
    set({ loginOpen });
  },

  setJobsOpen(jobsOpen) {
    set({ jobsOpen });
  },

  setHistoryOpen(historyOpen) {
    set({ historyOpen });
  },

  setAgentOpen(agentOpen) {
    set({ agentOpen });
  },

  patchProject(partial) {
    const bundle = get().bundle;
    if (!bundle) return;
    set({ dirty: true, bundle: { ...bundle, project: { ...bundle.project, ...partial } } });
    get().scheduleSave();
  },

  patchShot(id, partial) {
    const bundle = get().bundle;
    if (!bundle) return;
    set({
      dirty: true,
      bundle: { ...bundle, shots: bundle.shots.map((shot) => (shot.id === id ? { ...shot, ...partial } : shot)) },
    });
    get().scheduleSave();
  },

  toggleShotAsset(shotId, assetId) {
    const shot = get().bundle?.shots.find((item) => item.id === shotId);
    if (!shot) return;
    const exists = shot.assetIds.includes(assetId);
    const assetIds = exists ? shot.assetIds.filter((id) => id !== assetId) : [...shot.assetIds, assetId];
    const assetRefs = exists
      ? shot.assetRefs.filter((ref) => ref.assetId !== assetId)
      : [...shot.assetRefs.filter((ref) => ref.assetId !== assetId), { assetId, variantId: null }];
    get().patchShot(shotId, { assetIds, assetRefs });
  },

  setShotAssetVariant(shotId, assetId, variantId) {
    const shot = get().bundle?.shots.find((item) => item.id === shotId);
    if (!shot) return;
    const assetRefs = shot.assetRefs.some((ref) => ref.assetId === assetId)
      ? shot.assetRefs.map((ref) => (ref.assetId === assetId ? { ...ref, variantId } : ref))
      : [...shot.assetRefs, { assetId, variantId }];
    get().patchShot(shotId, { assetRefs });
  },

  async uploadShotKeyframe(shotId, dataUrl) {
    await studioApi.uploadKeyframe(shotId, dataUrl);
    await get().refresh();
    get().notify("已更新分镜首帧定妆图");
  },

  async clearShotKeyframe(shotId) {
    await studioApi.clearKeyframe(shotId);
    await get().refresh();
    get().notify("已清除首帧定妆图");
  },

  async updateTimeline(timeline) {
    const bundle = get().bundle;
    if (!bundle) return;
    set({ bundle: { ...bundle, project: { ...bundle.project, timeline } } });
    await studioApi.saveTimeline(bundle.project.id, timeline);
  },

  async syncTimelineFromShots() {
    const bundle = get().bundle;
    if (!bundle) return;
    const existingByShot = new Map(bundle.project.timeline.clips.map((c) => [c.shotId, c]));
    const clips = bundle.shots.map((shot) => {
      const prev = existingByShot.get(shot.id);
      return {
        id: prev?.id || crypto.randomUUID(),
        shotId: shot.id,
        generationId: shot.selectedGenerationId,
        trimStartSec: prev?.trimStartSec ?? 0,
        trimEndSec: prev?.trimEndSec ?? null,
        volume: prev?.volume ?? 1,
        muted: prev?.muted ?? false,
        transition: prev?.transition ?? ("cut" as const),
      };
    });
    const audioClips = bundle.project.timeline.audioClips.length
      ? bundle.project.timeline.audioClips
      : bundle.audio.map((track, idx) => ({
          id: crypto.randomUUID(),
          audioId: track.id,
          track: idx === 0 ? ("voiceover" as const) : ("bgm" as const),
          startSec: 0,
          volume: 1,
          muted: false,
        }));
    await get().updateTimeline({ clips, audioClips });
    get().notify("已按分镜顺序同步时间线轨道");
  },

  scheduleSave() {
    const bundle = get().bundle;
    if (bundle) {
      localStorage.setItem(
        `sayai-draft:${bundle.project.id}`,
        JSON.stringify({ savedAt: Date.now(), draft: buildDraftFromBundle(bundle) }),
      );
    }
    window.clearTimeout(get().timer);
    const timer = window.setTimeout(() => void get().flush(), 700);
    set({ timer, saveLabel: "待保存" });
  },

  async flush() {
    const bundle = get().bundle;
    if (!bundle || !get().dirty) return;
    set({ saveLabel: "保存中" });
    const saved = await studioApi.saveDraft(bundle.project.id, buildDraftFromBundle(bundle));
    set((state) => ({
      dirty: false,
      saveLabel: "已自动保存",
      projects: state.projects.map((item) => (item.id === saved.project.id ? { ...item, name: saved.project.name } : item)),
      bundle: state.bundle
        ? { ...state.bundle, project: { ...state.bundle.project, ...saved.project }, history: saved.history }
        : state.bundle,
    }));
  },

  async addShot(title, prompt = "") {
    const bundle = get().bundle;
    if (!bundle) return;
    await get().flush();
    const created = await studioApi.addShot(bundle.project.id, { title, prompt });
    const next = await studioApi.getBundle(bundle.project.id);
    set({ bundle: next, shotId: created.shot.id, previewGenerationId: null, dirty: false });
  },

  async splitScriptToShots() {
    const bundle = get().bundle;
    if (!bundle) return;
    await get().flush();
    const source =
      bundle.project.directorScript.trim() || bundle.project.voiceoverScript.trim() || bundle.project.freePrompt.trim();
    if (!source) {
      get().notify("请先在左侧输入分集剧本或对白台本", "error");
      return;
    }
    const paragraphs = source
      .split(/\n+/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (!paragraphs.length) return;
    const baseIndex = bundle.shots.length;
    await studioApi.batchAddShots(
      bundle.project.id,
      paragraphs.map((line, i) => ({
        title: `分镜 ${baseIndex + i + 1}`,
        prompt: line,
        durationSec: 5,
      })),
    );
    const next = await studioApi.getBundle(bundle.project.id);
    set({ bundle: next, shotId: next.shots[next.shots.length - 1]?.id ?? null, dirty: false });
    get().notify(`已按段落拆分为 ${paragraphs.length} 个分镜`);
  },

  async removeShot(id) {
    const bundle = get().bundle;
    if (!bundle) return;
    const removedIndex = bundle.shots.findIndex((shot) => shot.id === id);
    const target = removedIndex >= 0 ? bundle.shots[removedIndex] : null;
    if (!target) return;

    await get().flush();
    const { shot: deleted } = await studioApi.deleteShot(id);
    const next = await studioApi.getBundle(bundle.project.id);
    const currentShotId = get().shotId;
    const fallbackShot =
      currentShotId && currentShotId !== id
        ? next.shots.find((shot) => shot.id === currentShotId) ?? next.shots[0] ?? null
        : next.shots[Math.min(removedIndex, Math.max(0, next.shots.length - 1))] ?? null;

    set((state) => ({
      bundle: next,
      shotId: fallbackShot?.id ?? null,
      previewGenerationId: fallbackShot?.selectedGenerationId ?? null,
      previewMasterPath: null,
      dirty: false,
      deletedShotStack: [
        ...state.deletedShotStack.filter((item) => item.shotId !== deleted.id),
        { projectId: bundle.project.id, shotId: deleted.id, title: deleted.title },
      ].slice(-20),
    }));

    get().notify(`已删除分镜「${deleted.title}」`, "info", {
      durationMs: 6000,
      action: {
        label: "撤销",
        onClick: () => {
          void get().undoRemoveShot(deleted.id);
        },
      },
    });
  },

  async undoRemoveShot(shotId) {
    const bundle = get().bundle;
    if (!bundle || get().restoringShot) return;

    const stack = get().deletedShotStack;
    const target = shotId
      ? stack.find((item) => item.projectId === bundle.project.id && item.shotId === shotId)
      : [...stack].reverse().find((item) => item.projectId === bundle.project.id);
    if (!target) return;

    set({ restoringShot: true });
    try {
      await get().flush();
      const { shot: restored } = await studioApi.restoreShot(target.shotId);
      const next = await studioApi.getBundle(bundle.project.id);
      set((state) => ({
        bundle: next,
        shotId: restored.id,
        previewGenerationId: restored.selectedGenerationId ?? null,
        previewMasterPath: null,
        dirty: false,
        deletedShotStack: state.deletedShotStack.filter((item) => item.shotId !== target.shotId),
      }));
      get().notify(`已恢复分镜「${restored.title}」`);
    } catch (error) {
      set((state) => ({
        deletedShotStack: state.deletedShotStack.filter((item) => item.shotId !== target.shotId),
      }));
      get().notify(error instanceof Error ? error.message : "撤销删除分镜失败", "error");
    } finally {
      set({ restoringShot: false });
    }
  },

  async moveShot(id, dir) {
    const bundle = get().bundle;
    if (!bundle) return;
    const shots = [...bundle.shots];
    const index = shots.findIndex((shot) => shot.id === id);
    const nextIdx = index + dir;
    if (index < 0 || nextIdx < 0 || nextIdx >= shots.length) return;
    const [item] = shots.splice(index, 1);
    shots.splice(nextIdx, 0, item);
    set({ dirty: true, bundle: { ...bundle, shots } });
    await get().flush();
  },

  async generate(shotId, kind) {
    await get().flush();
    const { provider, model } = get();
    try {
      await studioApi.generateShot(shotId, kind, provider, model || undefined);
      await get().refresh();
      get().notify(kind === "continue" ? "已提交续作任务" : "已提交视频生成任务");
    } catch (error) {
      get().notify(error instanceof Error ? error.message : "提交任务失败", "error");
    }
  },

  async generateBatch(options) {
    await get().flush();
    const { bundle, provider, model } = get();
    if (!bundle) return;
    const chainContinue = options?.chainContinue !== false;
    try {
      const result = await studioApi.generateBatch(bundle.project.id, {
        provider,
        model: model || undefined,
        onlyPending: options?.onlyPending !== false,
        chainContinue,
      });
      await get().refresh();
      const missingKeyframe = result.skipped.filter((item) => item.reason === "缺少首帧定妆图").length;
      if (result.submitted > 0) {
        const extra = missingKeyframe > 0 ? `，另有 ${missingKeyframe} 个 2.5D 分镜因缺少首帧已跳过` : "";
        if (chainContinue) {
          get().notify(`已按顺序提交 ${result.submitted} 个续帧分镜（上一镜完成后将自动抽尾帧续作下一镜${extra}）`);
        } else {
          get().notify(`已并发提交 ${result.submitted} 个独立分镜任务（后台最多 4 路云端 + 2 路本地并行${extra}）`);
        }
      } else if (missingKeyframe > 0) {
        get().notify(`有 ${missingKeyframe} 个 2.5D 分镜缺少首帧定妆图，请先生成或上传首帧`, "error");
      } else {
        get().notify("没有需要新提交的待生成分镜");
      }
    } catch (error) {
      get().notify(error instanceof Error ? error.message : "批量提交生成任务失败", "error");
    }
  },

  async renderStatic(shotId) {
    await get().flush();
    try {
      await studioApi.renderStaticShot(shotId);
      await get().refresh();
      get().notify("已提交本地 2.5D 静态运镜渲染任务");
    } catch (error) {
      get().notify(error instanceof Error ? error.message : "提交 2.5D 渲染失败", "error");
    }
  },

  async deliver(generationId, scale, interpolate) {
    try {
      await studioApi.deliverGeneration(generationId, scale, interpolate);
      await get().refresh();
      get().notify("已提交本地交付增强任务");
    } catch (error) {
      get().notify(error instanceof Error ? error.message : "提交交付任务失败", "error");
    }
  },

  async chooseGeneration(shotId, generationId) {
    await studioApi.selectGeneration(shotId, generationId);
    set({ previewGenerationId: generationId, previewMasterPath: null });
    await get().refresh();
    get().notify("已设为该分镜的选用版本");
  },

  async cancelJob(jobId) {
    await studioApi.cancelJob(jobId);
    await get().refresh();
    get().notify("已取消任务");
  },

  async retryJob(jobId) {
    await studioApi.retryJob(jobId);
    await get().refresh();
    get().notify("任务已重新入队");
  },

  async addAsset(body) {
    const { global, ...rest } = body;
    const isGlobal = global ?? body.kind === "style";
    const seriesId = isGlobal ? null : (get().bundle?.series.id ?? null);
    await studioApi.createAsset({ ...rest, seriesId });
    await get().refresh();
    get().notify(isGlobal ? `已保存为应用级全局资产「${body.name}」` : `已加入剧目资产圣经「${body.name}」`);
  },

  async addAssetVariant(assetId, body) {
    await studioApi.addAssetVariant(assetId, body);
    await get().refresh();
    get().notify(`已添加换装/状态变体「${body.name}」`);
  },

  async removeAsset(id) {
    await studioApi.deleteAsset(id);
    await get().refresh();
    get().notify("已删除资产");
  },

  async addAudio(name, dataUrl) {
    const bundle = get().bundle;
    if (!bundle) return;
    await studioApi.addAudio(bundle.project.id, name, dataUrl);
    await get().refresh();
    get().notify(`已导入音频「${name}」`);
  },

  async removeAudio(id) {
    await studioApi.deleteAudio(id);
    await get().refresh();
    get().notify("已删除音频轨道");
  },

  async renderMaster() {
    const bundle = get().bundle;
    if (!bundle) return;
    await get().flush();
    const timeline = bundle.project.timeline;
    const hasTimelineClips = timeline.clips.length > 0;
    const generationIds = bundle.shots
      .map((shot) => shot.selectedGenerationId)
      .filter((id): id is string => Boolean(id));
    if (!hasTimelineClips && !generationIds.length) {
      get().notify("请先为至少一个分镜生成并选用成片版本", "error");
      return;
    }
    try {
      await studioApi.muxMaster(
        bundle.project.id,
        hasTimelineClips ? { timeline } : { generationIds, audioId: bundle.audio[0]?.id ?? null },
      );
      await get().refresh();
      set({ jobsOpen: true });
      get().notify("已提交母版合成任务");
    } catch (error) {
      get().notify(error instanceof Error ? error.message : "提交母版合成失败", "error");
    }
  },

  async restoreHistory(historyId) {
    const bundle = get().bundle;
    if (!bundle) return;
    const next = await studioApi.restoreHistory(bundle.project.id, historyId);
    set({
      bundle: next,
      shotId: next.shots.find((shot) => shot.id === get().shotId)?.id ?? next.shots[0]?.id ?? null,
      dirty: false,
      saveLabel: "已恢复历史版本",
      historyOpen: false,
    });
    get().notify("已恢复所选草稿历史");
  },

  async saveProviderSettings(id, input) {
    await studioApi.updateProviderSettings(id, input);
    const health = await studioApi.getHealth();
    set({ health });
    get().notify("供应商配置已保存");
  },

  async refresh() {
    const id = get().bundle?.project.id;
    const [health, seriesRes, assetsRes, presetsRes, next] = await Promise.all([
      studioApi.getHealth(),
      studioApi.listSeries(),
      studioApi.listAssets(),
      studioApi.listPresets(),
      id ? studioApi.getBundle(id) : Promise.resolve(null),
    ]);
    const globalStyles = assetsRes.assets.filter((asset) => asset.kind === "style" && asset.seriesId === null);
    set((state) => {
      const common = {
        health,
        seriesList: seriesRes.series,
        globalStyles,
        promptPresets: presetsRes.prompts,
        cameraPresets: presetsRes.cameras,
      };
      if (!next) return common;
      if (!state.bundle) return { ...common, bundle: next };
      if (state.dirty) {
        return {
          ...common,
          bundle: {
            ...state.bundle,
            series: next.series,
            episodes: next.episodes,
            jobs: next.jobs,
            generations: next.generations,
            masters: next.masters,
            audio: next.audio,
            assets: next.assets,
            clips: next.clips,
          },
        };
      }
      return { ...common, bundle: next };
    });
  },

  async sendDirectorMessage(input) {
    const message = input.message.trim();
    if (!message || get().directorBusy || get().directorCommitting) return false;

    const prevSession = get().directorSession;
    const sourceScript = prevSession?.sourceScript || input.sourceScriptOverride?.trim() || message;
    const history = (prevSession?.messages ?? [])
      .filter((m) => !m.isError)
      .map((m) => ({ role: m.role, content: m.content }));
    const userMsg = {
      id: crypto.randomUUID(),
      role: "user" as const,
      content: (input.displayText?.trim() || message),
    };

    const nextSession: DirectorSession = {
      sourceScript,
      messages: [...(prevSession?.messages ?? []), userMsg],
      plan: prevSession?.plan ?? null,
      model: prevSession?.model ?? null,
    };
    saveStoredDirectorState(nextSession, false);
    set({
      directorBusy: true,
      directorSessionMinimized: false,
      directorSession: nextSession,
    });

    try {
      const res = await aiApi.directorChat({
        message,
        stylePrompt: input.stylePrompt,
        sourceScript,
        history,
        currentPlan: prevSession?.plan ?? null,
      });

      const totalSec = res.plan.shots.reduce((sum, s) => sum + s.durationSec, 0);
      const summaryParts = [`${res.plan.shots.length} 镜`, `约 ${totalSec}s`];
      if (res.plan.characters.length > 0) summaryParts.push(`${res.plan.characters.length} 角色`);
      if (res.plan.scenes.length > 0) summaryParts.push(`${res.plan.scenes.length} 场景`);
      if (res.plan.props.length > 0) summaryParts.push(`${res.plan.props.length} 道具`);

      const assistantMsg = {
        id: crypto.randomUUID(),
        role: "assistant" as const,
        content: res.reply,
        model: res.model,
        planSummary: summaryParts.join(" · "),
      };

      set((state) => {
        if (!state.directorSession) return state;
        const updated: DirectorSession = {
          ...state.directorSession,
          messages: [...state.directorSession.messages, assistantMsg],
          plan: res.plan,
          model: res.model,
        };
        saveStoredDirectorState(updated, state.directorSessionMinimized);
        return { directorSession: updated };
      });
      return true;
    } catch (error) {
      const errText = error instanceof Error ? error.message : "分镜方案生成失败，请稍后重试";
      get().notify(errText, "error");
      set((state) => {
        if (!state.directorSession) return state;
        const updated: DirectorSession = {
          ...state.directorSession,
          messages: [
            ...state.directorSession.messages,
            {
              id: crypto.randomUUID(),
              role: "assistant" as const,
              content: `本次生成未成功：${errText}`,
              isError: true,
            },
          ],
        };
        saveStoredDirectorState(updated, state.directorSessionMinimized);
        return { directorSession: updated };
      });
      return false;
    } finally {
      set({ directorBusy: false });
    }
  },

  updateDirectorPlanTitle(title) {
    set((state) => {
      if (!state.directorSession?.plan) return state;
      const updated: DirectorSession = {
        ...state.directorSession,
        plan: {
          ...state.directorSession.plan,
          title,
        },
      };
      saveStoredDirectorState(updated, state.directorSessionMinimized);
      return { directorSession: updated };
    });
  },

  setDirectorSessionMinimized(minimized) {
    saveStoredDirectorState(get().directorSession, minimized);
    set({ directorSessionMinimized: minimized });
  },

  resetDirectorSession() {
    if (get().directorBusy || get().directorCommitting) return;
    saveStoredDirectorState(null, false);
    set({ directorSession: null, directorSessionMinimized: false });
  },

  async commitDirectorPlanAndGenerate(opts) {
    const session = get().directorSession;
    if (!session?.plan || session.plan.shots.length === 0 || get().directorBusy || get().directorCommitting) {
      return false;
    }

    set({ directorCommitting: true });
    try {
      const planTitle = session.plan.title.trim() || session.sourceScript.split(/[\n。！？!?]/)[0].trim().slice(0, 18) || "新剧目";
      let projectId: string | null = null;

      if (opts.targetSeriesId) {
        const targetSeries = get().seriesList.find((s) => s.id === opts.targetSeriesId);
        const epName = planTitle || `第 ${(targetSeries?.episodes.length ?? 0) + 1} 集`;
        const created = await studioApi.createEpisode(opts.targetSeriesId, epName);
        projectId = created.project.id;
      } else {
        const created = await studioApi.createSeries({
          name: planTitle,
          stylePrompt: opts.stylePrompt,
          defaultDelivery: opts.delivery,
        });
        projectId = created.episode.id;
      }

      if (!projectId) return false;

      await aiApi.applyDirectorPlan(projectId, {
        directorScript: session.sourceScript,
        plan: { ...session.plan, title: planTitle },
        model: session.model ?? undefined,
        replaceExistingEmptyShots: true,
      });

      const [seriesRes, listed] = await Promise.all([studioApi.listSeries(), studioApi.listProjects()]);
      set({ seriesList: seriesRes.series, projects: listed.projects });

      await get().openProject(projectId);
      saveStoredDirectorState(null, false);
      set({ activeView: "storyboard", directorSession: null, directorSessionMinimized: false });

      // 跳转完成后在后台自动触发所有分镜生成（AI 视频 + 2.5D 补首帧与渲染）
      void get().autoGenerateCurrentProject();
      return true;
    } catch (error) {
      get().notify(error instanceof Error ? error.message : "创建分镜失败", "error");
      return false;
    } finally {
      set({ directorCommitting: false });
    }
  },

  async autoGenerateCurrentProject() {
    const bundle = get().bundle;
    if (!bundle || bundle.shots.length === 0) return;

    const projectId = bundle.project.id;
    const { health, provider, model } = get();
    const providers = health?.providers ?? [];
    const currentProviderInfo = providers.find((p) => p.id === provider);
    const effectiveProviderInfo = currentProviderInfo?.configured
      ? currentProviderInfo
      : providers.find((p) => p.configured) ?? currentProviderInfo;
    const effectiveProvider = effectiveProviderInfo?.id ?? provider;
    const effectiveModel =
      effectiveProvider === provider
        ? model || effectiveProviderInfo?.model || undefined
        : effectiveProviderInfo?.model || undefined;

    if (effectiveProvider && effectiveProvider !== provider) {
      set({ provider: effectiveProvider, model: effectiveModel || "" });
    }

    const videoShotIds = bundle.shots.filter((s) => s.motionMode !== "ken_burns").map((s) => s.id);
    const kenBurnsMissingIds = bundle.shots
      .filter((s) => s.motionMode === "ken_burns" && !s.keyframePath)
      .map((s) => s.id);

    // 先为缺失首帧的 2.5D 分镜补齐首帧，保证整条分镜链能按顺序无缝续帧
    if (kenBurnsMissingIds.length > 0) {
      get().notify(`正在为 ${kenBurnsMissingIds.length} 个 2.5D 分镜自动补齐首帧，完成后将按顺序续帧生成...`);
      try {
        await aiApi.batchGenerateKeyframes(projectId, {
          shotIds: kenBurnsMissingIds,
          onlyMissing: true,
        });
        await get().refresh();
      } catch (error) {
        get().notify(error instanceof Error ? error.message : "2.5D 分镜自动补首帧失败", "error");
      }
    }

    if (videoShotIds.length > 0 && !effectiveProviderInfo?.configured) {
      get().notify("分镜已创建，但尚未配置视频供应商密钥，请在设置中配置后批量生成", "error");
      return;
    }

    try {
      const res = await studioApi.generateBatch(projectId, {
        provider: effectiveProvider,
        model: effectiveModel,
        onlyPending: true,
        chainContinue: true,
      });
      await get().refresh();
      if (res.submitted > 0) {
        get().notify(`已按顺序提交 ${res.submitted} 个分镜（镜 1 完成后自动抽尾帧续作后续镜头）`);
      }
    } catch (error) {
      get().notify(error instanceof Error ? error.message : "自动提交续帧生成失败", "error");
    }
  },
}));
