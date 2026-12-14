import {
  CAMERA_MOVES,
  type CameraAmplitude,
  type CameraMove,
  type CameraSpeed,
  type ShotMotionMode,
} from "@sayai/contracts";
import { extractErrorMessage, requestJson, scrubSecrets } from "../http.ts";
import type { ResolvedProviderRuntime } from "../types.ts";
import {
  MINIMAX_VOICE_PRESETS,
  type DirectorChatMessage,
  type DirectorPlan,
  type DirectorPlanChatResult,
  type ScriptBreakdownCharacter,
  type ScriptBreakdownProp,
  type ScriptBreakdownResult,
  type ScriptBreakdownScene,
  type ScriptBreakdownShot,
} from "./types.ts";

const VALID_CAMERA_MOVES = new Set<CameraMove>(CAMERA_MOVES.map((m) => m.id));
const VALID_CAMERA_SPEEDS = new Set<CameraSpeed>(["slow", "medium", "fast"]);
const VALID_CAMERA_AMPLITUDES = new Set<CameraAmplitude>(["small", "medium", "large"]);
const VALID_EMOTIONS = new Set(["neutral", "happy", "sad", "angry", "fearful", "surprised"]);
const VALID_VOICE_IDS = new Set(MINIMAX_VOICE_PRESETS.map((v) => v.id));

const VOICE_LIST_PROMPT = MINIMAX_VOICE_PRESETS.map((v) => `${v.id}（${v.label}，适用：${v.style}）`).join("、");

const SYSTEM_PROMPT = `你是一位专业的漫剧与故事短片分镜导演。请将用户提供的剧本或 Markdown 剧本文本拆解为严格合法的 JSON（不要输出 Markdown 代码块标记，不要输出额外解释）。
JSON 结构必须为：
{
  "characters": [
    {
      "name": "角色名",
      "description": "外貌、发型、服饰与气质描述",
      "voiceId": "从预设音色中选择最匹配的一项",
      "voiceSuggestion": "音色与语气特征说明",
      "voiceSpeed": 1.0
    }
  ],
  "scenes": [
    {
      "name": "场景名",
      "description": "空间与氛围细节",
      "timeOfDay": "时段",
      "lighting": "布光",
      "ambience": "环境底噪"
    }
  ],
  "props": [
    {
      "name": "关键道具名",
      "description": "材质、外形、状态与剧情作用"
    }
  ],
  "shots": [
    {
      "title": "分镜标题（简短）",
      "prompt": "适合AI视频与首帧生成的中文画面提示词，包含景别、主体动作、构图、光影与氛围",
      "durationSec": 5,
      "motionMode": "video|ken_burns 之一（空镜、环境全景、道具特写、静态肖像或仅需缓慢推拉摇移的弱动态镜头填 ken_burns；包含人物大幅动作、奔跑打斗、明显表情变化或烟火水流特效填 video）",
      "cameraMove": "static|push|pull|pan_left|pan_right|tilt_up|tilt_down|truck_left|truck_right|orbit 之一",
      "cameraSpeed": "slow|medium|fast 之一",
      "cameraAmplitude": "small|medium|large 之一",
      "characters": ["出场角色名"],
      "sceneName": "所属场景名",
      "props": ["本镜出现的关键道具名"],
      "dialogueSpeaker": "说话角色名或旁白（无台词则空字符串）",
      "dialogueEmotion": "neutral|happy|sad|angry|fearful|surprised 之一",
      "dialogue": "本镜台词或旁白（若无则空字符串）"
    }
  ]
}
可选预设 voiceId：${VOICE_LIST_PROMPT}。
要求：
1. 镜头控制在 3 到 12 镜之间，景别有远中近特写节奏变化；单镜时长优先控制在 4 到 5 秒，仅在需要完整连续动作时使用 6 秒，避免无必要拉长到 8 秒以上。
2. 凡是推动剧情或反复出现的物件都应提取到 props，并在对应分镜的 props 数组中引用其名称。
3. 每镜必须给出明确的运镜方式（cameraMove、cameraSpeed、cameraAmplitude）。
4. 若剧本包含对白或旁白，请拆分到对应分镜的 dialogue、dialogueSpeaker、dialogueEmotion 中，并为每个角色匹配最贴合的 voiceId。
5. 内部思考保持极度简短，不要复述原剧本内容，直接输出紧凑合法的 JSON。`;

