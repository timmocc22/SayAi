import { Body, Controller, Delete, Get, HttpException, Inject, Param, Post, Put, Query } from "@nestjs/common";
import {
  asSceneMeta,
  asString,
  asVoiceProfile,
  DEFAULT_WORKSPACE_ID,
  isAssetKind,
  isId,
  type Angle,
  type AssetKind,
  type AssetVariant,
} from "@sayai/contracts";
import { AssetsRepository } from "../../database/repositories/assets.repository.ts";
import { EventBusService } from "../../events/event-bus.service.ts";
import { decodeDataUrl, extForMime } from "../../files.ts";
import { LocalStorageAdapter } from "../../storage/storage.adapter.ts";

function fail(status: number, message: string): never {
  throw new HttpException({ error: message }, status);
}

@Controller("api/assets")
export class AssetsController {
  constructor(
    @Inject(AssetsRepository) private readonly assets: AssetsRepository,
    @Inject(LocalStorageAdapter) private readonly storage: LocalStorageAdapter,
    @Inject(EventBusService) private readonly events: EventBusService,
  ) {}

  private saveAngles(assetId: string, prefix: string, incoming: { label?: string; dataUrl?: string }[]): Angle[] {
    const angles: Angle[] = [];
    for (const [index, angle] of incoming.slice(0, 8).entries()) {
      if (typeof angle?.dataUrl !== "string") continue;
      const decoded = decodeDataUrl(angle.dataUrl);
      if (!decoded || !decoded.mime.startsWith("image/")) continue;
      if (decoded.data.length > 15 * 1024 * 1024) fail(413, "单张参考图大小不能超过 15MB");
      const filename = `${prefix}${index}${extForMime(decoded.mime)}`;
      const relPath = `assets/${assetId}/${filename}`;
      this.storage.writeBuffer(relPath, decoded.data);
      angles.push({ label: asString(angle.label, 40) || `角度 ${index + 1}`, path: relPath });
    }
    return angles;
  }

  @Get()
  listAssets(@Query("seriesId") seriesId?: string) {
    const filterSeries = seriesId && isId(seriesId) ? seriesId : null;
    return { assets: this.assets.list(DEFAULT_WORKSPACE_ID, filterSeries) };
  }

  @Post()
  createAsset(
    @Body()
    body: {
      seriesId?: string | null;
      kind?: AssetKind;
      name?: string;
      description?: string;
      angles?: { label?: string; dataUrl?: string }[];
      voice?: unknown;
      sceneMeta?: unknown;
    },
  ) {
    if (!isAssetKind(body?.kind)) fail(400, "素材类型无效，可选 character、scene、prop、style");
    const name = asString(body?.name, 80).trim();
    if (!name) fail(400, "请填写素材名称");

    const id = crypto.randomUUID();
    const seriesIdRaw = asString(body?.seriesId, 80);
    const seriesId = isId(seriesIdRaw) ? seriesIdRaw : null;
    const angles = Array.isArray(body?.angles) ? this.saveAngles(id, "", body.angles) : [];

    const asset = this.assets.create({
      id,
      workspaceId: DEFAULT_WORKSPACE_ID,
      seriesId,
      kind: body.kind,
      name,
      description: asString(body?.description, 4000),
      angles,
      variants: [],
      voice: body.kind === "character" ? asVoiceProfile(body?.voice) : null,
      sceneMeta: body.kind === "scene" ? asSceneMeta(body?.sceneMeta) : null,
    });
    this.events.emit({ type: "assets.updated", workspaceId: asset.workspaceId, seriesId: asset.seriesId, at: Date.now() });
    return { asset };
  }

  @Post(":id/variants")
  addVariant(
    @Param("id") id: string,
    @Body() body: { name?: string; description?: string; angles?: { label?: string; dataUrl?: string }[] },
  ) {
    if (!isId(id)) fail(400, "素材编号格式无效");
    const existing = this.assets.get(id);
    if (!existing) fail(404, "素材不存在");
    const name = asString(body?.name, 60).trim();
    if (!name) fail(400, "请填写变体名称（如：雨夜战损、日常风衣）");

    const variantId = crypto.randomUUID();
    const angles = Array.isArray(body?.angles) ? this.saveAngles(id, `v-${variantId.slice(0, 8)}-`, body.angles) : [];
    const variant: AssetVariant = {
      id: variantId,
      name,
      description: asString(body?.description, 2000),
      angles,
    };
    const updated = this.assets.addVariant(id, variant);
    this.events.emit({
      type: "assets.updated",
      workspaceId: existing.workspaceId,
      seriesId: existing.seriesId,
      at: Date.now(),
    });
    return { asset: updated, variant };
  }

  @Put(":id")
  updateAsset(@Param("id") id: string, @Body() body: { name?: string; description?: string }) {
    if (!isId(id)) fail(400, "素材编号格式无效");
    const existing = this.assets.get(id);
    if (!existing) fail(404, "素材不存在");
    const nextName = typeof body?.name === "string" ? asString(body.name, 80).trim() : undefined;
    if (nextName !== undefined && !nextName) fail(400, "请填写素材名称");
    const nextDesc = typeof body?.description === "string" ? asString(body.description, 4000) : undefined;
    const updated = this.assets.update(id, {
      name: nextName,
      description: nextDesc,
    });
    if (!updated) fail(404, "素材不存在");
    this.events.emit({
      type: "assets.updated",
      workspaceId: updated.workspaceId,
      seriesId: updated.seriesId,
      at: Date.now(),
    });
    return { asset: updated };
  }

  @Delete(":id")
  deleteAsset(@Param("id") id: string) {
    if (!isId(id)) fail(400, "素材编号格式无效");
    const removed = this.assets.delete(id);
    if (!removed) fail(404, "素材不存在");
    for (const angle of removed.angles) {
      this.storage.remove(angle.path);
    }
    for (const variant of removed.variants) {
      for (const angle of variant.angles) {
        this.storage.remove(angle.path);
      }
    }
    this.events.emit({
      type: "assets.updated",
      workspaceId: removed.workspaceId,
      seriesId: removed.seriesId,
      at: Date.now(),
    });
    return { ok: true };
  }
}
