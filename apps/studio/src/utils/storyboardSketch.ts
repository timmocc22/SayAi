import { CAMERA_MOVES, type CameraMove } from "@sayai/contracts";
import type { DirectorPlan, DirectorPlanShot } from "../types";

const CAMERA_LABEL_MAP = new Map(CAMERA_MOVES.map((m) => [m.id, m.label]));

const ALLOWED_SVG_TAGS = new Set([
  "svg",
  "g",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "defs",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
  "pattern",
  "text",
  "tspan",
]);

const GEOMETRY_TAGS = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);

const ALLOWED_ATTRS = new Set([
  "viewbox",
  "d",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "width",
  "height",
  "points",
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-dasharray",
  "stroke-opacity",
  "opacity",
  "transform",
  "offset",
  "stop-color",
  "stop-opacity",
  "id",
  "gradientunits",
  "gradienttransform",
  "clip-path",
  "font-size",
  "font-weight",
  "text-anchor",
  "font-family",
]);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeAttrValue(name: string, value: string): boolean {
  const lower = value.trim().toLowerCase();
  if (!lower) return true;
  if (lower.includes("javascript:") || lower.includes("data:") || lower.includes("expression(")) return false;
  if (lower.includes("http://") || lower.includes("https://") || lower.includes("//")) return false;
  if ((name === "fill" || name === "stroke" || name === "clip-path") && lower.startsWith("url(")) {
    return /^url\(#[-a-z0-9_]+\)$/i.test(lower);
  }
  return true;
}

function extractInnerSanitizedSvg(rawSvg?: string): { inner: string; viewBox: string } | null {
  if (!rawSvg || !rawSvg.trim() || typeof DOMParser === "undefined") return null;
  const trimmed = rawSvg.trim();
  const svgStart = trimmed.indexOf("<svg");
  const svgEnd = trimmed.lastIndexOf("</svg>");
  if (svgStart < 0 || svgEnd <= svgStart) return null;
  const candidate = trimmed.slice(svgStart, svgEnd + 6);

  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(candidate, "image/svg+xml");
    if (doc.querySelector("parsererror")) return null;
    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== "svg") return null;

    let geometryCount = 0;

    const serializeNode = (node: Node): string => {
      if (node.nodeType === Node.TEXT_NODE) {
        return escapeHtml(node.textContent || "");
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      const el = node as Element;
      const tag = el.tagName.toLowerCase();
      if (!ALLOWED_SVG_TAGS.has(tag)) return "";
      if (GEOMETRY_TAGS.has(tag)) geometryCount += 1;

      const attrs: string[] = [];
      for (const attr of Array.from(el.attributes)) {
        const attrName = attr.name.toLowerCase();
        if (attrName.startsWith("on") || !ALLOWED_ATTRS.has(attrName)) continue;
        if (!isSafeAttrValue(attrName, attr.value)) continue;
        attrs.push(`${attr.name}="${escapeHtml(attr.value)}"`);
      }

      const children = Array.from(el.childNodes).map(serializeNode).join("");
      const attrStr = attrs.length ? ` ${attrs.join(" ")}` : "";
      return `<${el.tagName}${attrStr}>${children}</${el.tagName}>`;
    };

    const inner = Array.from(root.childNodes).map(serializeNode).join("");
    if (geometryCount === 0 || !inner.trim()) return null;

    const rawViewBox = root.getAttribute("viewBox")?.trim();
    const validViewBox =
      rawViewBox && /^-?\d+(\.\d+)?\s+-?\d+(\.\d+)?\s+\d+(\.\d+)?\s+\d+(\.\d+)?$/.test(rawViewBox)
        ? rawViewBox
        : "0 0 320 180";
    return { inner, viewBox: validViewBox };
  } catch {
    return null;
  }
}

