export type AuthProvider = "google" | "github" | "phone" | "wechat";

export type AuthPlaceholderResult = {
  implemented: false;
  provider: AuthProvider;
  endpoint: string;
  message: string;
};

/**
 * 认证接口预留层：
 * 后续接入真实 OAuth / 短信 / 微信开放平台时，直接在此替换为真实请求与重定向逻辑。
 */
export const authApi = {
  getOAuthAuthorizeUrl(provider: "google" | "github"): string {
    return `/api/auth/oauth/${provider}`;
  },

  async startOAuth(provider: "google" | "github"): Promise<AuthPlaceholderResult> {
    const label = provider === "google" ? "Google" : "GitHub";
    return {
      implemented: false,
      provider,
      endpoint: this.getOAuthAuthorizeUrl(provider),
      message: `${label} 登录接口已预留，接入后即可使用`,
    };
  },

  async sendPhoneCode(phone: string): Promise<AuthPlaceholderResult> {
    return {
      implemented: false,
      provider: "phone",
      endpoint: `/api/auth/phone/code?phone=${encodeURIComponent(phone)}`,
      message: "短信验证码接口已预留",
    };
  },

  async loginWithPhone(_phone: string, _code: string): Promise<AuthPlaceholderResult> {
    return {
      implemented: false,
      provider: "phone",
      endpoint: "/api/auth/phone/login",
      message: "手机号登录接口已预留，接入后即可使用",
    };
  },

  async createWechatQrSession(): Promise<AuthPlaceholderResult> {
    return {
      implemented: false,
      provider: "wechat",
      endpoint: "/api/auth/wechat/qr",
      message: "微信扫码登录接口已预留，接入后即可使用",
    };
  },
};
