import { utilityFunctions } from './utils';
import { formLogic } from './form';
import { libraryLogic } from './library';

/**
 * The build page only needs script metrics plus the lean build form.
 * Voice/browser/asset logic moved to the Settings Center.
 */
export function assembleHomeScript(_voicesJson: string): string {
    return `
${utilityFunctions()}
${formLogic()}
${libraryLogic()}

// ─── Initialization ─────────────────────────────────────────────────────────────
updateScriptMetrics();
`;
}
