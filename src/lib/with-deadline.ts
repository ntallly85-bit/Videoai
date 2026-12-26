export async function withDeadline<T>(
    operation: () => Promise<T>,
    deadlineAt: number,
    stage: string,
): Promise<T> {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) {
        throw new Error(`Pipeline deadline exceeded during ${stage}.`);
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Pipeline deadline exceeded during ${stage}.`)), remainingMs);
    });

    try {
        return await Promise.race([operation(), deadline]);
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export interface AbortableStageOptions<T> {
    jobId: string;
    stage: string;
    timeoutMs: number;
    shouldCancel: () => boolean;
    operation: (signal: AbortSignal) => Promise<T>;
    signal?: AbortSignal;
}

type StageAbortReason = 'timeout' | 'manual-cancellation' | 'external-abort';

/** Runs an abort-aware stage and does not finish until its operation settles. */
export async function runAbortableStage<T>({
    jobId,
    stage,
    timeoutMs,
    shouldCancel,
    operation,
    signal: externalSignal,
}: AbortableStageOptions<T>): Promise<T> {
    const controller = new AbortController();
    const startedAt = Date.now();
    const log = (event: 'start' | 'end' | 'error', fields: Record<string, unknown> = {}) => {
        // Only identifiers, timing, and fixed reason labels are logged; error messages may contain secrets.
        console.info('[runAbortableStage]', {
            jobId,
            stage,
            event,
            ...(event === 'start' ? { timeoutMs } : { elapsedMs: Date.now() - startedAt }),
            ...fields,
        });
    };

    log('start');

    let abortReason: StageAbortReason | undefined;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
    let resolveAborted!: (reason: StageAbortReason) => void;
    const aborted = new Promise<StageAbortReason>((resolve) => { resolveAborted = resolve; });
    const abortStage = (reason: StageAbortReason) => {
        if (abortReason) return;
        abortReason = reason;
        controller.abort(reason);
        resolveAborted(reason);
    };

    const onExternalAbort = () => abortStage('external-abort');
    if (externalSignal?.aborted) onExternalAbort();
    else externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

    const checkCancellation = () => {
        if (abortReason) return;
        try {
            if (shouldCancel()) {
                abortStage('manual-cancellation');
                return;
            }
        } catch {
            // Treat a failing cancellation predicate as cancellation without exposing its error.
            abortStage('manual-cancellation');
            return;
        }
        pollTimer = setTimeout(checkCancellation, 10);
    };
    if (!abortReason) checkCancellation();
    if (!abortReason) {
        timeoutTimer = setTimeout(() => abortStage('timeout'), Math.max(0, timeoutMs));
    }

    // Convert rejection into data immediately so the original operation is always observed,
    // including when cancellation wins the initial wait.
    const settled = Promise.resolve().then(() => operation(controller.signal)).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error }),
    );

    try {
        const first = await Promise.race([
            settled.then((outcome) => ({ kind: 'settled' as const, outcome })),
            aborted.then((reason) => ({ kind: 'aborted' as const, reason })),
        ]);
        const outcome = first.kind === 'settled' ? first.outcome : await settled;
        if (abortReason) {
            log('error', { reason: abortReason });
            throw new Error(`Stage ${stage} aborted (${abortReason}).`);
        }
        if (!outcome.ok) {
            log('error', { reason: 'operation-error' });
            throw outcome.error;
        }
        log('end');
        return outcome.value;
    } finally {
        if (timeoutTimer) clearTimeout(timeoutTimer);
        if (pollTimer) clearTimeout(pollTimer);
        externalSignal?.removeEventListener('abort', onExternalAbort);
    }
}
