import "reflect-metadata";
import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { json, urlencoded } from "express";
import { AppModule } from "./app.module.ts";
import { getConfig } from "./config.ts";

@Catch()
class StudioFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    if (exception instanceof HttpException) {
      const body = exception.getResponse();
      const payload = typeof body === "string" ? { error: body } : body;
      response.status(exception.getStatus()).json(payload);
      return;
    }
    const message = exception instanceof Error ? exception.message : "服务器错误";
    response.status(500).json({ error: message });
  }
}

export async function createApp() {
  const app = await NestFactory.create(AppModule, { logger: ["error", "warn"] });
  app.use(json({ limit: "80mb" }));
  app.use(urlencoded({ extended: true, limit: "80mb" }));
  app.enableCors({ origin: true });
  app.useGlobalFilters(new StudioFilter());
  return app;
}

export async function startTestServer() {
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    host: "127.0.0.1",
    port,
    dataDir: getConfig().dataDir,
    close: () => app.close(),
  };
}

const entry = process.argv[1] ?? "";
if (entry.endsWith("main.ts") || entry.endsWith("main.js")) {
  const cfg = getConfig();
  const app = await createApp();
  await app.listen(cfg.port, cfg.host);
  console.log(`SayAi API  http://${cfg.host}:${cfg.port}`);
  console.log(`数据  ${cfg.dataDir}`);
}