function buildFallbackInnerSvg(shot: DirectorPlanShot, index: number): string {
  const text = `${shot.title} ${shot.prompt} ${shot.sceneName || ""}`;
  const parts: string[] = [];

  // 纸面底色与柔和背景层次
  parts.push(`<rect x="0" y="0" width="320" height="180" fill="#f7f4ec" />`);

  const isNight = /夜|暗|黑|月|霓虹|雨|雷/.test(text);
  const isCloseUp = /特写|近景|面部|眼神|双眸|手部|面罩|凝视/.test(text);
  const isWide = /远景|全景|广角|航拍|俯瞰|俯拍|空镜|天际|断崖|山|站台|走廊/.test(text);
  const isDuel = /对峙|大战|交锋|搏斗|打斗|挥剑|拔剑|冲向|飞扑/.test(text);
  const hasRain = /雨|暴雨|细雨/.test(text);
  const hasLightning = /雷|闪电|天劫|劈/.test(text);

  if (isNight) {
    parts.push(`<rect x="0" y="0" width="320" height="118" fill="#e5e8ef" opacity="0.65" />`);
    parts.push(`<circle cx="268" cy="36" r="14" fill="#fffbeb" stroke="#64748b" stroke-width="1.2" />`);
  } else {
    parts.push(`<rect x="0" y="0" width="320" height="114" fill="#eef2f6" opacity="0.55" />`);
  }

  // 地平线与透视线
  const horizonY = isCloseUp ? 132 : isWide ? 106 : 120;
  parts.push(`<line x1="0" y1="${horizonY}" x2="320" y2="${horizonY}" stroke="#94a3b8" stroke-width="1.1" stroke-dasharray="5 3" />`);

  if (isWide) {
    // 建筑/山脉远景轮廓
    parts.push(
      `<path d="M0 ${horizonY} L36 74 L68 92 L112 58 L156 96 L204 68 L250 88 L286 64 L320 ${horizonY} Z" fill="#cbd5e1" fill-opacity="0.55" stroke="#475569" stroke-width="1.3" stroke-linejoin="round" />`,
    );
    parts.push(`<line x1="160" y1="${horizonY}" x2="24" y2="180" stroke="#94a3b8" stroke-width="0.9" opacity="0.6" />`);
    parts.push(`<line x1="160" y1="${horizonY}" x2="296" y2="180" stroke="#94a3b8" stroke-width="0.9" opacity="0.6" />`);
  }

  if (isCloseUp) {
    // 特写人物肩颈与面部剪影
    parts.push(
      `<path d="M74 180 C82 140 110 128 160 128 C210 128 238 140 246 180 Z" fill="#cbd5e1" stroke="#1e293b" stroke-width="2" />`,
    );
    parts.push(`<ellipse cx="160" cy="82" rx="34" ry="42" fill="#f1f5f9" stroke="#1e293b" stroke-width="2" />`);
    parts.push(`<path d="M138 78 Q148 73 156 78 M164 78 Q174 73 182 78" fill="none" stroke="#1e293b" stroke-width="1.8" stroke-linecap="round" />`);
    parts.push(`<line x1="150" y1="102" x2="170" y2="102" stroke="#475569" stroke-width="1.5" stroke-linecap="round" />`);
  } else if (isDuel || (shot.characters?.length ?? 0) >= 2) {
    // 双人对峙构图
    parts.push(`<circle cx="96" cy="76" r="13" fill="#e2e8f0" stroke="#1e293b" stroke-width="1.9" />`);
    parts.push(`<path d="M74 152 L82 96 L112 96 L122 152 Z" fill="#cbd5e1" stroke="#1e293b" stroke-width="1.9" stroke-linejoin="round" />`);
    parts.push(`<circle cx="224" cy="74" r="13" fill="#e2e8f0" stroke="#1e293b" stroke-width="1.9" />`);
    parts.push(`<path d="M200 152 L210 94 L240 94 L248 152 Z" fill="#94a3b8" fill-opacity="0.7" stroke="#1e293b" stroke-width="1.9" stroke-linejoin="round" />`);
    // 动势对撞线
    parts.push(`<line x1="132" y1="98" x2="188" y2="92" stroke="#f59e0b" stroke-width="1.8" stroke-dasharray="4 3" />`);
  } else {
    // 经典三分法单主体构图（奇偶镜左右交替增强节奏）
    const cx = index % 2 === 0 ? 116 : 204;
    parts.push(`<circle cx="${cx}" cy="74" r="14" fill="#e2e8f0" stroke="#1e293b" stroke-width="1.9" />`);
    parts.push(
      `<path d="M${cx - 24} 162 L${cx - 16} 94 L${cx + 16} 94 L${cx + 24} 162 Z" fill="#cbd5e1" stroke="#1e293b" stroke-width="1.9" stroke-linejoin="round" />`,
    );
    parts.push(`<ellipse cx="${cx}" cy="164" rx="28" ry="5" fill="#94a3b8" opacity="0.35" />`);
  }

  if (hasLightning) {
    parts.push(
      `<polyline points="194,10 176,48 190,52 168,94" fill="none" stroke="#f59e0b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />`,
    );
  }

  if (hasRain) {
    for (let x = 22; x < 310; x += 28) {
      parts.push(
        `<line x1="${x}" y1="14" x2="${x - 10}" y2="48" stroke="#64748b" stroke-width="0.9" opacity="0.45" />`,
      );
      parts.push(
        `<line x1="${x + 12}" y1="68" x2="${x + 2}" y2="104" stroke="#64748b" stroke-width="0.9" opacity="0.35" />`,
      );
    }
  }

  return parts.join("");
}

