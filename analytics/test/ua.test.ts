import { describe, expect, it } from 'vitest';
import { isBot, parseUserAgent } from '../src/ua';
import { IPHONE_UA, MAC_CHROME_UA } from './helpers';

const UAS = {
  iphoneSafari: IPHONE_UA,
  macChrome: MAC_CHROME_UA,
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  androidTablet:
    'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  samsung:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  winEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
  winFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:135.0) Gecko/20100101 Firefox/135.0',
  linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:135.0) Gecko/20100101 Firefox/135.0',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  iosChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1',
  iosFirefox:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/135.0 Mobile/15E148 Safari/605.1.15',
  instagram:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0.0 (iPhone15,2; iOS 18_1; en_GB)',
  opera:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 OPR/115.0.0.0',
  chromebook:
    'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
};

describe('parseUserAgent', () => {
  it.each([
    ['iphoneSafari', 'mobile', 'Safari', 'iOS'],
    ['macChrome', 'desktop', 'Chrome', 'macOS'],
    ['ipad', 'tablet', 'Safari', 'iPadOS'],
    ['androidChrome', 'mobile', 'Chrome', 'Android'],
    ['androidTablet', 'tablet', 'Chrome', 'Android'],
    ['samsung', 'mobile', 'Samsung Internet', 'Android'],
    ['winEdge', 'desktop', 'Edge', 'Windows'],
    ['winFirefox', 'desktop', 'Firefox', 'Windows'],
    ['linuxFirefox', 'desktop', 'Firefox', 'Linux'],
    ['macSafari', 'desktop', 'Safari', 'macOS'],
    ['iosChrome', 'mobile', 'Chrome', 'iOS'],
    ['iosFirefox', 'mobile', 'Firefox', 'iOS'],
    ['instagram', 'mobile', 'Instagram', 'iOS'],
    ['opera', 'desktop', 'Opera', 'Windows'],
    ['chromebook', 'desktop', 'Chrome', 'ChromeOS'],
  ] as const)('%s → %s / %s / %s', (key, device, browser, os) => {
    expect(parseUserAgent(UAS[key])).toEqual({ device, browser, os });
  });

  it('falls back for missing or unfamiliar agents', () => {
    expect(parseUserAgent(null)).toEqual({ device: 'unknown', browser: 'Other', os: 'Other' });
    expect(parseUserAgent('SomethingElse/1.0 (Toaster OS)')).toEqual({
      device: 'unknown',
      browser: 'Other',
      os: 'Other',
    });
  });
});

describe('isBot', () => {
  it.each([
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/140.0.0.0 Safari/537.36',
    'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse',
    'curl/8.7.1',
    'python-requests/2.32.3',
    'Wget/1.21',
    'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  ])('flags %s', (ua) => {
    expect(isBot(ua)).toBe(true);
  });

  it('flags empty and very short agents', () => {
    expect(isBot(null)).toBe(true);
    expect(isBot('')).toBe(true);
    expect(isBot('Mozilla')).toBe(true);
  });

  it('passes real browsers', () => {
    for (const ua of Object.values(UAS)) expect(isBot(ua), ua).toBe(false);
  });
});
