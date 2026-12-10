import { secureCredentialRepository } from '../infrastructure/persistence/secure-credential-repository.js';
import { getVoices, checkConnection } from '../agentic/services/tts/elevenlabs.js';

const CREDENTIAL_ID = 'tts.elevenlabs.apiKey';

export class ElevenLabsCredentialsService {
    status() {
        return { hasApiKey: secureCredentialRepository.has(CREDENTIAL_ID), apiKeyHint: secureCredentialRepository.hint(CREDENTIAL_ID) };
    }
    save(apiKey: string) {
        secureCredentialRepository.set(CREDENTIAL_ID, apiKey);
        return this.status();
    }
    remove() {
        secureCredentialRepository.remove(CREDENTIAL_ID);
        return this.status();
    }
    async test() { return checkConnection(); }
    async voices() { return getVoices(); }
}

export const elevenLabsCredentialsService = new ElevenLabsCredentialsService();
export { CREDENTIAL_ID as ELEVENLABS_CREDENTIAL_ID };
