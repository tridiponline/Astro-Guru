/**
 * Ports used by the E2E servers (see playwright.config.ts).
 * E2E_PORT_OFFSET shifts all three, so parallel checkouts (for example agent
 * worktrees) can run the suite at the same time without reusing each other's
 * servers.
 */
const OFFSET = Number(process.env.E2E_PORT_OFFSET ?? 0);
export const WEB_PORT = 3100 + OFFSET;
export const EXPO_PORT = 3200 + OFFSET;
/** apps/api with the offline companion; the web and Expo builds are pointed at it. */
export const API_PORT = 3300 + OFFSET;
export const API_ORIGIN = `http://localhost:${API_PORT}`;