function inferVoiceId(rawVoiceId: unknown, hintText: string): string {
  if (typeof rawVoiceId === "string" && VALID_VOICE_IDS.has(rawVoiceId.trim())) {
    return rawVoiceId.trim();
  }
  const text = hintText.toLowerCase();
  if (/旁白|解说|叙述/.test(text)) {
    return /女|温柔|故事/.test(text) ? "presenter_female" : "presenter_male";
  }
  if (/霸道|低沉|沧桑|武侠|反派|大叔|雄浑/.test(text)) return "male-qn-badao";
  if (/成熟男|沉稳|精英|冷静男|总裁/.test(text)) return "male-qn-jingying";
  if (/男|少年|青年|小伙|男孩/.test(text)) return "male-qn-qingse";
  if (/少女|清甜|萝莉|俏皮|女孩|活泼/.test(text)) return "female-shaonv";
  if (/温柔|知性|成熟女|母|姐姐/.test(text)) return "female-chengshu";
  return "female-yujie";
}

function normalizeCameraMove(value: unknown): CameraMove | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim() as CameraMove;
  return VALID_CAMERA_MOVES.has(trimmed) ? trimmed : undefined;
}

function normalizeCameraSpeed(value: unknown): CameraSpeed {
  if (typeof value === "string") {
    const trimmed = value.trim() as CameraSpeed;
    if (VALID_CAMERA_SPEEDS.has(trimmed)) return trimmed;
  }
  return "medium";
}

function normalizeCameraAmplitude(value: unknown): CameraAmplitude {
  if (typeof value === "string") {
    const trimmed = value.trim() as CameraAmplitude;
    if (VALID_CAMERA_AMPLITUDES.has(trimmed)) return trimmed;
  }
  return "medium";
}

function normalizeEmotion(value: unknown): string {
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if (VALID_EMOTIONS.has(trimmed)) return trimmed;
  }
  return "neutral";
}

const HIGH_MOTION_RE =
  /破土|裂开|崩裂|坍塌|奔跑|疾驰|冲向|追逐|打斗|搏斗|挥剑|劈砍|拔剑|起跳|坠落|翻滚|爆炸|飞溅|猛扣|骤然|狂风|烈火|涌出|嘶吼|大喊|咆哮|挣扎|转身|挥手|走来|走出|流泪|哭泣/;
const LOW_MOTION_RE =
  /空镜|远景|全景|静物|环境|定格|凝视|静立|伫立|背影|沉思|建筑|山河|夜景|剪影|俯瞰|航拍|氛围|气氛|静止|特写/;

function normalizeMotionMode(value: unknown, title: string, prompt: string, cameraMove?: CameraMove): ShotMotionMode {
  if (typeof value === "string") {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === "ken_burns" || trimmed === "2.5d" || trimmed === "static") return "ken_burns";
    if (trimmed === "video") return "video";
  }
  const text = `${title} ${prompt}`;
  if (HIGH_MOTION_RE.test(text)) return "video";
  if (cameraMove === "static" || LOW_MOTION_RE.test(text)) return "ken_burns";
  return "video";
}

function extractJsonCandidate(rawText: string): string | null {
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  // 处理未闭合思考块导致的前缀残留
  const openThink = cleaned.lastIndexOf("<think>");
  if (openThink >= 0) {
    cleaned = cleaned.slice(0, openThink).trim();
  }
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch && fenceMatch[1].includes("{")) {
    cleaned = fenceMatch[1].trim();
  } else {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  }
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return cleaned.slice(start, end + 1);
}

function tryParseJson(candidate: string): any | null {
  try {
    return JSON.parse(candidate);
  } catch {
    // 清理模型偶发的尾随逗号后重试
    const repaired = candidate.replace(/,\s*([}\]])/g, "$1");
    try {
      return JSON.parse(repaired);
    } catch {
      return null;
    }
  }
}

