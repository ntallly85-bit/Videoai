import * as fs from 'node:fs';
import * as path from 'node:path';

/** Remove disposable render metadata without deleting the editor's scene source. */
export function cleanupRenderMetadata(outputDir: string, safeFilename: string): void {
    const disposable = [
        path.join(outputDir, 'thumbnail.jpg'),
        path.join(outputDir, `${safeFilename} details.txt`),
    ];
    for (const file of disposable) {
        try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch { /* best-effort cleanup */ }
    }
}
