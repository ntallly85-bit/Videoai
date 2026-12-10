import { LOCALE_TO_LANGUAGE_NAME } from '../../../constants/config';
import { domReferences } from './dom';
import { utilityFunctions } from './utils';
import { voiceLogic } from './voices';
import { formLogic } from './form';
import { browserLogic } from './browser';

export function assembleHomeScript(voicesJson: string): string {
    return `
// ─── Constants ─────────────────────────────────────────────────────────────────
const localeNames = ${JSON.stringify(LOCALE_TO_LANGUAGE_NAME)};
let allVoices = ${voicesJson};

${domReferences()}
${utilityFunctions()}
${voiceLogic()}
${formLogic()}
${browserLogic()}

// ─── Initialization ─────────────────────────────────────────────────────────────
updateScriptMetrics();
renderVoices();
loadAllVoices();
loadGalleryAssets();
`;
}
