import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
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
      <DialogContent className="flex max-h-[86vh] max-w-[92vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[740px]">
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <DialogTitle className="text-[15px]">设置</DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="env-summary">
            <div className="env-card">
              <span className="env-title">FFmpeg</span>
              <span className={health.ffmpeg.available ? "text-ok" : "text-warn"}>
                {health.ffmpeg.available ? "就绪" : "未找到"}
              </span>
            </div>
            <div className="env-card">
              <span className="env-title">Real-ESRGAN</span>
              <span className={health.realesrgan.available ? "text-ok" : "muted-hint"}>
                {health.realesrgan.available ? "就绪" : "未安装"}
              </span>
            </div>
            <div className="env-card">
              <span className="env-title">数据目录</span>
              <span className="muted-hint truncate" title={health.dataDir}>
                {health.workspace.slug}
              </span>
            </div>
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
    <div className="provider-card">
      <div className="provider-card-head">
        <div className="flex flex-wrap items-center gap-2">
          <strong>{provider.label}</strong>
          <Badge
            variant="secondary"
            className={
              provider.configured
                ? "rounded-md bg-emerald-500/15 text-[11px] text-emerald-400"
                : "rounded-md bg-red-500/15 text-[11px] text-red-400"
            }
          >
            {provider.configured ? "就绪" : "未配置"}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Switch id={`provider-enabled-${provider.id}`} checked={enabled} onCheckedChange={setEnabled} />
          <Label htmlFor={`provider-enabled-${provider.id}`} className="cursor-pointer text-xs text-muted-foreground">
            启用
          </Label>
        </div>
      </div>

      <div className="provider-form-grid">
        <div className="field-group">
          <Label className="text-xs text-muted-foreground">
            API Key {provider.hasApiKey ? `(${provider.maskedKey})` : ""}
          </Label>
          <Input
            type="password"
            className="h-8 bg-background text-xs"
            placeholder={provider.hasApiKey ? "留空不变" : "API Key"}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
          />
        </div>

        <div className="field-group">
          <Label className="text-xs text-muted-foreground">模型</Label>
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
                  className="h-5 px-2 text-[10px]"
                  onClick={() => setModel(m.id)}
                >
                  {m.id}
                </Button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="field-group">
          <Label className="text-xs text-muted-foreground">Base URL</Label>
          <Input
            className="h-8 bg-background text-xs"
            placeholder="默认"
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
                value={workspaceId}
                onChange={(e) => setWorkspaceId(e.target.value)}
              />
            </div>
            <div className="field-group">
              <Label className="text-xs text-muted-foreground">Region</Label>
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
          {provider.capabilities.resolutions.join(" / ")} · 参考图 ≤{provider.capabilities.maxReferenceImages}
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
              清除密钥
            </Button>
          ) : null}
          <Button type="button" size="xs" disabled={saving} onClick={() => void handleSave()}>
            {saving ? "保存中..." : "保存"}
          </Button>
        </div>
      </div>
    </div>
  );
}