export function parseBreakdownJson(rawText: string): {
  characters: ScriptBreakdownCharacter[];
  scenes: ScriptBreakdownScene[];
  props: ScriptBreakdownProp[];
  shots: ScriptBreakdownShot[];
} | null {
  const candidate = extractJsonCandidate(rawText);
  if (!candidate) return null;
  const parsed = tryParseJson(candidate);
  if (!parsed || typeof parsed !== "object") return null;

  const rawShots = Array.isArray(parsed.shots)
    ? parsed.shots
    : Array.isArray(parsed.storyboard)
      ? parsed.storyboard
      : [];

  const shots: ScriptBreakdownShot[] = rawShots
    .map((s: any, idx: number) => {
      if (!s || typeof s !== "object") return null;
      const promptText =
        typeof s.prompt === "string" && s.prompt.trim()
          ? s.prompt.trim()
          : typeof s.visualPrompt === "string" && s.visualPrompt.trim()
            ? s.visualPrompt.trim()
            : typeof s.visual_prompt === "string" && s.visual_prompt.trim()
              ? s.visual_prompt.trim()
              : typeof s.description === "string" && s.description.trim()
                ? s.description.trim()
                : "";
      if (!promptText) return null;
      const cameraMove = normalizeCameraMove(s.cameraMove ?? s.camera_move);
      const title = typeof s.title === "string" && s.title.trim() ? s.title.trim().slice(0, 60) : `分镜 ${idx + 1}`;
      const motionMode = normalizeMotionMode(s.motionMode ?? s.motion_mode, title, promptText, cameraMove);
      return {
        title,
        prompt: promptText.slice(0, 2000),
        durationSec: Number.isFinite(Number(s.durationSec ?? s.duration_sec))
          ? Math.min(15, Math.max(2, Math.round(Number(s.durationSec ?? s.duration_sec))))
          : 5,
        motionMode,
        cameraMove,
        cameraSpeed: cameraMove ? normalizeCameraSpeed(s.cameraSpeed ?? s.camera_speed) : undefined,
        cameraAmplitude: cameraMove ? normalizeCameraAmplitude(s.cameraAmplitude ?? s.camera_amplitude) : undefined,
        characters: Array.isArray(s.characters)
          ? s.characters.filter((c: unknown) => typeof c === "string" && c.trim()).map((c: string) => c.trim())
          : [],
        sceneName:
          typeof (s.sceneName ?? s.scene_name) === "string" && String(s.sceneName ?? s.scene_name).trim()
            ? String(s.sceneName ?? s.scene_name).trim()
            : undefined,
        props: Array.isArray(s.props)
          ? s.props.filter((p: unknown) => typeof p === "string" && p.trim()).map((p: string) => p.trim())
          : [],
        dialogue: typeof s.dialogue === "string" ? s.dialogue.trim().slice(0, 600) : "",
        dialogueSpeaker:
          typeof (s.dialogueSpeaker ?? s.dialogue_speaker) === "string"
            ? String(s.dialogueSpeaker ?? s.dialogue_speaker).trim().slice(0, 40)
            : "",
        dialogueEmotion: normalizeEmotion(s.dialogueEmotion ?? s.dialogue_emotion),
      };
    })
    .filter((s: ScriptBreakdownShot | null): s is ScriptBreakdownShot => Boolean(s))
    .slice(0, 30);

  if (!shots.length) return null;

  const characters: ScriptBreakdownCharacter[] = Array.isArray(parsed.characters)
    ? parsed.characters
        .filter((c: any) => c && typeof c.name === "string" && c.name.trim())
        .slice(0, 12)
        .map((c: any) => {
          const name = String(c.name).trim().slice(0, 40);
          const description = typeof c.description === "string" ? c.description.trim().slice(0, 500) : "";
          const rawVoiceSuggestion = c.voiceSuggestion ?? c.voice_suggestion;
          const voiceSuggestion =
            typeof rawVoiceSuggestion === "string" && rawVoiceSuggestion.trim()
              ? rawVoiceSuggestion.trim().slice(0, 60)
              : undefined;
          const voiceId = inferVoiceId(c.voiceId ?? c.voice_id, `${name} ${voiceSuggestion || ""} ${description}`);
          const rawSpeed = Number(c.voiceSpeed ?? c.voice_speed);
          const voiceSpeed = Number.isFinite(rawSpeed)
            ? Math.round(Math.min(1.5, Math.max(0.7, rawSpeed)) * 100) / 100
            : 1;
          return {
            name,
            description,
            voiceId,
            voiceSuggestion,
            voiceSpeed,
          };
        })
    : [];

  const scenes: ScriptBreakdownScene[] = Array.isArray(parsed.scenes)
    ? parsed.scenes
        .filter((s: any) => s && typeof s.name === "string" && s.name.trim())
        .slice(0, 12)
        .map((s: any) => ({
          name: String(s.name).trim().slice(0, 40),
          description: typeof s.description === "string" ? s.description.trim().slice(0, 500) : "",
          timeOfDay: typeof (s.timeOfDay ?? s.time_of_day) === "string" ? String(s.timeOfDay ?? s.time_of_day).trim().slice(0, 40) : "",
          lighting: typeof s.lighting === "string" ? s.lighting.trim().slice(0, 80) : "",
          ambience: typeof s.ambience === "string" ? s.ambience.trim().slice(0, 80) : "",
        }))
    : [];

  const props: ScriptBreakdownProp[] = Array.isArray(parsed.props)
    ? parsed.props
        .filter((p: any) => p && typeof p.name === "string" && p.name.trim())
        .slice(0, 16)
        .map((p: any) => ({
          name: String(p.name).trim().slice(0, 40),
          description: typeof p.description === "string" ? p.description.trim().slice(0, 500) : "",
        }))
    : [];

  return { characters, scenes, props, shots };
}