function buildCameraOverlay(cameraMove?: CameraMove): string {
  const color = "#e11d48";
  switch (cameraMove) {
    case "push":
      return `
        <g stroke="${color}" stroke-width="1.5" fill="none" opacity="0.82" stroke-linecap="round" stroke-linejoin="round">
          <rect x="64" y="36" width="192" height="108" stroke-dasharray="5 4" stroke-width="1.1" opacity="0.7" />
          <path d="M18 18 L54 34 M44 35 L54 34 L49 25" />
          <path d="M302 18 L266 34 M276 35 L266 34 L271 25" />
          <path d="M18 162 L54 146 M44 145 L54 146 L49 155" />
          <path d="M302 162 L266 146 M276 145 L266 146 L271 155" />
        </g>`;
    case "pull":
      return `
        <g stroke="${color}" stroke-width="1.5" fill="none" opacity="0.82" stroke-linecap="round" stroke-linejoin="round">
          <rect x="76" y="44" width="168" height="92" stroke-dasharray="5 4" stroke-width="1.1" opacity="0.7" />
          <path d="M64 38 L24 20 M34 19 L24 20 L29 29" />
          <path d="M256 38 L296 20 M286 19 L296 20 L291 29" />
          <path d="M64 142 L24 160 M34 161 L24 160 L29 151" />
          <path d="M256 142 L296 160 M286 161 L296 160 L291 151" />
        </g>`;
    case "pan_left":
    case "truck_left":
      return `
        <g stroke="${color}" stroke-width="1.8" fill="none" opacity="0.82" stroke-linecap="round" stroke-linejoin="round">
          <path d="M258 158 L66 158 M78 151 L66 158 L78 165" />
        </g>`;
    case "pan_right":
    case "truck_right":
      return `
        <g stroke="${color}" stroke-width="1.8" fill="none" opacity="0.82" stroke-linecap="round" stroke-linejoin="round">
          <path d="M62 158 L254 158 M242 151 L254 158 L242 165" />
        </g>`;
    case "tilt_up":
      return `
        <g stroke="${color}" stroke-width="1.8" fill="none" opacity="0.82" stroke-linecap="round" stroke-linejoin="round">
          <path d="M294 148 L294 34 M287 46 L294 34 L301 46" />
        </g>`;
    case "tilt_down":
      return `
        <g stroke="${color}" stroke-width="1.8" fill="none" opacity="0.82" stroke-linecap="round" stroke-linejoin="round">
          <path d="M294 34 L294 148 M287 136 L294 148 L301 136" />
        </g>`;
    case "orbit":
      return `
        <g stroke="${color}" stroke-width="1.6" fill="none" opacity="0.82" stroke-linecap="round" stroke-linejoin="round">
          <path d="M84 154 C124 170 196 170 236 154" stroke-dasharray="4 3" />
          <path d="M226 149 L236 154 L230 163" />
        </g>`;
    default:
      return `
        <g stroke="${color}" stroke-width="1" fill="none" opacity="0.35">
          <line x1="154" y1="90" x2="166" y2="90" />
          <line x1="160" y1="84" x2="160" y2="96" />
        </g>`;
  }
}

