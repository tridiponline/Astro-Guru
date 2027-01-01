import { z } from 'zod';

/**
 * Imported for its effect, before anything else that uses the schemas (web
 * app). Zod otherwise probes `new Function` on its first parse to see whether
 * it may compile validators; a strict Content-Security-Policy reports that
 * probe as a violation even though Zod catches the error. Validation works
 * the same without compilation.
 */
z.config({ jitless: true });
