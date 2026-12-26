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
