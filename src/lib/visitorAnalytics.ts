/**
 * Gắn Umami (https://umami.is) để thống kê lượt truy cập, không dùng cookie.
 * Mã website không phải bí mật: ai mở website cũng thấy được.
 */
const UMAMI_WEBSITE_ID = "3103c915-016b-4e10-b0fa-8386deda9a97";
const UMAMI_SCRIPT = "https://cloud.umami.is/script.js";

interface UmamiPayload {
  url?: string;
  [key: string]: unknown;
}

declare global {
  interface Window {
    umamiBeforeSend?: (type: string, payload: UmamiPayload) => UmamiPayload | false;
  }
}

/** Máy đang lập trình và bản xem thử của Netlify (deploy-preview-1--ten-web.netlify.app) không phải khách thật. */
const isTestSite = (hostname: string) =>
  hostname === "localhost" || hostname === "127.0.0.1" || hostname.includes("--");

const isAdminPage = (url: string) => /^\/admin(\/|$)/.test(new URL(url, window.location.origin).pathname);

export const startVisitorAnalytics = () => {
  if (!UMAMI_WEBSITE_ID || isTestSite(window.location.hostname)) return;

  window.umamiBeforeSend = (_type, payload) =>
    isAdminPage(payload.url ?? window.location.href) ? false : payload;

  const script = document.createElement("script");
  script.src = UMAMI_SCRIPT;
  script.async = true;
  script.dataset.websiteId = UMAMI_WEBSITE_ID;
  script.dataset.beforeSend = "umamiBeforeSend";
  script.dataset.excludeSearch = "true";
  document.head.appendChild(script);
};
