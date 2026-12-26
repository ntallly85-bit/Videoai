import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomBytes } from 'node:crypto';

/**
 * Persist scene data by writing a sibling temporary file and atomically renaming
 * it into place. The old complete file remains readable until the new JSON is
 * fully written; this is safe on Termux and across process restarts.
 */
export function writeSceneDataFile(outputDir: string, data: unknown): string {
    fs.mkdirSync(outputDir, { recursive: true });
    const destination = path.join(outputDir, 'scene-data.json');
    const temporary = `${destination}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    try {
        fs.writeFileSync(temporary, JSON.stringify(data, null, 2), { flag: 'wx' });
        fs.renameSync(temporary, destination);
        return destination;
    } catch (error) {
        try { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); } catch { /* preserve the write error */ }
        throw error;
    }
}
