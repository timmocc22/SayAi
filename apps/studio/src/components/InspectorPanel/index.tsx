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
  { label: "480p 横屏", width: 854, height: 480, fps: 30 },
  { label: "480p 竖屏", width: 480, height: 854, fps: 30 },
  { label: "720p 横屏", width: 1280, height: 720, fps: 30 },
  { label: "720p 竖屏", width: 720, height: 1280, fps: 30 },
  { label: "1080p 横屏", width: 1920, height: 1080, fps: 30 },
  { label: "1080p 竖屏", width: 1080, height: 1920, fps: 30 },
  { label: "1:1 方形", width: 1080, height: 1080, fps: 30 },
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
        <div className="inspector-empty">选择分镜</div>
      </aside>
    );
  }

  const camera = shot.camera;
  const boundAssets = bundle.assets.filter((a) => shot.assetIds.includes(a.id));
  const unboundAssets = bundle.assets.filter((a) => !shot.assetIds.includes(a.id));
  const deliveryKey = `${bundle.project.delivery.width}x${bundle.project.delivery.height}`;
  const moveLabel = CAMERA_MOVES.find((m) => m.id === camera?.move)?.label || "自动";
  const shortSide = Math.min(bundle.project.delivery.width, bundle.project.delivery.height);
  const qualityTag = shortSide <= 540 ? "480p" : shortSide <= 768 ? "720p" : "1080p";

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
              <Label className="text-xs text-muted-foreground">提示词</Label>
              {promptPresets.length > 0 ? (
                <Select
                  value=""
                  onValueChange={(presetId) => {
                    const preset = promptPresets.find((p) => p.id === presetId);
                    if (!preset) return;
                    const current = shot.prompt.trim();
                    const nextPrompt = current ? `${current}，${preset.content}` : preset.content;
                    patchShot(shot.id, { prompt: nextPrompt });
                    notify(`已插入「${preset.name}」`);
                  }}
                >
                  <SelectTrigger
                    aria-label="插入提示词"
                    size="sm"
                    className="h-6 w-auto border-0 bg-transparent px-1.5 text-xs text-[#e4e4e7] shadow-none hover:bg-white/[0.07]"
                  >
                    <SelectValue placeholder="+ 模板" />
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
              className="min-h-[112px] bg-background text-xs leading-relaxed"
              rows={4}
              placeholder="画面提示词"
              value={shot.prompt}
              onChange={(event) => patchShot(shot.id, { prompt: event.target.value })}
            />
          </div>

          <div className="field-group">
            <div className="field-header">
              <Label className="text-xs text-muted-foreground">关联资产 ({boundAssets.length})</Label>
              {unboundAssets.length > 0 ? (
                <Select
                  value=""
                  onValueChange={(value) => {
                    if (value) toggleShotAsset(shot.id, value);
                  }}
                >
                  <SelectTrigger
                    aria-label="绑定资产"
                    size="sm"
                    className="h-6 w-auto border-0 bg-transparent px-1.5 text-xs text-[#e4e4e7] shadow-none hover:bg-white/[0.07]"
                  >
                    <SelectValue placeholder="+ 绑定" />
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
                          title="移除"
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
                          <SelectTrigger size="sm" className="h-7 w-[116px] bg-background text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent position="popper" align="end">
                            <SelectItem value={DEFAULT_VARIANT_VALUE} className="text-xs">
                              默认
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
            ) : null}
          </div>

          <div className="mode-switch" role="tablist" aria-label="模式">
            <button
              type="button"
              className={shot.motionMode === "video" ? "mode-btn active" : "mode-btn"}
              onClick={() => patchShot(shot.id, { motionMode: "video" })}
            >
              AI 视频
            </button>
            <button
              type="button"
              className={shot.motionMode === "ken_burns" ? "mode-btn active" : "mode-btn"}
              onClick={() => patchShot(shot.id, { motionMode: "ken_burns" })}
            >
              2.5D 运镜
            </button>
          </div>

          <div className="advanced-accordion">
            <button
              type="button"
              className="accordion-trigger"
              onClick={() => setAdvancedOpen((v) => !v)}
            >
              <span className="accordion-title">参数与运镜</span>
              <span className="accordion-summary">
                {shot.durationSec}s · {moveLabel} · {qualityTag}
                {advancedOpen ? (
                  <ChevronUp className="ml-1 inline size-3.5" />
                ) : (
                  <ChevronDown className="ml-1 inline size-3.5" />
                )}
              </span>
            </button>

            {advancedOpen ? (
              <div className="accordion-body stack-sm">
                {cameraPresets.length > 0 ? (
                  <div className="field-group">
                    <Label className="text-xs text-muted-foreground">运镜预设</Label>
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
                        notify(`已套用「${preset.name}」`);
                      }}
                    >
                      <SelectTrigger size="sm" className="w-full min-w-0 bg-background text-xs">
                        <SelectValue placeholder="选择预设" />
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
                    <Label className="text-xs text-muted-foreground">时长 (s)</Label>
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
                        <SelectItem value="slow" className="text-xs">缓慢</SelectItem>
                        <SelectItem value="medium" className="text-xs">中速</SelectItem>
                        <SelectItem value="fast" className="text-xs">较快</SelectItem>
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
                        <SelectItem value="small" className="text-xs">小幅</SelectItem>
                        <SelectItem value="medium" className="text-xs">中幅</SelectItem>
                        <SelectItem value="large" className="text-xs">大幅</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                <div className="field-group">
                  <Label className="text-xs text-muted-foreground">画幅</Label>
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
                        <Label className="text-xs text-muted-foreground">模型</Label>
                        <Button type="button" variant="link" size="xs" className="h-auto p-0" onClick={() => setSettingsOpen(true)}>
                          密钥
                        </Button>
                      </div>
                      <Select value={provider} onValueChange={setProvider}>
                        <SelectTrigger size="sm" className="w-full min-w-0 bg-background text-xs">
                          <SelectValue placeholder="供应商" />
                        </SelectTrigger>
                        <SelectContent position="popper">
                          {(health?.providers ?? []).map((item) => (
                            <SelectItem key={item.id} value={item.id} className="text-xs">
                              {item.label} {item.configured ? "✓" : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {providerView ? (
                      <Select value={model} onValueChange={setModel}>
                        <SelectTrigger size="sm" className="w-full min-w-0 bg-background text-xs">
                          <SelectValue placeholder="模型" />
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
              {shot.keyframePath ? "渲染 2.5D" : "请先添加首帧"}
            </Button>
          ) : (
            <>
              <Button type="button" variant="default" className="full-width" onClick={() => void generate(shot.id, "generate")}>
                <Sparkles />
                生成分镜
              </Button>
              <div className="two-col">
                {shotIndex > 0 ? (
                  <Button type="button" variant="outline" size="xs" className="rounded-lg" onClick={() => void generate(shot.id, "continue")}>
                    尾帧续作
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    className="rounded-lg"
                    onClick={() => patchShot(shot.id, { motionMode: "ken_burns" })}
                  >
                    切换 2.5D
                  </Button>
                )}
                <Button type="button" variant="outline" size="xs" className="rounded-lg" onClick={() => setClipLibOpen(true)}>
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
