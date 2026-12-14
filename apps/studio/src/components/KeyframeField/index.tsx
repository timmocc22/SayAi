import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { aiApi } from "../../helper";
import { useStudio } from "../../store";
import type { Shot } from "../../types";
import { fileUrl, readFileAsDataUrl } from "../../utils";
import { ImagePreviewModal } from "../ImagePreviewModal";
import "./index.less";

export function KeyframeField({ shot }: { shot: Shot }) {
  const uploadShotKeyframe = useStudio((s) => s.uploadShotKeyframe);
  const clearShotKeyframe = useStudio((s) => s.clearShotKeyframe);
  const refresh = useStudio((s) => s.refresh);
  const notify = useStudio((s) => s.notify);
  const flush = useStudio((s) => s.flush);

  const [generating, setGenerating] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function onFilePicked(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    const dataUrl = await readFileAsDataUrl(file);
    await uploadShotKeyframe(shot.id, dataUrl);
  }

  async function handleAiGenerate() {
    setGenerating(true);
    try {
      await flush();
      await aiApi.generateShotKeyframe(shot.id, shot.prompt);
      await refresh();
      notify("已通过 MiniMax 生成分镜首帧定妆图");
    } catch (error) {
      notify(error instanceof Error ? error.message : "AI 生成首帧失败", "error");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="field-group keyframe-field">
      <div className="field-header">
        <Label className="text-xs text-muted-foreground">首帧定妆图</Label>
        <div className="btn-row">
          <Button
            type="button"
            variant="link"
            size="xs"
            className="h-auto p-0 text-xs"
            disabled={generating}
            onClick={() => void handleAiGenerate()}
          >
            {generating ? "绘图中..." : "AI 生成首帧"}
          </Button>
          {shot.keyframePath ? (
            <>
              <Button
                type="button"
                variant="link"
                size="xs"
                className="h-auto p-0 text-xs"
                onClick={() => inputRef.current?.click()}
              >
                替换
              </Button>
              <Button
                type="button"
                variant="link"
                size="xs"
                className="h-auto p-0 text-xs"
                onClick={() => void clearShotKeyframe(shot.id)}
              >
                清除
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {shot.keyframePath ? (
        <div className="keyframe-preview" onClick={() => setPreviewOpen(true)} title="点击预览首帧定妆图">
          <img src={fileUrl(shot.keyframePath)} alt="分镜首帧定妆图" />
        </div>
      ) : (
        <div className="keyframe-actions">
          <Button type="button" variant="outline" size="xs" onClick={() => inputRef.current?.click()}>
            本地上传
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            className="border border-input"
            disabled={generating}
            onClick={() => void handleAiGenerate()}
          >
            {generating ? "生成中..." : "AI 一键定妆"}
          </Button>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          void onFilePicked(event.target.files);
          event.target.value = "";
        }}
      />
      {shot.keyframePath ? (
        <ImagePreviewModal
          open={previewOpen}
          images={[{ src: fileUrl(shot.keyframePath), alt: "分镜首帧定妆图", label: shot.title }]}
          index={0}
          title="首帧定妆图"
          onClose={() => setPreviewOpen(false)}
        />
      ) : null}
    </div>
  );
}
