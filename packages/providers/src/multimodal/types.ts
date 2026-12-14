import type { CameraAmplitude, CameraMove, CameraSpeed, ShotMotionMode } from "@sayai/contracts";

export type ImageGenerationRequest = {
  prompt: string;
  aspectRatio: string;
  subjectReferenceDataUrl?: string | null;
  model?: string;
};

export type ImageGenerationResult =
  | { ok: true; mime: string; data: Buffer; model: string }
  | { ok: false; message: string };

export type TtsSynthesisRequest = {
  text: string;
  voiceId: string;
  speed?: number;
  emotion?: string;
  model?: string;
};

export type TtsSynthesisResult =
  | { ok: true; mime: string; data: Buffer; model: string }
  | { ok: false; message: string };

export type ScriptBreakdownCharacter = {
  name: string;
  description: string;
  voiceId?: string;
  voiceSuggestion?: string;
  voiceSpeed?: number;
};

export type ScriptBreakdownScene = {
  name: string;
  description: string;
  timeOfDay?: string;
  lighting?: string;
  ambience?: string;
};

export type ScriptBreakdownProp = {
  name: string;
  description: string;
};

export type ScriptBreakdownShot = {
  title: string;
  prompt: string;
  durationSec: number;
  motionMode?: ShotMotionMode;
  cameraMove?: CameraMove;
  cameraSpeed?: CameraSpeed;
  cameraAmplitude?: CameraAmplitude;
  characters?: string[];
  sceneName?: string;
  props?: string[];
  dialogue?: string;
  dialogueSpeaker?: string;
  dialogueEmotion?: string;
  sketchSvg?: string;
};

export type ScriptBreakdownResult =
  | {
      ok: true;
      characters: ScriptBreakdownCharacter[];
      scenes: ScriptBreakdownScene[];
      props: ScriptBreakdownProp[];
      shots: ScriptBreakdownShot[];
      model: string;
    }
  | { ok: false; message: string };

export type DirectorPlan = {
  title: string;
  characters: ScriptBreakdownCharacter[];
  scenes: ScriptBreakdownScene[];
  props: ScriptBreakdownProp[];
  shots: ScriptBreakdownShot[];
};

export type DirectorChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export type DirectorPlanChatResult =
  | {
      ok: true;
      reply: string;
      plan: DirectorPlan;
      model: string;
    }
  | { ok: false; message: string };

export type VoicePreset = {
  id: string;
  label: string;
  style: string;
};

export const MINIMAX_VOICE_PRESETS: VoicePreset[] = [
  { id: "male-qn-qingse", label: "青涩青年男声", style: "少年/男主" },
  { id: "male-qn-jingying", label: "沉稳精英男声", style: "成熟/反派" },
  { id: "male-qn-badao", label: "低沉霸道男声", style: "强气场/武侠" },
  { id: "female-shaonv", label: "清甜少女音", style: "少女/女主" },
  { id: "female-yujie", label: "冷静御姐音", style: "高冷/悬疑女主" },
  { id: "female-chengshu", label: "温柔成熟女声", style: "旁白/知性" },
  { id: "presenter_male", label: "悬疑解说男旁白", style: "旁白/叙事" },
  { id: "presenter_female", label: "故事感女旁白", style: "旁白/情感" },
];
