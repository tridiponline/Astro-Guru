/** Ports used by the E2E servers (see playwright.config.ts). */
export const WEB_PORT = 3100;
export const EXPO_PORT = 3200;
/** apps/api with the offline companion; the web and Expo builds are pointed at it. */
export const API_PORT = 3300;
export const API_ORIGIN = `http://localhost:${API_PORT}`;
