import { useRef, useState } from "react";
import { XIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { aiApi } from "../../helper";
import { useStudio } from "../../store";
import type { Asset, AssetKind } from "../../types";
import { fileUrl, readFileAsDataUrl } from "../../utils";
import { ImagePreviewModal } from "../ImagePreviewModal";
import "./index.less";

const KIND_LABELS: Record<AssetKind, string> = {
  character: "角色",
  scene: "场景",
  prop: "道具",
  style: "风格",
};

export function AssetCard({
  asset,
  bound,
  canBind,
  onToggleBind,
  onAddVariant,
  onRemove,
}: {
  asset: Asset;
  bound: boolean;
  canBind: boolean;
  onToggleBind: () => void;
  onAddVariant: (body: { name: string; description: string; angles: { label: string; dataUrl: string }[] }) => Promise<void>;
  onRemove: () => Promise<void>;
}) {
  const refresh = useStudio((s) => s.refresh);
  const notify = useStudio((s) => s.notify);

  const [addingVar, setAddingVar] = useState(false);
  const [varName, setVarName] = useState("");
  const [varDesc, setVarDesc] = useState("");
  const [varAngles, setVarAngles] = useState<{ label: string; dataUrl: string }[]>([]);
  const [genImgBusy, setGenImgBusy] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const varFileRef = useRef<HTMLInputElement>(null);

  async function onVarFiles(list: FileList | null) {
    const files = [...(list ?? [])].filter((f) => f.type.startsWith("image/")).slice(0, 4);
    for (const file of files) {
      const dataUrl = await readFileAsDataUrl(file);
      setVarAngles((prev) => [...prev, { label: file.name.replace(/\.[^.]+$/, "").slice(0, 20), dataUrl }]);
    }
  }

  async function submitVariant() {
    if (!varName.trim()) return;
    await onAddVariant({ name: varName.trim(), description: varDesc.trim(), angles: varAngles });
    setVarName("");
    setVarDesc("");
    setVarAngles([]);
    setAddingVar(false);
  }

  async function handleAiDraw() {
    setGenImgBusy(true);
    try {
      await aiApi.generateAssetAngle(asset.id, "AI 定妆图");
      await refresh();
      notify(`已为「${asset.name}」生成 AI 定妆参考图`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "AI 生成参考图失败", "error");
    } finally {
      setGenImgBusy(false);
    }
  }

  return (
    <Card className={bound ? "asset-card bound gap-2 py-2.5 shadow-none" : "asset-card gap-2 py-2.5 shadow-none"}>
      <CardContent className="flex flex-col gap-2 px-2.5">
        <div className="asset-card-head">
          <div className="flex items-center gap-1.5">
            <Badge variant="secondary" className="px-1.5 py-0 text-[11px] font-normal text-muted-foreground">
              {KIND_LABELS[asset.kind]}
            </Badge>
            <strong className="asset-title">{asset.name}</strong>
          </div>
          <div className="asset-actions">
            {canBind ? (
              <Button type="button" size="xs" variant={bound ? "default" : "outline"} onClick={onToggleBind}>
                {bound ? "已绑定" : "绑定"}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground hover:text-destructive"
              title="删除资产"
              onClick={() => void onRemove()}
            >
              <XIcon className="size-3.5" />
            </Button>
          </div>
        </div>

        {asset.description ? <p className="asset-desc">{asset.description}</p> : null}
        {asset.voice ? <p className="muted-hint">专属音色：{asset.voice.label}</p> : null}
        {asset.sceneMeta ? (
          <p className="muted-hint">
            {[asset.sceneMeta.timeOfDay, asset.sceneMeta.lighting, asset.sceneMeta.ambience].filter(Boolean).join(" · ")}
          </p>
        ) : null}

        <div className="angle-strip">
          {asset.angles.map((angle, i) => (
            <img
              key={i}
              className="angle-mini"
              src={fileUrl(angle.path)}
              alt={angle.label}
              title={`${angle.label}（点击预览）`}
              onClick={() => setPreviewIndex(i)}
            />
          ))}
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-9 border-dashed text-[11px]"
            disabled={genImgBusy}
            onClick={() => void handleAiDraw()}
          >
            {genImgBusy ? "绘图中..." : "+ AI 定妆图"}
          </Button>
        </div>

        {asset.kind === "character" ? (
          <div className="variant-block">
            <div className="field-header">
              <span className="muted-hint">装束/状态变体 ({asset.variants.length})</span>
              <Button
                type="button"
                variant="link"
                size="xs"
                className="h-auto p-0 text-xs"
                onClick={() => setAddingVar((v) => !v)}
              >
                {addingVar ? "取消" : "+ 换装变体"}
              </Button>
            </div>
            {asset.variants.length > 0 ? (
              <div className="tag-list">
                {asset.variants.map((v) => (
                  <Badge
                    key={v.id}
                    variant="secondary"
                    className="px-1.5 py-0 text-[11px] font-normal text-muted-foreground"
                    title={v.description}
                  >
                    {v.name}
                  </Badge>
                ))}
              </div>
            ) : null}
            {addingVar ? (
              <div className="stack-sm mt-xs">
                <Input
                  className="h-7 bg-background text-xs"
                  placeholder="变体名（如：雨夜战损）"
                  value={varName}
                  onChange={(e) => setVarName(e.target.value)}
                />
                <Input
                  className="h-7 bg-background text-xs"
                  placeholder="穿搭或状态变化说明"
                  value={varDesc}
                  onChange={(e) => setVarDesc(e.target.value)}
                />
                <div className="btn-row">
                  <Button type="button" variant="outline" size="xs" onClick={() => varFileRef.current?.click()}>
                    + 参考图 ({varAngles.length})
                  </Button>
                  <Button type="button" size="xs" onClick={() => void submitVariant()}>
                    保存变体
                  </Button>
                </div>
                <input
                  ref={varFileRef}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(e) => {
                    void onVarFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </CardContent>
      <ImagePreviewModal
        open={previewIndex !== null}
        images={asset.angles.map((angle) => ({
          src: fileUrl(angle.path),
          alt: angle.label,
          label: angle.label,
        }))}
        index={previewIndex ?? 0}
        title={asset.name}
        onIndexChange={setPreviewIndex}
        onClose={() => setPreviewIndex(null)}
      />
    </Card>
  );
}