const DIRECTOR_CHAT_SYSTEM_PROMPT = `你是 SayAi 的专业漫剧与短片分镜导演 Agent。用户会先给你一段故事创意或分场剧本，你先输出完整的角色、场景、道具与可拍分镜方案；随后用户可能会通过多轮对话要求修改（如增删镜头、调整景别/运镜/时长/情绪/台词/画风/2.5D与AI视频模式、增加或改动角色场景等）。

你必须严格只返回合法的 JSON 对象（不要输出 Markdown 代码块标记，不要输出 JSON 以外的文字），结构如下：
{
  "reply": "给创作者的简洁中文导演说明（2 到 4 句话：首轮简述拆镜思路、镜数与节奏；后续调整轮次明确说明本次按要求改了哪些镜头或设定，并提示可继续微调或点击生成分镜）",
  "title": "简短剧名或分集标题（18 字以内）",
  "characters": [
    {
      "name": "角色名",
      "description": "外貌、发型、服饰与气质描述",
      "voiceId": "从预设音色中选择最匹配的一项",
      "voiceSuggestion": "音色与语气特征说明",
      "voiceSpeed": 1.0
    }
  ],
  "scenes": [
    {
      "name": "场景名",
      "description": "空间与氛围细节",
      "timeOfDay": "时段",
      "lighting": "布光",
      "ambience": "环境底噪"
    }
  ],
  "props": [
    {
      "name": "关键道具名",
      "description": "材质、外形、状态与剧情作用"
    }
  ],
  "shots": [
    {
      "title": "分镜标题（简短）",
      "prompt": "适合AI视频与首帧生成的中文画面提示词，包含景别、主体动作、构图、光影与氛围",
      "durationSec": 5,
      "motionMode": "video|ken_burns 之一（空镜、环境全景、道具特写、静态肖像或仅需缓慢推拉摇移的弱动态镜头填 ken_burns；包含人物大幅动作、奔跑打斗、明显表情变化或烟火水流特效填 video）",
      "cameraMove": "static|push|pull|pan_left|pan_right|tilt_up|tilt_down|truck_left|truck_right|orbit 之一",
      "cameraSpeed": "slow|medium|fast 之一",
      "cameraAmplitude": "small|medium|large 之一",
      "characters": ["出场角色名"],
      "sceneName": "所属场景名",
      "props": ["本镜出现的关键道具名"],
      "dialogueSpeaker": "说话角色名或旁白（无台词则空字符串）",
      "dialogueEmotion": "neutral|happy|sad|angry|fearful|surprised 之一",
      "dialogue": "本镜台词或旁白（若无则空字符串）"
    }
  ]
}
可选预设 voiceId：${VOICE_LIST_PROMPT}。
要求：
1. 每次都必须返回修改后的完整方案（包含完整的 characters、scenes、props、shots），未要求改动的部分保持原样不要无故丢失。
2. 镜头通常控制在 3 到 12 镜（除非用户明确要求更多或更少），景别有远中近特写节奏变化；单镜时长优先控制在 4 到 5 秒，除非用户另有要求。
3. 每镜必须给出明确的运镜方式（cameraMove、cameraSpeed、cameraAmplitude）与 motionMode。
4. 若包含对白或旁白，拆分到对应分镜的 dialogue、dialogueSpeaker、dialogueEmotion 中。
5. 内部思考保持极度简短，直接输出紧凑合法的 JSON。`;

