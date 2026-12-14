import { Body, Controller, Get, HttpException, Inject, Param, Post } from "@nestjs/common";
import { asString, isId } from "@sayai/contracts";
import { AiTtsService } from "./ai-tts.service.ts";

@Controller("api/ai")
export class AiTtsController {
  constructor(@Inject(AiTtsService) private readonly aiTts: AiTtsService) {}

  @Get("voices")
  listVoices() {
    return { voices: this.aiTts.listVoicePresets() };
  }

  @Post("projects/:id/tts")
  synthesize(
    @Param("id") id: string,
    @Body()
    body: {
      name?: string;
      text?: string;
      voiceId?: string;
      speed?: number;
      emotion?: string;
      appendToTimeline?: boolean;
    },
  ) {
    if (!isId(id)) throw new HttpException({ error: "分集编号格式无效" }, 400);
    const text = asString(body?.text, 5000).trim();
    if (!text) throw new HttpException({ error: "请输入需要合成配音的台词内容" }, 400);
    return this.aiTts.synthesizeForProject(id, {
      name: asString(body?.name, 80),
      text,
      voiceId: asString(body?.voiceId, 80) || "female-yujie",
      speed: typeof body?.speed === "number" ? body.speed : 1,
      emotion: asString(body?.emotion, 40) || "neutral",
      appendToTimeline: body?.appendToTimeline !== false,
    });
  }
}
