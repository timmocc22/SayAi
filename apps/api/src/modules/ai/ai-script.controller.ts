import { Body, Controller, HttpException, Inject, Param, Post } from "@nestjs/common";
import { asString, isId } from "@sayai/contracts";
import { AiScriptService } from "./ai-script.service.ts";

@Controller("api/ai")
export class AiScriptController {
  constructor(@Inject(AiScriptService) private readonly aiScript: AiScriptService) {}

  @Post("projects/:id/breakdown")
  breakdown(@Param("id") id: string, @Body() body: { script?: string }) {
    if (!isId(id)) throw new HttpException({ error: "分集编号格式无效" }, 400);
    return this.aiScript.breakdownProjectScript(id, asString(body?.script, 20000));
  }

  @Post("projects/:id/import-markdown")
  importMarkdown(@Param("id") id: string, @Body() body: { filename?: string; content?: string }) {
    if (!isId(id)) throw new HttpException({ error: "分集编号格式无效" }, 400);
    return this.aiScript.importMarkdownAndBreakdown(
      id,
      asString(body?.filename, 200),
      asString(body?.content, 50000),
    );
  }
}