export function parseDirectorPlanJson(
  rawText: string,
  fallbackTitle = "新剧目",
): { reply: string; plan: DirectorPlan } | null {
  const breakdown = parseBreakdownJson(rawText);
  if (!breakdown) return null;
  const candidate = extractJsonCandidate(rawText);
  const parsed = candidate ? tryParseJson(candidate) : null;
  const rawTitle =
    parsed && typeof parsed.title === "string" && parsed.title.trim()
      ? parsed.title.trim().slice(0, 40)
      : fallbackTitle.trim().slice(0, 40) || "新剧目";
  const totalSec = breakdown.shots.reduce((sum, s) => sum + s.durationSec, 0);
  const defaultReply = `已规划 ${breakdown.shots.length} 个分镜（约 ${totalSec}s）、${breakdown.characters.length} 个角色与 ${breakdown.scenes.length} 个场景。你可以继续提出调整意见，确认无误后点击「生成分镜」。`;
  const reply =
    parsed && typeof parsed.reply === "string" && parsed.reply.trim()
      ? parsed.reply.trim().slice(0, 1200)
      : defaultReply;
  return {
    reply,
    plan: {
      title: rawTitle,
      ...breakdown,
    },
  };
}

const DEFAULT_TEXT_MODELS = ["MiniMax-M3.1-Flash", "MiniMax-M3", "MiniMax-M1"];
// 推理模型的思考链与正式输出共享 max_tokens 预算，需预留充足上限并在超限时自动降档
const PRIMARY_MAX_TOKENS = 32768;
const FALLBACK_MAX_TOKENS = 16384;

function isModelUnavailableMessage(message: string): boolean {
  return /no longer available|model.*not found|invalid model|unsupported model|not exist/i.test(message);
}

function isResponseFormatUnsupported(message: string): boolean {
  return /response_format|json_object|reasoning_split/i.test(message);
}

function isMaxTokensInvalid(message: string): boolean {
  return /max_tokens|max_completion_tokens|token.*limit|too large|exceed/i.test(message);
}

