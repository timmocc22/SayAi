import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStudio } from "../../store";
import type { AssetKind } from "../../types";
import { AssetCard } from "../AssetCard";
import { AssetCreateModal } from "../AssetCreateModal";
import "./index.less";

const KIND_LABELS: Record<AssetKind, string> = {
  character: "角色",
  scene: "场景",
  prop: "道具",
  style: "风格",
};

export function AssetsPanel() {
  const bundle = useStudio((s) => s.bundle);
  const addAssetVariant = useStudio((s) => s.addAssetVariant);
  const removeAsset = useStudio((s) => s.removeAsset);

  const [filter, setFilter] = useState<AssetKind | "all">("all");
  const [createOpen, setCreateOpen] = useState(false);

  const assets = (bundle?.assets ?? []).filter((a) => filter === "all" || a.kind === filter);

  return (
    <div className="assets-gallery">
      <div className="gallery-header">
        <div>
          <h2 className="section-title">剧目共享资产圣经</h2>
          <p className="muted-hint">角色、场景、道具与画风将在本剧所有分集中一致复用。</p>
        </div>
        <Button type="button" variant="default" size="sm" onClick={() => setCreateOpen(true)}>
          <Plus />
          新建资产
        </Button>
      </div>

      <div className="filter-pills">
        <Button
          type="button"
          size="xs"
          variant={filter === "all" ? "secondary" : "outline"}
          onClick={() => setFilter("all")}
        >
          全部 ({bundle?.assets.length ?? 0})
        </Button>
        {(Object.keys(KIND_LABELS) as AssetKind[]).map((k) => (
          <Button
            key={k}
            type="button"
            size="xs"
            variant={filter === k ? "secondary" : "outline"}
            onClick={() => setFilter(k)}
          >
            {KIND_LABELS[k]}
          </Button>
        ))}
      </div>

      {assets.length === 0 ? (
        <div className="gallery-empty">
          <p>当前还没有剧目资产</p>
          <span className="muted-hint">可在左侧执行「AI 智能拆镜」自动提取角色和场景，或点击右上角手动新建。</span>
        </div>
      ) : (
        <div className="assets-grid">
          {assets.map((asset) => (
            <AssetCard
              key={asset.id}
              asset={asset}
              bound={false}
              canBind={false}
              onToggleBind={() => {}}
              onAddVariant={(body) => addAssetVariant(asset.id, body)}
              onRemove={() => removeAsset(asset.id)}
            />
          ))}
        </div>
      )}

      <AssetCreateModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
