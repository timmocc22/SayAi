import { useState } from "react";
import { ChevronDown, ChevronUp, FolderOpen, Sparkles, X } from "lucide-react";
import { CAMERA_MOVES } from "@sayai/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useActiveShot } from "../../hooks";
import { useStudio } from "../../store";
import type { CameraAmplitude, CameraMove, CameraSpeed } from "../../types";
import { ClipLibraryModal } from "../ClipLibraryModal";
import { CostHintBar } from "../CostHintBar";
import { KeyframeField } from "../KeyframeField";
import "./index.less";

const AUTO_CAMERA_VALUE = "__auto__";
const DEFAULT_VARIANT_VALUE = "__default__";

const DELIVERY_OPTIONS = [
  { label: "480p 极速试拍 (省钱最快)", width: 854, height: 480, fps: 30 },
  { label: "480p 竖屏极速试拍 (省钱最快)", width: 480, height: 854, fps: 30 },
  { label: "720p 快捷试拍 (MiniMax 768P)", width: 1280, height: 720, fps: 30 },
  { label: "720p 竖屏快拍 (MiniMax 768P)", width: 720, height: 1280, fps: 30 },
  { label: "1080p 横屏精修 (MiniMax 2K)", width: 1920, height: 1080, fps: 30 },
  { label: "1080p 竖屏漫剧 (MiniMax 2K)", width: 1080, height: 1920, fps: 30 },
  { label: "1:1 方形 1080p", width: 1080, height: 1080, fps: 30 },
];

