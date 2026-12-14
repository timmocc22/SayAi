import { Body, Controller, HttpException, Inject, Param, Post } from "@nestjs/common";
import { asString, isId } from "@sayai/contracts";
import { AiImageService } from "./ai-image.service.ts";

@Controller("api/ai")
export class AiImageController {
  constructor(@Inject(AiImageService) private readonly aiImage: AiImageService) {}

  @Post("projects/:id/keyframes/batch")
  generateProjectKeyframesBatch(
    @Param("id") id: string,
    @Body() body: { onlyMissing?: boolean; shotIds?: string[] },
  ) {
    if (!isId(id)) throw new HttpException({ error: "分集编号格式无效" }, 400);
    const shotIds = Array.isArray(body?.shotIds)
      ? body.shotIds.filter((item): item is string => typeof item === "string" && isId(item))
      : undefined;
    return this.aiImage.generateProjectKeyframesBatch(id, {
      onlyMissing: body?.onlyMissing !== false,
      shotIds,
    });
  }

  @Post("shots/:id/keyframe")
  generateShotKeyframe(@Param("id") id: string, @Body() body: { prompt?: string }) {
    if (!isId(id)) throw new HttpException({ error: "分镜编号格式无效" }, 400);
    return this.aiImage.generateShotKeyframe(id, asString(body?.prompt, 2000));
  }

  @Post("assets/:id/generate-angle")
  generateAssetAngle(@Param("id") id: string, @Body() body: { label?: string }) {
    if (!isId(id)) throw new HttpException({ error: "资产编号格式无效" }, 400);
    return this.aiImage.generateAssetReference(id, asString(body?.label, 40) || "AI 定妆图");
  }
}
