/**
 * Music is off in the shipped site (features.music.enabled), so the music suite runs against a
 * second build made with TEST_MUSIC_ON=true (see playwright.config.ts). Its base URL:
 */
export const MUSIC_PORT = Number(process.env.PW_MUSIC_PORT ?? 4323);
export const MUSIC_HOST = process.env.PW_HOST ?? 'localhost';
export const MUSIC_BASE_URL = `http://${MUSIC_HOST}:${MUSIC_PORT}`;