export async function breakdownScriptWithMiniMax(
  runtime: ResolvedProviderRuntime,
  input: { script: string; stylePrompt?: string; model?: string },
): Promise<ScriptBreakdownResult> {
  if (!runtime.key || !runtime.origin) {
    return { ok: false, message: "MiniMax 尚未配置密钥或接口地址" };
  }
  const script = input.script.trim();
  if (!script) return { ok: false, message: "请先输入剧本或故事内容" };

  const explicitModel = input.model?.trim() || process.env.MINIMAX_TEXT_MODEL?.trim();
  const candidateModels = explicitModel ? [explicitModel] : DEFAULT_TEXT_MODELS;
  const baseUserContent = [
    input.stylePrompt?.trim() ? `剧目全局画风：${input.stylePrompt.trim()}` : "",
    `请拆解以下分集剧本（直接输出完整紧凑 JSON，思考过程尽量简短，单镜画面提示词保持在 100 字以内）：\n${script.slice(0, 12000)}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const compactUserContent = [
    input.stylePrompt?.trim() ? `剧目全局画风：${input.stylePrompt.trim()}` : "",
    `请用极简推理直接输出紧凑 JSON，将本集拆解为 6 到 8 个核心分镜，角色与场景描述各控制在 60 字以内，单镜画面提示词控制在 80 字以内：\n${script.slice(0, 12000)}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  let lastError = "剧本拆镜请求失败";

  for (let i = 0; i < candidateModels.length; i += 1) {
    const model = candidateModels[i];
    const requestOnce = async (opts: { useStructuredOptions: boolean; maxTokens: number; compact: boolean }) => {
      const body: Record<string, unknown> = {
        model,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: opts.compact ? compactUserContent : baseUserContent },
        ],
        temperature: 0.3,
        max_tokens: opts.maxTokens,
      };
      if (opts.useStructuredOptions) {
        body.response_format = { type: "json_object" };
        body.reasoning_split = true;
      }
      return requestJson(
        `${runtime.origin}/v1/text/chatcompletion_v2`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${runtime.key}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        },
        180_000,
        [runtime.key],
      );
    };

    const runWithAdaptations = async (compact: boolean) => {
      let useStructured = true;
      let maxTokens = PRIMARY_MAX_TOKENS;
      let res = await requestOnce({ useStructuredOptions: useStructured, maxTokens, compact });

      const readErr = (r: typeof res) =>
        r.status < 200 || r.status >= 300
          ? extractErrorMessage(r.json, r.text, r.status, [runtime.key])
          : r.json?.base_resp && Number(r.json.base_resp.status_code) !== 0
            ? scrubSecrets(r.json.base_resp.status_msg || "", [runtime.key])
            : "";

      let err = readErr(res);
      if (err && isResponseFormatUnsupported(err)) {
        useStructured = false;
        res = await requestOnce({ useStructuredOptions: useStructured, maxTokens, compact });
        err = readErr(res);
      }
      if (err && isMaxTokensInvalid(err) && maxTokens > FALLBACK_MAX_TOKENS) {
        maxTokens = FALLBACK_MAX_TOKENS;
        res = await requestOnce({ useStructuredOptions: useStructured, maxTokens, compact });
        err = readErr(res);
      }
      return { res, err, maxTokens };
    };

    try {
      for (const compact of [false, true]) {
        const { res, err, maxTokens } = await runWithAdaptations(compact);
        if (err) {
          lastError = err;
          if (i < candidateModels.length - 1 && isModelUnavailableMessage(err)) break;
          return { ok: false, message: err };
        }

        const choice = res.json?.choices?.[0];
        const content: string = choice?.message?.content || "";
        const reasoningLen =
          typeof choice?.message?.reasoning_content === "string"
            ? choice.message.reasoning_content.length
            : Array.isArray(choice?.message?.reasoning_details)
              ? JSON.stringify(choice.message.reasoning_details).length
              : 0;
        const finishReason: string = choice?.finish_reason || "";
        const parsed = parseBreakdownJson(content);
        if (parsed) {
          return { ok: true, ...parsed, model };
        }

        console.warn(
          `[sayai] 剧本拆解 JSON 解析失败 model=${model} compact=${compact} max_tokens=${maxTokens} finish_reason=${finishReason} reasoning_len=${reasoningLen} len=${content.length} preview=${JSON.stringify(content.slice(0, 240))}`,
        );

        if (finishReason === "length") {
          lastError = `模型（${model}）输出达到长度上限被截断，请缩短单集剧本后重试`;
          if (!compact) continue;
          break;
        }
        lastError = `模型（${model}）返回的分镜结构无法解析，请稍后重试`;
        if (!compact) continue;
        break;
      }
    } catch (error: any) {
      return { ok: false, message: scrubSecrets(error?.message || "剧本拆镜请求失败", [runtime.key]) };
    }
  }

  return { ok: false, message: lastError };
}

