import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { authApi } from "../../helper";
import { useStudio } from "../../store";
import { BrandMark } from "../BrandMark";
import "./index.less";

type LoginTab = "phone" | "wechat";

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3a7.17 7.17 0 0 1-10.67-3.77H1.4v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.39 14.33a7.21 7.21 0 0 1 0-4.66V6.57H1.4a12 12 0 0 0 0 10.86l3.99-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.59 1.8l3.44-3.44A11.96 11.96 0 0 0 12 0 12 12 0 0 0 1.4 6.57l3.99 3.1A7.15 7.15 0 0 1 12 4.75Z"
      />
    </svg>
  );
}

function GithubIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0 fill-current" aria-hidden="true">
      <path d="M12 .5A11.5 11.5 0 0 0 .5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56 0-.28-.01-1.02-.02-2-3.2.69-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11.03 11.03 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.26 5.67.41.36.78 1.06.78 2.14 0 1.55-.01 2.8-.01 3.18 0 .31.21.68.8.56A11.5 11.5 0 0 0 23.5 12 11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

function WechatIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden="true">
      <path
        fill="#07C160"
        d="M9.2 4C5.1 4 1.8 6.8 1.8 10.2c0 1.9 1.1 3.7 2.8 4.8l-.7 2.2 2.5-1.2c.9.3 1.8.4 2.8.4.3 0 .6 0 .9-.1-.2-.6-.3-1.3-.3-2 0-3.2 3-5.8 6.8-5.8.3 0 .6 0 .9.1C16.8 5.9 13.3 4 9.2 4Zm-2.5 5c-.6 0-1-.4-1-1s.4-1 1-1 1 .4 1 1-.4 1-1 1Zm4.9 0c-.6 0-1-.4-1-1s.4-1 1-1 1 .4 1 1-.4 1-1 1Z"
      />
      <path
        fill="#07C160"
        d="M16.5 9.6c-3.3 0-6 2.2-6 5s2.7 5 6 5c.8 0 1.5-.1 2.2-.4l2 .9-.5-1.8c1.4-.9 2.3-2.3 2.3-3.8 0-2.7-2.7-4.9-6-4.9Zm-2 4.1c-.4 0-.8-.3-.8-.8s.3-.8.8-.8.8.3.8.8-.4.8-.8.8Zm4 0c-.4 0-.8-.3-.8-.8s.3-.8.8-.8.8.3.8.8-.4.8-.8.8Z"
      />
    </svg>
  );
}

