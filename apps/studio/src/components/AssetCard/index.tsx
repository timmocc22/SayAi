import { useRef, useState } from "react";
import { XIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
      notify(`已生成「${asset.name}」参考图`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "生成失败", "error");
    } finally {
      setGenImgBusy(false);
    }
  }

  return (
    <div className={bound ? "asset-card bound" : "asset-card"}>
      <div className="asset-card-head">
        <div className="flex min-w-0 items-center gap-2">
          <Badge variant="secondary" className="rounded-md bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-medium text-[#e4e4e7]">
            {KIND_LABELS[asset.kind]}
          </Badge>
          <strong className="asset-title truncate">{asset.name}</strong>
        </div>
        <div className="asset-actions">
          {canBind ? (
            <Button type="button" size="xs" variant={bound ? "default" : "outline"} onClick={onToggleBind}>
              {bound ? "已绑" : "绑定"}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="asset-remove-btn text-muted-foreground hover:text-destructive"
            title="删除"
            onClick={() => void onRemove()}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      {asset.description ? <p className="asset-desc">{asset.description}</p> : null}
      {asset.voice ? <p className="muted-hint">音色 · {asset.voice.label}</p> : null}
      {asset.sceneMeta ? (
        <p className="muted-hint">
          {[asset.sceneMeta.timeOfDay, asset.sceneMeta.lighting, asset.sceneMeta.ambience].filter(Boolean).join(" · ")}
        </p>
      ) : null}

      {asset.angles.length > 0 ? (
        <div className="angle-strip">
          {asset.angles.map((angle, i) => (
            <img
              key={i}
              className="angle-mini"
              src={fileUrl(angle.path)}
              alt={angle.label}
              title={angle.label}
              onClick={() => setPreviewIndex(i)}
            />
          ))}
        </div>
      ) : null}

      <div className="asset-card-foot">
        <span className="muted-hint">{asset.angles.length > 0 ? `${asset.angles.length} 张参考图` : ""}</span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="h-7 px-2 text-[11px] text-muted-foreground hover:text-foreground"
          disabled={genImgBusy}
          onClick={() => void handleAiDraw()}
        >
          {genImgBusy ? "绘图中..." : "+ AI 绘图"}
        </Button>
      </div>

      {asset.kind === "character" ? (
        <div className="variant-block">
          <div className="field-header">
            <span className="muted-hint">变体 ({asset.variants.length})</span>
            <Button
              type="button"
              variant="link"
              size="xs"
              className="h-auto p-0 text-xs"
              onClick={() => setAddingVar((v) => !v)}
            >
              {addingVar ? "取消" : "+ 变体"}
            </Button>
          </div>
          {asset.variants.length > 0 ? (
            <div className="tag-list mt-xs">
              {asset.variants.map((v) => (
                <Badge
                  key={v.id}
                  variant="secondary"
                  className="rounded-md bg-white/[0.08] px-2 py-0.5 text-[11px] font-normal text-[#cbd5e1]"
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
                placeholder="变体名"
                value={varName}
                onChange={(e) => setVarName(e.target.value)}
              />
              <Input
                className="h-7 bg-background text-xs"
                placeholder="变化说明（选填）"
                value={varDesc}
                onChange={(e) => setVarDesc(e.target.value)}
              />
              <div className="btn-row">
                <Button type="button" variant="outline" size="xs" onClick={() => varFileRef.current?.click()}>
                  + 参考图 ({varAngles.length})
                </Button>
                <Button type="button" size="xs" onClick={() => void submitVariant()}>
                  保存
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
    </div>
  );
}