/**
 * 为单个分镜生成安全、完整的 SVG 手稿画框（优先使用导演 Agent 绘制的 sketchSvg，缺失时自动补全构图草图，并叠加三分构图线与红色运镜标注）。
 */
export function renderShotSketchSvg(shot: DirectorPlanShot, index: number): string {
  const sanitized = extractInnerSanitizedSvg(shot.sketchSvg);
  const viewBox = sanitized?.viewBox || "0 0 320 180";
  const body = sanitized
    ? `<rect x="0" y="0" width="320" height="180" fill="#f7f4ec" />${sanitized.inner}`
    : buildFallbackInnerSvg(shot, index);

  const ruleOfThirds = `
    <g stroke="#64748b" stroke-width="0.6" opacity="0.22" pointer-events="none">
      <line x1="106.7" y1="0" x2="106.7" y2="180" />
      <line x1="213.3" y1="0" x2="213.3" y2="180" />
      <line x1="0" y1="60" x2="320" y2="60" />
      <line x1="0" y1="120" x2="320" y2="120" />
    </g>`;

  const cameraOverlay = buildCameraOverlay(shot.cameraMove);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${escapeHtml(shot.title)}">${body}${ruleOfThirds}${cameraOverlay}</svg>`;
}

export function buildStoryboardHtmlDocument(input: {
  plan: DirectorPlan;
  deliveryLabel: string;
  styleName?: string;
  sourceScript?: string;
  model?: string | null;
}): string {
  const { plan, deliveryLabel, styleName, sourceScript, model } = input;
  const totalSec = plan.shots.reduce((sum, s) => sum + s.durationSec, 0);
  const videoCount = plan.shots.filter((s) => s.motionMode !== "ken_burns").length;
  const kbCount = plan.shots.filter((s) => s.motionMode === "ken_burns").length;
  const dateStr = new Date().toLocaleString("zh-CN", { hour12: false });

  const shotsHtml = plan.shots
    .map((shot, idx) => {
      const camLabel = shot.cameraMove ? CAMERA_LABEL_MAP.get(shot.cameraMove) ?? shot.cameraMove : "固定";
      const modeLabel = shot.motionMode === "ken_burns" ? "2.5D 运镜" : "AI 视频";
      const modeClass = shot.motionMode === "ken_burns" ? "badge-kb" : "badge-ai";
      const svg = renderShotSketchSvg(shot, idx);
      const dialogueBlock = shot.dialogue
        ? `<div class="shot-dialogue"><span class="speaker">${escapeHtml(shot.dialogueSpeaker || shot.characters?.[0] || "旁白")}：</span>「${escapeHtml(shot.dialogue)}」</div>`
        : "";
      const tags = [
        ...(shot.characters ?? []).map((c) => `<span class="tag">角色 · ${escapeHtml(c)}</span>`),
        ...(shot.sceneName ? [`<span class="tag">场景 · ${escapeHtml(shot.sceneName)}</span>`] : []),
        ...(shot.props ?? []).map((p) => `<span class="tag">道具 · ${escapeHtml(p)}</span>`),
      ].join("");

      return `
        <article class="panel">
          <div class="panel-head">
            <div class="panel-title">
              <span class="shot-no">SHOT ${String(idx + 1).padStart(2, "0")}</span>
              <h3>${escapeHtml(shot.title)}</h3>
            </div>
            <div class="panel-badges">
              <span class="badge ${modeClass}">${modeLabel}</span>
              <span class="badge">运镜 · ${escapeHtml(camLabel)}</span>
              <span class="badge mono">${shot.durationSec}s</span>
            </div>
          </div>
          <div class="sketch-frame">${svg}</div>
          <div class="panel-body">
            <div class="field-label">画面与动作描述</div>
            <p class="shot-prompt">${escapeHtml(shot.prompt)}</p>
            ${dialogueBlock}
            ${tags ? `<div class="shot-tags">${tags}</div>` : ""}
          </div>
        </article>`;
    })
    .join("\n");

  const assetGroups: string[] = [];
  if (plan.characters.length > 0) {
    assetGroups.push(`
      <div class="asset-col">
        <h4>角色设定 (${plan.characters.length})</h4>
        <ul>
          ${plan.characters
            .map(
              (c) =>
                `<li><strong>${escapeHtml(c.name)}</strong>${c.voiceSuggestion ? ` <span class="muted">（${escapeHtml(c.voiceSuggestion)}）</span>` : ""}<p>${escapeHtml(c.description)}</p></li>`,
            )
            .join("")}
        </ul>
      </div>`);
  }
  if (plan.scenes.length > 0) {
    assetGroups.push(`
      <div class="asset-col">
        <h4>场景设定 (${plan.scenes.length})</h4>
        <ul>
          ${plan.scenes
            .map((s) => {
              const meta = [s.timeOfDay, s.lighting, s.ambience].filter(Boolean).join(" · ");
              return `<li><strong>${escapeHtml(s.name)}</strong>${meta ? ` <span class="muted">（${escapeHtml(meta)}）</span>` : ""}<p>${escapeHtml(s.description)}</p></li>`;
            })
            .join("")}
        </ul>
      </div>`);
  }
  if (plan.props.length > 0) {
    assetGroups.push(`
      <div class="asset-col">
        <h4>关键道具 (${plan.props.length})</h4>
        <ul>
          ${plan.props
            .map((p) => `<li><strong>${escapeHtml(p.name)}</strong><p>${escapeHtml(p.description)}</p></li>`)
            .join("")}
        </ul>
      </div>`);
  }

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(plan.title)} · SayAi 分镜手稿</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 32px 24px 64px;
      background: #ece8de;
      color: #18181b;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
      line-height: 1.6;
    }
    .sheet {
      max-width: 1120px;
      margin: 0 auto;
      background: #faf8f2;
      border: 1px solid #d6d0c0;
      border-radius: 14px;
      box-shadow: 0 20px 50px rgba(24, 24, 27, 0.08);
      padding: 32px 36px 40px;
    }
    .toolbar {
      max-width: 1120px;
      margin: 0 auto 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      font-size: 12px;
      color: #52525b;
    }
    .print-btn {
      padding: 7px 14px;
      border-radius: 999px;
      border: 1px solid #18181b;
      background: #18181b;
      color: #ffffff;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .print-btn:hover { background: #27272a; }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      padding-bottom: 18px;
      border-bottom: 2px solid #18181b;
      margin-bottom: 24px;
      flex-wrap: wrap;
    }
    .kicker {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #be123c;
      font-weight: 700;
    }
    h1 {
      margin: 4px 0 0;
      font-size: 28px;
      letter-spacing: -0.02em;
    }
    .meta-grid {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      font-size: 12px;
      color: #3f3f46;
    }
    .meta-pill {
      padding: 4px 10px;
      border: 1px solid #d6d0c0;
      border-radius: 6px;
      background: #f3efe4;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .section-title {
      margin: 26px 0 12px;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #52525b;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .section-title::after {
      content: "";
      flex: 1;
      height: 1px;
      background: #dcd6c8;
    }
    .assets-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 16px;
      margin-bottom: 18px;
    }
    .asset-col {
      background: #f4f0e6;
      border: 1px solid #ded8c8;
      border-radius: 10px;
      padding: 14px 16px;
    }
    .asset-col h4 {
      margin: 0 0 8px;
      font-size: 13px;
      color: #18181b;
    }
    .asset-col ul {
      margin: 0;
      padding-left: 16px;
      font-size: 12.5px;
    }
    .asset-col li { margin-bottom: 8px; }
    .asset-col p { margin: 2px 0 0; color: #3f3f46; }
    .muted { color: #71717a; font-size: 11.5px; }
    .storyboard-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 20px;
    }
    @media (max-width: 820px) {
      .storyboard-grid { grid-template-columns: 1fr; }
    }
    .panel {
      background: #ffffff;
      border: 1.5px solid #27272a;
      border-radius: 10px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .panel-head {
      padding: 9px 12px;
      background: #18181b;
      color: #fafaf9;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .panel-title {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .shot-no {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 4px;
      background: #e11d48;
      color: #ffffff;
    }
    .panel-title h3 {
      margin: 0;
      font-size: 14px;
      font-weight: 600;
    }
    .panel-badges {
      display: inline-flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .badge {
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.14);
      color: #f4f4f5;
    }
    .badge-kb { background: #047857; color: #ecfdf5; }
    .badge-ai { background: #2563eb; color: #eff6ff; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .sketch-frame {
      aspect-ratio: 16 / 9;
      background: #f7f4ec;
      border-bottom: 1.5px solid #27272a;
      overflow: hidden;
    }
    .sketch-frame svg {
      width: 100%;
      height: 100%;
      display: block;
    }
    .panel-body {
      padding: 12px 14px 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      flex: 1;
    }
    .field-label {
      font-size: 10.5px;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: #71717a;
      text-transform: uppercase;
    }
    .shot-prompt {
      margin: 0;
      font-size: 13px;
      color: #27272a;
    }
    .shot-dialogue {
      padding: 7px 10px;
      border-radius: 6px;
      background: #fef2f2;
      border-left: 3px solid #e11d48;
      font-size: 12.5px;
      color: #18181b;
    }
    .speaker { font-weight: 700; color: #be123c; }
    .shot-tags {
      margin-top: auto;
      padding-top: 4px;
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .tag {
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 4px;
      background: #f4f0e6;
      border: 1px solid #e4dfd1;
      color: #52525b;
    }
    .script-box {
      padding: 14px 16px;
      border-radius: 10px;
      background: #f4f0e6;
      border: 1px solid #ded8c8;
      white-space: pre-wrap;
      font-size: 12.5px;
      color: #3f3f46;
    }
    @media print {
      body { background: #ffffff; padding: 0; }
      .toolbar { display: none; }
      .sheet { border: 0; box-shadow: none; padding: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <span>SayAi Director Agent · 分镜手稿导出（${escapeHtml(dateStr)}）</span>
    <button type="button" class="print-btn" onclick="window.print()">打印 / 另存为 PDF</button>
  </div>
  <main class="sheet">
    <header class="header">
      <div>
        <div class="kicker">STORYBOARD MANUSCRIPT · 分镜手稿</div>
        <h1>${escapeHtml(plan.title)}</h1>
      </div>
      <div class="meta-grid">
        <span class="meta-pill">${plan.shots.length} 镜 · 约 ${totalSec}s</span>
        <span class="meta-pill">AI ${videoCount} / 2.5D ${kbCount}</span>
        <span class="meta-pill">${escapeHtml(deliveryLabel)}</span>
        ${styleName ? `<span class="meta-pill">画风 · ${escapeHtml(styleName)}</span>` : ""}
        ${model ? `<span class="meta-pill">${escapeHtml(model)}</span>` : ""}
      </div>
    </header>

    ${assetGroups.length > 0 ? `<div class="section-title">角色与场景设定</div><section class="assets-grid">${assetGroups.join("")}</section>` : ""}

    <div class="section-title">分镜手稿画板</div>
    <section class="storyboard-grid">
      ${shotsHtml}
    </section>

    ${sourceScript?.trim() ? `<div class="section-title">原始创意 / 剧本参考</div><section class="script-box">${escapeHtml(sourceScript.trim())}</section>` : ""}
  </main>
</body>
</html>`;
}

export function downloadStoryboardHtml(html: string, title: string): void {
  const safeName = (title.trim() || "分镜手稿").replace(/[\\/:*?"<>|]/g, "_").slice(0, 40);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safeName}-分镜手稿.html`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function openStoryboardHtmlPreview(html: string): boolean {
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank", "noopener,noreferrer");
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return Boolean(win);
}
