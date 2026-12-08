/**
 * codec.ts — encoder selection for the music processing stages.
 *
 * `-c copy` only works when the input stream already matches the output
 * container. Normalized voice/music beds are WAV, so copying them into an
 * `.mp3` target made ffmpeg fail with "Exactly one MP3 audio stream is
 * required" and the whole trim stage was skipped (music kept its full length).
 */

/** Encoder args for the container implied by `outputPath`. */
export function audioCodecArgs(outputPath: string): string[] {
    const lower = outputPath.toLowerCase();
    if (lower.endsWith('.mp3')) return ['-c:a', 'libmp3lame', '-b:a', '192k'];
    if (lower.endsWith('.m4a') || lower.endsWith('.aac')) return ['-c:a', 'aac', '-b:a', '192k'];
    if (lower.endsWith('.ogg') || lower.endsWith('.opus')) return ['-c:a', 'libopus', '-b:a', '128k'];
    if (lower.endsWith('.flac')) return ['-c:a', 'flac'];
    return ['-c:a', 'pcm_s16le'];
}

/** First audio stream only — drops cover art and any video track. */
export const AUDIO_ONLY_ARGS = ['-vn', '-map', '0:a:0'];