export function InspectorPanel() {
  const health = useStudio((s) => s.health);
  const { bundle, shot, shotIndex } = useActiveShot();
  const promptPresets = useStudio((s) => s.promptPresets);
  const cameraPresets = useStudio((s) => s.cameraPresets);
  const provider = useStudio((s) => s.provider);
  const model = useStudio((s) => s.model);
  const setProvider = useStudio((s) => s.setProvider);
  const setModel = useStudio((s) => s.setModel);
  const patchProject = useStudio((s) => s.patchProject);
  const patchShot = useStudio((s) => s.patchShot);
  const toggleShotAsset = useStudio((s) => s.toggleShotAsset);
  const setShotAssetVariant = useStudio((s) => s.setShotAssetVariant);
  const generate = useStudio((s) => s.generate);
  const renderStatic = useStudio((s) => s.renderStatic);
  const setSettingsOpen = useStudio((s) => s.setSettingsOpen);
  const notify = useStudio((s) => s.notify);

  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [clipLibOpen, setClipLibOpen] = useState(false);

  if (!bundle) return null;
  const providerView = health?.providers.find((p) => p.id === provider) ?? null;

  if (!shot) {
    return (
      <aside className="inspector-panel">
        <div className="inspector-empty">请在下方分镜板中选择一个分镜。</div>
      </aside>
    );
  }

  const camera = shot.camera;
  const boundAssets = bundle.assets.filter((a) => shot.assetIds.includes(a.id));
  const unboundAssets = bundle.assets.filter((a) => !shot.assetIds.includes(a.id));
  const deliveryKey = `${bundle.project.delivery.width}x${bundle.project.delivery.height}`;
  const moveLabel = CAMERA_MOVES.find((m) => m.id === camera?.move)?.label || "自动运镜";
  const shortSide = Math.min(bundle.project.delivery.width, bundle.project.delivery.height);
  const qualityTag = shortSide <= 540 ? "480p 极速" : shortSide <= 768 ? "快拍" : "高清";

  return (
    <aside className="inspector-panel">
      <div className="inspector-header">
        <input
          className="shot-title-input"
          aria-label="分镜标题"
          value={shot.title}
          onChange={(event) => patchShot(shot.id, { title: event.target.value })}
        />
        <span className="mono-tag">#{shotIndex + 1}</span>
      </div>

      <div className="inspector-scroll">
        <div className="stack-md">
          <KeyframeField shot={shot} />

          <div className="field-group">
            <div className="field-header">
              <Label className="text-xs text-muted-foreground">画面提示词</Label>
              {promptPresets.length > 0 ? (
                <Select
                  value=""
                  onValueChange={(presetId) => {
                    const preset = promptPresets.find((p) => p.id === presetId);
                    if (!preset) return;
                    const current = shot.prompt.trim();
                    const nextPrompt = current ? `${current}，${preset.content}` : preset.content;
                    patchShot(shot.id, { prompt: nextPrompt });
                    notify(`已插入提示词模板「${preset.name}」`);
                  }}
                >
                  <SelectTrigger
                    aria-label="插入提示词模板"
                    size="sm"
                    className="h-7 w-auto border-0 bg-transparent px-2 text-xs text-primary shadow-none hover:bg-accent/60"
                  >
                    <SelectValue placeholder="+ 插入模板" />
                  </SelectTrigger>
                  <SelectContent position="popper" align="end">
                    {promptPresets.map((preset) => (
                      <SelectItem key={preset.id} value={preset.id} className="text-xs">
                        {preset.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
            </div>
            <Textarea
              className="bg-background text-xs"
              rows={4}
              placeholder="描述本镜头的动作、表情、构图与光影变化"
              value={shot.prompt}
              onChange={(event) => patchShot(shot.id, { prompt: event.target.value })}
            />
          </div>

          <div className="field-group">
            <div className="field-header">
              <Label className="text-xs text-muted-foreground">关联角色与场景 ({boundAssets.length})</Label>
              {unboundAssets.length > 0 ? (
                <Select
                  value=""
                  onValueChange={(value) => {
                    if (value) toggleShotAsset(shot.id, value);
                  }}
                >
                  <SelectTrigger
                    aria-label="添加关联资产"
                    size="sm"
                    className="h-7 w-auto border-0 bg-transparent px-2 text-xs text-primary shadow-none hover:bg-accent/60"
                  >
                    <SelectValue placeholder="+ 绑定资产" />
                  </SelectTrigger>
                  <SelectContent position="popper" align="end">
                    {unboundAssets.map((a) => (
                      <SelectItem key={a.id} value={a.id} className="text-xs">
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
            </div>

            {boundAssets.length > 0 ? (
              <div className="stack-sm">
                {boundAssets.map((asset) => {
                  const ref = shot.assetRefs.find((r) => r.assetId === asset.id);
                  return (
                    <div key={asset.id} className="bound-asset-row">
                      <span className="bound-tag">
                        {asset.name}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          className="h-4 w-4 p-0"
                          title="取消绑定"
                          onClick={() => toggleShotAsset(shot.id, asset.id)}
                        >
                          <X />
                        </Button>
                      </span>
                      {asset.kind === "character" && asset.variants.length > 0 ? (
                        <Select
                          value={ref?.variantId || DEFAULT_VARIANT_VALUE}
                          onValueChange={(value) =>
                            setShotAssetVariant(shot.id, asset.id, value === DEFAULT_VARIANT_VALUE ? null : value)
                          }
                        >
                          <SelectTrigger size="sm" className="h-7 w-[124px] bg-background text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent position="popper" align="end">
                            <SelectItem value={DEFAULT_VARIANT_VALUE} className="text-xs">
                              默认形象
                            </SelectItem>
                            {asset.variants.map((v) => (
                              <SelectItem key={v.id} value={v.id} className="text-xs">
                                {v.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="muted-hint">未绑定资产（可在「剧本与资产」页统一管理）。</p>
            )}
          </div>

          <div className="mode-switch" role="tablist" aria-label="生成方式">
            <Button
              type="button"
              size="xs"
              variant={shot.motionMode === "video" ? "secondary" : "ghost"}
              onClick={() => patchShot(shot.id, { motionMode: "video" })}
            >
              AI 视频模型
            </Button>
            <Button
              type="button"
              size="xs"
              variant={shot.motionMode === "ken_burns" ? "secondary" : "ghost"}
              onClick={() => patchShot(shot.id, { motionMode: "ken_burns" })}
            >
              本地 2.5D 运镜
            </Button>
          </div>

          <div className="advanced-accordion">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="accordion-trigger"
              onClick={() => setAdvancedOpen((v) => !v)}
            >
              <span className="accordion-title">生成参数与运镜</span>
              <span className="accordion-summary">
                {shot.durationSec}s · {moveLabel} · {qualityTag}
                {advancedOpen ? <ChevronUp className="inline ml-1 size-3.5" /> : <ChevronDown className="inline ml-1 size-3.5" />}
              </span>
            </Button>

            {advancedOpen ? (
              <div className="accordion-body stack-sm">
                {cameraPresets.length > 0 ? (
                  <div className="field-group">
                    <Label className="text-xs text-muted-foreground">快捷套用运镜预设</Label>
                    <Select
                      value=""
                      onValueChange={(presetId) => {
                        const preset = cameraPresets.find((item) => item.id === presetId);
                        if (!preset) return;
                        const nextCamera = {
                          move: preset.move,
                          speed: preset.speed,
                          amplitude: preset.amplitude,
                        };
                        const suffix = preset.promptSuffix.trim();
                        const current = shot.prompt.trim();
                        if (suffix && !current.includes(suffix)) {
                          patchShot(shot.id, {
                            camera: nextCamera,
                            prompt: current ? `${current}，${suffix}` : suffix,
                          });
                        } else {
                          patchShot(shot.id, { camera: nextCamera });
                        }
                        notify(`已套用运镜预设「${preset.name}」`);
                      }}
                    >
                      <SelectTrigger size="sm" className="w-full min-w-0 bg-background text-xs">
                        <SelectValue placeholder="从运镜库选择预设一键套用" />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        {cameraPresets.map((preset) => (
                          <SelectItem key={preset.id} value={preset.id} className="text-xs">
                            {preset.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                <div className="two-col">
                  <div className="field-group min-w-0">
                    <Label className="text-xs text-muted-foreground">时长（秒）</Label>
                    <Input
                      type="number"
                      min={1}
                      max={60}
                      className="h-8 bg-background text-xs"
                      value={shot.durationSec}
                      onChange={(e) =>
                        patchShot(shot.id, { durationSec: Math.max(1, Math.min(60, Number(e.target.value) || 5)) })
                      }
                    />
                  </div>
                  <div className="field-group min-w-0">
                    <Label className="text-xs text-muted-foreground">运镜</Label>
                    <Select
                      value={camera?.move || AUTO_CAMERA_VALUE}
                      onValueChange={(value) => {
                        if (value === AUTO_CAMERA_VALUE) patchShot(shot.id, { camera: null });
                        else
                          patchShot(shot.id, {
                            camera: {
                              move: value as CameraMove,
                              speed: camera?.speed || "medium",
                              amplitude: camera?.amplitude || "medium",
                            },
                          });
                      }}
                    >
                      <SelectTrigger size="sm" className="w-full min-w-0 bg-background text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        <SelectItem value={AUTO_CAMERA_VALUE} className="text-xs">
                          自动
                        </SelectItem>
                        {CAMERA_MOVES.map((item) => (
                          <SelectItem key={item.id} value={item.id} className="text-xs">
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {camera ? (
                  <div className="two-col">
                    <Select
                      value={camera.speed}
                      onValueChange={(value) =>
                        patchShot(shot.id, { camera: { ...camera, speed: value as CameraSpeed } })
                      }
                    >
                      <SelectTrigger size="sm" className="w-full min-w-0 bg-background text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        <SelectItem value="slow" className="text-xs">
                          速度：缓慢
                        </SelectItem>
                        <SelectItem value="medium" className="text-xs">
                          速度：中速
                        </SelectItem>
                        <SelectItem value="fast" className="text-xs">
                          速度：较快
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <Select
                      value={camera.amplitude}
                      onValueChange={(value) =>
                        patchShot(shot.id, { camera: { ...camera, amplitude: value as CameraAmplitude } })
                      }
                    >
                      <SelectTrigger size="sm" className="w-full min-w-0 bg-background text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        <SelectItem value="small" className="text-xs">
                          幅度：小
                        </SelectItem>
                        <SelectItem value="medium" className="text-xs">
                          幅度：中
                        </SelectItem>
                        <SelectItem value="large" className="text-xs">
                          幅度：大
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                <div className="field-group">
                  <Label className="text-xs text-muted-foreground">画质与画幅规格</Label>
                  <Select
                    value={deliveryKey}
                    onValueChange={(value) => {
                      const preset = DELIVERY_OPTIONS.find((p) => `${p.width}x${p.height}` === value);
                      if (preset) patchProject({ delivery: { width: preset.width, height: preset.height, fps: preset.fps } });
                    }}
                  >
                    <SelectTrigger size="sm" className="w-full min-w-0 bg-background text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {DELIVERY_OPTIONS.map((p) => (
                        <SelectItem key={`${p.width}x${p.height}`} value={`${p.width}x${p.height}`} className="text-xs">
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {shot.motionMode === "video" ? (
                  <>
                    <div className="field-group">
                      <div className="field-header">
                        <Label className="text-xs text-muted-foreground">供应商与模型</Label>
                        <Button type="button" variant="link" size="xs" className="h-auto p-0" onClick={() => setSettingsOpen(true)}>
                          密钥设置
                        </Button>
                      </div>
                      <Select value={provider} onValueChange={setProvider}>
                        <SelectTrigger size="sm" className="w-full min-w-0 bg-background text-xs">
                          <SelectValue placeholder="选择供应商" />
                        </SelectTrigger>
                        <SelectContent position="popper">
                          {(health?.providers ?? []).map((item) => (
                            <SelectItem key={item.id} value={item.id} className="text-xs">
                              {item.label} {item.configured ? "✓" : "（未配置）"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {providerView ? (
                      <Select value={model} onValueChange={setModel}>
                        <SelectTrigger size="sm" className="w-full min-w-0 bg-background text-xs">
                          <SelectValue placeholder="选择模型" />
                        </SelectTrigger>
                        <SelectContent position="popper">
                          {providerView.capabilities.models.map((m) => (
                            <SelectItem key={m.id} value={m.id} className="text-xs">
                              {m.label} ({m.durationRange[0]}–{m.durationRange[1]}s)
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : null}
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="inspector-footer">
        <div className="footer-btn-stack">
          <CostHintBar shot={shot} />

          {shot.motionMode === "ken_burns" ? (
            <Button
              type="button"
              variant="default"
              className="full-width"
              disabled={!shot.keyframePath}
              onClick={() => void renderStatic(shot.id)}
            >
              <Sparkles />
              {shot.keyframePath ? "渲染 2.5D 运镜成片" : "请先上传或 AI 生成首帧"}
            </Button>
          ) : (
            <>
              <Button type="button" variant="default" className="full-width" onClick={() => void generate(shot.id, "generate")}>
                <Sparkles />
                生成当前分镜
              </Button>
              <div className="two-col">
                {shotIndex > 0 ? (
                  <Button type="button" variant="outline" size="xs" onClick={() => void generate(shot.id, "continue")}>
                    尾帧续作
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => patchShot(shot.id, { motionMode: "ken_burns" })}
                  >
                    切 2.5D 省费
                  </Button>
                )}
                <Button type="button" variant="outline" size="xs" onClick={() => setClipLibOpen(true)}>
                  <FolderOpen />
                  片段库 ({bundle.clips?.length ?? 0})
                </Button>
              </div>
            </>
          )}
        </div>
      </div>

      <ClipLibraryModal open={clipLibOpen} shotId={shot.id} onClose={() => setClipLibOpen(false)} />
    </aside>
  );
}
