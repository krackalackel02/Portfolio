// A deliberately small user-agent parser: device type, browser family and OS family, no versions.
// Good enough for a portfolio dashboard and no dependency. Order matters in each table: the first
// match wins, so more specific tokens (Edge, Opera, in-app browsers) come before Chrome and Safari.

export interface UserAgentInfo {
  device: 'mobile' | 'tablet' | 'desktop' | 'unknown';
  browser: string;
  os: string;
}

const BOT_RE =
  /bot\b|bot\/|crawl|spider|slurp|archiver|facebookexternalhit|embedly|preview|headless|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|curl\/|wget\/|python|java\/|go-http-client|okhttp|axios|node-fetch|undici|httpclient|libwww|phantomjs|puppeteer|playwright|selenium|scrapy/i;

/** True for crawlers, link previews, monitors, headless browsers, scripts and an empty UA. */
export function isBot(ua: string | null): boolean {
  if (!ua || ua.trim().length < 10) return true;
  return BOT_RE.test(ua);
}

const BROWSERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/Instagram/, 'Instagram'],
  [/FBAN|FBAV|FB_IAB/, 'Facebook'],
  [/TikTok|musical_ly|BytedanceWebview/, 'TikTok'],
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|OPiOS\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/CriOS\//, 'Chrome'],
  [/Chrome\/|Chromium\//, 'Chrome'],
  [/Version\/[\d.]+.*Safari\/|Mobile\/\w+ Safari|AppleWebKit.*Mobile\//, 'Safari'],
];

const OSES: ReadonlyArray<readonly [RegExp, string]> = [
  [/iPhone|iPod/, 'iOS'],
  [/iPad/, 'iPadOS'],
  [/Android/, 'Android'],
  [/CrOS/, 'ChromeOS'],
  [/Windows/, 'Windows'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/Linux|X11/, 'Linux'],
];

export function parseUserAgent(ua: string | null): UserAgentInfo {
  if (!ua) return { device: 'unknown', browser: 'Other', os: 'Other' };
  const browser = BROWSERS.find(([re]) => re.test(ua))?.[1] ?? 'Other';
  const os = OSES.find(([re]) => re.test(ua))?.[1] ?? 'Other';
  let device: UserAgentInfo['device'];
  if (/iPad|Tablet|PlayBook|Silk|Kindle/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) {
    device = 'tablet';
  } else if (/Mobi|iPhone|iPod|Android/.test(ua)) {
    device = 'mobile';
  } else if (/Windows|Macintosh|Mac OS X|X11|Linux|CrOS/.test(ua)) {
    device = 'desktop';
  } else {
    device = 'unknown';
  }
  return { device, browser, os };
}
