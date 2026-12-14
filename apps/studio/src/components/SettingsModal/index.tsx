import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useStudio } from "../../store";
import type { ProviderStatusView } from "../../types";
import "./index.less";

export function SettingsModal() {
  const open = useStudio((s) => s.settingsOpen);
  const health = useStudio((s) => s.health);
  const setSettingsOpen = useStudio((s) => s.setSettingsOpen);
  const saveProviderSettings = useStudio((s) => s.saveProviderSettings);

  if (!health) return null;

  return (
    <Dialog open={open} onOpenChange={setSettingsOpen}>
      <DialogContent className="flex max-h-[86vh] max-w-[92vw] flex-col gap-0 overflow-hidden bg-card p-0 sm:max-w-[780px]">
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <DialogTitle className="text-[15px]">模型供应商与运行环境设置</DialogTitle>
          <DialogDescription className="text-xs">
            密钥仅保存在本机 SQLite 数据库中，优先级高于 .env 环境变量。
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="env-summary">
            <Card className="gap-1.5 border-border bg-secondary py-2.5 shadow-none">
              <CardContent className="flex flex-col gap-1 px-3">
                <span className="env-title">FFmpeg 媒体引擎</span>
                <span className={health.ffmpeg.available ? "text-ok" : "text-warn"}>
                  {health.ffmpeg.available ? "已就绪" : "未找到"}
                </span>
                <p className="muted-hint">{health.ffmpeg.detail}</p>
              </CardContent>
            </Card>
            <Card className="gap-1.5 border-border bg-secondary py-2.5 shadow-none">
              <CardContent className="flex flex-col gap-1 px-3">
                <span className="env-title">Real-ESRGAN 超分引擎</span>
                <span className={health.realesrgan.available ? "text-ok" : "muted-hint"}>
                  {health.realesrgan.available ? "已检测到" : "可选（未安装）"}
                </span>
                <p className="muted-hint">{health.realesrgan.detail}</p>
              </CardContent>
            </Card>
            <Card className="gap-1.5 border-border bg-secondary py-2.5 shadow-none">
              <CardContent className="flex flex-col gap-1 px-3">
                <span className="env-title">数据存储目录</span>
                <Badge variant="secondary" className="w-fit font-mono text-[11px]">
                  {health.workspace.slug}
                </Badge>
                <p className="muted-hint break-all">{health.dataDir}</p>
              </CardContent>
            </Card>
          </div>

          <div className="stack-sm">
            {health.providers.map((provider) => (
              <ProviderSettingCard
                key={provider.id}
                provider={provider}
                onSave={(input) => saveProviderSettings(provider.id, input)}
              />
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ProviderSettingCard({
  provider,
  onSave,
}: {
  provider: ProviderStatusView;
  onSave: (input: {
    apiKey?: string;
    clearApiKey?: boolean;
    baseUrl?: string;
    model?: string;
    workspaceId?: string;
    region?: string;
    enabled?: boolean;
  }) => Promise<void>;
}) {
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl);
  const [model, setModel] = useState(provider.model);
  const [workspaceId, setWorkspaceId] = useState(provider.workspaceId);
  const [region, setRegion] = useState(provider.region);
  const [enabled, setEnabled] = useState(provider.enabled);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      await onSave({
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        baseUrl,
        model,
        workspaceId,
        region,
        enabled,
      });
      setApiKey("");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="gap-2.5 border-border bg-secondary py-3 shadow-none">
      <CardContent className="flex flex-col gap-2.5 px-3.5">
        <div className="provider-card-head">
          <div className="flex flex-wrap items-center gap-2">
            <strong>{provider.label}</strong>
            <Badge
              variant="secondary"
              className={
                provider.configured
                  ? "bg-muted text-[11px] text-[#22c55e]"
                  : "bg-muted text-[11px] text-[#ef4444]"
              }
            >
              {provider.configured
                ? `已就绪 (${provider.source === "ui" ? "界面配置" : "环境变量"})`
                : provider.detail}
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            <Switch id={`provider-enabled-${provider.id}`} checked={enabled} onCheckedChange={setEnabled} />
            <Label htmlFor={`provider-enabled-${provider.id}`} className="cursor-pointer text-xs text-muted-foreground">
              启用
            </Label>
          </div>
        </div>

        <p className="muted-hint">{provider.description}</p>

        <div className="provider-form-grid">
          <div className="field-group">
            <Label className="text-xs text-muted-foreground">
              API 密钥 {provider.hasApiKey ? `（当前：${provider.maskedKey}）` : ""}
            </Label>
            <Input
              type="password"
              className="h-8 bg-background text-xs"
              placeholder={provider.hasApiKey ? "留空则保持当前密钥不变" : "输入 API Key"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
          </div>

          <div className="field-group">
            <Label className="text-xs text-muted-foreground">默认模型</Label>
            <Input
              className="h-8 bg-background text-xs"
              value={model}
              onChange={(e) => setModel(e.target.value)}
            />
            {provider.capabilities.models.length > 0 ? (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {provider.capabilities.models.map((m) => (
                  <Button
                    key={m.id}
                    type="button"
                    size="xs"
                    variant={model === m.id ? "default" : "outline"}
                    className="h-5 px-1.5 text-[11px]"
                    onClick={() => setModel(m.id)}
                  >
                    {m.id}
                  </Button>
                ))}
              </div>
            ) : null}
          </div>

          <div className="field-group">
            <Label className="text-xs text-muted-foreground">接口根地址（Base URL）</Label>
            <Input
              className="h-8 bg-background text-xs"
              placeholder="留空使用默认地址"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </div>

          {provider.capabilities.requiresWorkspaceOrigin ? (
            <>
              <div className="field-group">
                <Label className="text-xs text-muted-foreground">Workspace ID</Label>
                <Input
                  className="h-8 bg-background text-xs"
                  placeholder="阿里云百炼工作空间编号"
                  value={workspaceId}
                  onChange={(e) => setWorkspaceId(e.target.value)}
                />
              </div>
              <div className="field-group">
                <Label className="text-xs text-muted-foreground">地域（Region）</Label>
                <Input
                  className="h-8 bg-background text-xs"
                  placeholder="ap-southeast-1"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                />
              </div>
            </>
          ) : null}
        </div>

        <div className="provider-card-footer">
          <span className="muted-hint">
            分辨率：{provider.capabilities.resolutions.join(" / ")} · 参考图上限：{provider.capabilities.maxReferenceImages} 张
          </span>
          <div className="btn-row">
            {provider.source === "ui" ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={saving}
                onClick={() => void onSave({ clearApiKey: true })}
              >
                清除界面密钥
              </Button>
            ) : null}
            <Button type="button" size="xs" disabled={saving} onClick={() => void handleSave()}>
              {saving ? "保存中..." : "保存配置"}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