export function LoginModal() {
  const open = useStudio((s) => s.loginOpen);
  const setLoginOpen = useStudio((s) => s.setLoginOpen);
  const notify = useStudio((s) => s.notify);

  const [tab, setTab] = useState<LoginTab>("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [countdown, setCountdown] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [countdown]);

  const phoneClean = phone.replace(/\D/g, "");
  const phoneValid = phoneClean.length === 11;

  async function handleSendCode() {
    if (!phoneValid || countdown > 0) return;
    const res = await authApi.sendPhoneCode(phoneClean);
    setCountdown(60);
    notify(res.message);
  }

  async function handlePhoneLogin() {
    if (!phoneValid || code.trim().length < 4 || busy) return;
    setBusy(true);
    try {
      const res = await authApi.loginWithPhone(phoneClean, code.trim());
      notify(res.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleOAuth(provider: "google" | "github") {
    const res = await authApi.startOAuth(provider);
    notify(res.message);
  }

  async function handleWechatRefresh() {
    const res = await authApi.createWechatQrSession();
    notify(res.message);
  }

  return (
    <Dialog open={open} onOpenChange={setLoginOpen}>
      <DialogContent className="login-modal overflow-hidden p-0 sm:max-w-[392px]">
        <div className="login-modal-glow" aria-hidden="true" />

        <DialogHeader className="login-modal-head">
          <div className="login-brand-row">
            <BrandMark />
            <DialogTitle className="text-[17px] font-semibold tracking-tight text-white">登录 SayAi</DialogTitle>
          </div>

          <div className="login-tab-switch" role="tablist" aria-label="登录方式">
            <button
              type="button"
              className={`login-tab-btn ${tab === "phone" ? "active" : ""}`}
              onClick={() => setTab("phone")}
            >
              手机号
            </button>
            <button
              type="button"
              className={`login-tab-btn ${tab === "wechat" ? "active" : ""}`}
              onClick={() => setTab("wechat")}
            >
              <WechatIcon />
              <span>微信</span>
            </button>
          </div>
        </DialogHeader>

        <div className="login-modal-body">
          {tab === "phone" ? (
            <div className="login-phone-form">
              <div className="phone-input-wrap">
                <span className="phone-prefix">+86</span>
                <Input
                  type="tel"
                  maxLength={11}
                  className="h-10 !border-0 !bg-transparent pl-2.5 text-sm shadow-none focus-visible:ring-0"
                  placeholder="输入手机号"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
                />
              </div>

              <div className="code-input-row">
                <Input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  className="h-10 flex-1 bg-[#111318] text-sm"
                  placeholder="验证码"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handlePhoneLogin();
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 shrink-0 px-3.5 text-xs"
                  disabled={!phoneValid || countdown > 0}
                  onClick={() => void handleSendCode()}
                >
                  {countdown > 0 ? `${countdown}s` : "获取验证码"}
                </Button>
              </div>

              <Button
                type="button"
                variant="default"
                className="h-10 w-full text-sm font-medium"
                disabled={!phoneValid || code.trim().length < 4 || busy}
                onClick={() => void handlePhoneLogin()}
              >
                登录 / 注册
              </Button>
            </div>
          ) : (
            <div className="login-wechat-pane">
              <div className="wechat-qr-box" onClick={() => void handleWechatRefresh()} title="刷新微信二维码">
                <svg viewBox="0 0 120 120" className="wechat-qr-svg" aria-hidden="true">
                  <rect x="8" y="8" width="28" height="28" rx="4" fill="none" stroke="#141417" strokeWidth="6" />
                  <rect x="16" y="16" width="12" height="12" rx="2" fill="#141417" />
                  <rect x="84" y="8" width="28" height="28" rx="4" fill="none" stroke="#141417" strokeWidth="6" />
                  <rect x="92" y="16" width="12" height="12" rx="2" fill="#141417" />
                  <rect x="8" y="84" width="28" height="28" rx="4" fill="none" stroke="#141417" strokeWidth="6" />
                  <rect x="16" y="92" width="12" height="12" rx="2" fill="#141417" />
                  <rect x="46" y="10" width="8" height="8" rx="1.5" fill="#141417" />
                  <rect x="62" y="10" width="12" height="8" rx="1.5" fill="#141417" />
                  <rect x="48" y="26" width="16" height="8" rx="1.5" fill="#141417" />
                  <rect x="10" y="48" width="16" height="8" rx="1.5" fill="#141417" />
                  <rect x="34" y="48" width="8" height="16" rx="1.5" fill="#141417" />
                  <rect x="10" y="64" width="12" height="10" rx="1.5" fill="#141417" />
                  <rect x="86" y="48" width="24" height="8" rx="1.5" fill="#141417" />
                  <rect x="96" y="64" width="14" height="12" rx="1.5" fill="#141417" />
                  <rect x="48" y="88" width="12" height="22" rx="1.5" fill="#141417" />
                  <rect x="68" y="88" width="14" height="8" rx="1.5" fill="#141417" />
                  <rect x="68" y="102" width="24" height="8" rx="1.5" fill="#141417" />
                  <rect x="98" y="86" width="12" height="24" rx="1.5" fill="#141417" />
                </svg>
                <span className="wechat-qr-center">
                  <WechatIcon />
                </span>
              </div>

              <div className="wechat-qr-foot">
                <span>微信扫一扫登录</span>
                <button type="button" className="wechat-refresh-btn" onClick={() => void handleWechatRefresh()}>
                  <RefreshCw className="size-3" />
                  刷新
                </button>
              </div>
            </div>
          )}

          <div className="login-divider">
            <span>其他方式</span>
          </div>

          <div className="oauth-grid">
            <Button
              type="button"
              variant="outline"
              className="h-10 justify-center gap-2 text-xs font-medium"
              onClick={() => void handleOAuth("google")}
            >
              <GoogleIcon />
              Google
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-10 justify-center gap-2 text-xs font-medium"
              onClick={() => void handleOAuth("github")}
            >
              <GithubIcon />
              GitHub
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
