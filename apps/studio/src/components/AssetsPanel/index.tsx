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
        <div className="gallery-header-left">
          <h2 className="section-title">共享资产</h2>
          <div className="filter-pills">
            <Button
              type="button"
              size="xs"
              variant={filter === "all" ? "default" : "outline"}
              onClick={() => setFilter("all")}
            >
              全部 ({bundle?.assets.length ?? 0})
            </Button>
            {(Object.keys(KIND_LABELS) as AssetKind[]).map((k) => (
              <Button
                key={k}
                type="button"
                size="xs"
                variant={filter === k ? "default" : "outline"}
                onClick={() => setFilter(k)}
              >
                {KIND_LABELS[k]}
              </Button>
            ))}
          </div>
        </div>
        <Button type="button" variant="default" size="sm" onClick={() => setCreateOpen(true)}>
          <Plus />
          新建资产
        </Button>
      </div>

      {assets.length === 0 ? (
        <div className="gallery-empty">
          <p>暂无资产</p>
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