export async function chatDirectorPlanWithMiniMax(
  runtime: ResolvedProviderRuntime,
  input: {
    message: string;
    stylePrompt?: string;
    sourceScript?: string;
    history?: DirectorChatMessage[];
    currentPlan?: DirectorPlan | null;
    model?: string;
  },
): Promise<DirectorPlanChatResult> {
  if (!runtime.key || !runtime.origin) {
    return { ok: false, message: "MiniMax 尚未配置密钥或接口地址" };
  }
  const message = input.message.trim();
  if (!message) return { ok: false, message: "请输入故事内容或调整意见" };

  const explicitModel = input.model?.trim() || process.env.MINIMAX_TEXT_MODEL?.trim();
  const candidateModels = explicitModel ? [explicitModel] : DEFAULT_TEXT_MODELS;

  const fallbackTitle =
    input.currentPlan?.title?.trim() ||
    (input.sourceScript || message).split(/[\n。！？!?]/)[0].trim().slice(0, 18) ||
    "新剧目";

  const recentHistory = (input.history ?? [])
    .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content.trim().slice(0, 1600) }));

  const buildUserTurn = (compact: boolean): string => {
    const parts: string[] = [];
    if (input.stylePrompt?.trim()) {
      parts.push(`剧目全局画风：${input.stylePrompt.trim()}`);
    }
    if (input.currentPlan) {
      if (input.sourceScript?.trim()) {
        parts.push(`原始故事/剧本参考：\n${input.sourceScript.trim().slice(0, 4000)}`);
      }
      parts.push(`当前分镜方案 JSON：\n${JSON.stringify(input.currentPlan).slice(0, 16000)}`);
      parts.push(
        compact
          ? `请按以下调整意见修改上述方案，直接输出紧凑合法的完整 JSON（单镜画面提示词控制在 80 字以内）：\n${message.slice(0, 4000)}`
          : `请按以下调整意见修改上述方案，并在 reply 中简要说明调整了哪些内容，直接输出完整紧凑 JSON：\n${message.slice(0, 4000)}`,
      );
    } else {
      parts.push(
        compact
          ? `请用极简推理直接输出紧凑 JSON，将故事拆解为 5 到 8 个核心分镜，角色与场景描述控制在 60 字以内，单镜画面提示词控制在 80 字以内：\n${message.slice(0, 12000)}`
          : `请拆解以下故事/剧本为可拍分镜方案（直接输出完整紧凑 JSON，思考过程尽量简短，单镜画面提示词保持在 100 字以内）：\n${message.slice(0, 12000)}`,
      );
    }
    return parts.join("\n\n");
  };

  let lastError = "导演 Agent 规划请求失败";

  for (let i = 0; i < candidateModels.length; i += 1) {
    const model = candidateModels[i];
    const requestOnce = async (opts: { useStructuredOptions: boolean; maxTokens: number; compact: boolean }) => {
      const body: Record<string, unknown> = {
        model,
        messages: [
          { role: "system", content: DIRECTOR_CHAT_SYSTEM_PROMPT },
          ...recentHistory,
          { role: "user", content: buildUserTurn(opts.compact) },
        ],
        temperature: 0.35,
        max_tokens: opts.maxTokens,
      };
      if (opts.useStructuredOptions) {
        body.response_format = { type: "json_object" };
        body.reasoning_split = true;
      }
      return requestJson(
        `${runtime.origin}/v1/text/chatcompletion_v2`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${runtime.key}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        },
        180_000,
        [runtime.key],
      );
    };

    const runWithAdaptations = async (compact: boolean) => {
      let useStructured = true;
      let maxTokens = PRIMARY_MAX_TOKENS;
      let res = await requestOnce({ useStructuredOptions: useStructured, maxTokens, compact });

      const readErr = (r: typeof res) =>
        r.status < 200 || r.status >= 300
          ? extractErrorMessage(r.json, r.text, r.status, [runtime.key])
          : r.json?.base_resp && Number(r.json.base_resp.status_code) !== 0
            ? scrubSecrets(r.json.base_resp.status_msg || "", [runtime.key])
            : "";

      let err = readErr(res);
      if (err && isResponseFormatUnsupported(err)) {
        useStructured = false;
        res = await requestOnce({ useStructuredOptions: useStructured, maxTokens, compact });
        err = readErr(res);
      }
      if (err && isMaxTokensInvalid(err) && maxTokens > FALLBACK_MAX_TOKENS) {
        maxTokens = FALLBACK_MAX_TOKENS;
        res = await requestOnce({ useStructuredOptions: useStructured, maxTokens, compact });
        err = readErr(res);
      }
      return { res, err, maxTokens };
    };

    try {
      for (const compact of [false, true]) {
        const { res, err, maxTokens } = await runWithAdaptations(compact);
        if (err) {
          lastError = err;
          if (i < candidateModels.length - 1 && isModelUnavailableMessage(err)) break;
          return { ok: false, message: err };
        }

        const choice = res.json?.choices?.[0];
        const content: string = choice?.message?.content || "";
        const finishReason: string = choice?.finish_reason || "";
        const parsed = parseDirectorPlanJson(content, fallbackTitle);
        if (parsed) {
          return { ok: true, reply: parsed.reply, plan: parsed.plan, model };
        }

        console.warn(
          `[sayai] 导演对话规划 JSON 解析失败 model=${model} compact=${compact} max_tokens=${maxTokens} finish_reason=${finishReason} len=${content.length} preview=${JSON.stringify(content.slice(0, 240))}`,
        );

        if (finishReason === "length") {
          lastError = `模型（${model}）输出达到长度上限被截断，请精简描述或减少分镜数后重试`;
          if (!compact) continue;
          break;
        }
        lastError = `模型（${model}）返回的分镜方案无法解析，请稍后重试`;
        if (!compact) continue;
        break;
      }
    } catch (error: any) {
      return { ok: false, message: scrubSecrets(error?.message || "导演 Agent 规划请求失败", [runtime.key]) };
    }
  }

  return { ok: false, message: lastError };
}
