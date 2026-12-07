import * as dotenv from 'dotenv';
import { assertSecureStartup } from './startup-guard.js';

/**
 * Runs the startup guard as a side effect of being imported. Imports are evaluated in order and before the importing
 * module's own code, and loading `app.js` opens the database connection, so the entry point imports this file first.
 * It must stay free of top-level await: an asynchronous module would not hold back the imports after it.
 */
dotenv.config();
assertSecureStartup();
