/**
 * The viewport meta. `viewport-fit=cover` lets the page use the full screen on notched phones, so the
 * header, main and footer pad with the safe-area insets (px-page-safe and friends in global.css).
 * Zoom must stay enabled (WCAG 1.4.4): never add maximum-scale or user-scalable=no.
 */
export const VIEWPORT = 'width=device-width, initial-scale=1, viewport-fit=cover';
