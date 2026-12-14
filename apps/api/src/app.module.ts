import { Module } from "@nestjs/common";
import { loadEnv } from "./config.ts";
import { DatabaseService } from "./database/database.service.ts";
import { AssetsRepository } from "./database/repositories/assets.repository.ts";
import { ClipsRepository } from "./database/repositories/clips.repository.ts";
import { JobsRepository } from "./database/repositories/jobs.repository.ts";
import { PresetsRepository } from "./database/repositories/presets.repository.ts";
import { ProjectsRepository } from "./database/repositories/projects.repository.ts";
import { SeriesRepository } from "./database/repositories/series.repository.ts";
import { SettingsRepository } from "./database/repositories/settings.repository.ts";
import { EventBusService } from "./events/event-bus.service.ts";
import { SchedulerService } from "./jobs/scheduler.service.ts";
import { AiImageController } from "./modules/ai/ai-image.controller.ts";
import { AiImageService } from "./modules/ai/ai-image.service.ts";
import { AiScriptController } from "./modules/ai/ai-script.controller.ts";
import { AiScriptService } from "./modules/ai/ai-script.service.ts";
import { AiTtsController } from "./modules/ai/ai-tts.controller.ts";
import { AiTtsService } from "./modules/ai/ai-tts.service.ts";
import { AssetsController } from "./modules/assets/assets.controller.ts";
import { ClipsController } from "./modules/clips/clips.controller.ts";
import { FilesController } from "./modules/files/files.controller.ts";
import { GenerationController } from "./modules/generation/generation.controller.ts";
import { PresetsController } from "./modules/presets/presets.controller.ts";
import { ProjectsController } from "./modules/projects/projects.controller.ts";
import { SeriesController } from "./modules/series/series.controller.ts";
import { SettingsController } from "./modules/settings/settings.controller.ts";
import { ProviderRuntimeService } from "./providers/provider-runtime.service.ts";
import { LocalStorageAdapter } from "./storage/storage.adapter.ts";

loadEnv();

@Module({
  controllers: [
    SeriesController,
    ProjectsController,
    AssetsController,
    ClipsController,
    PresetsController,
    GenerationController,
    SettingsController,
    FilesController,
    AiImageController,
    AiTtsController,
    AiScriptController,
  ],
  providers: [
    LocalStorageAdapter,
    DatabaseService,
    EventBusService,
    SeriesRepository,
    ProjectsRepository,
    AssetsRepository,
    ClipsRepository,
    PresetsRepository,
    JobsRepository,
    SettingsRepository,
    ProviderRuntimeService,
    SchedulerService,
    AiImageService,
    AiTtsService,
    AiScriptService,
  ],
})
export class AppModule {}
