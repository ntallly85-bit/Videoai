import { directorAnalyticsRepository, type DirectorAnalyticsEvent } from '../infrastructure/persistence/director-analytics-repository.js';

export class DirectorAnalyticsService {
    record(event: DirectorAnalyticsEvent): void {
        try { directorAnalyticsRepository.append({ ...event, error: event.error?.slice(0, 500) }); } catch { /* analytics never blocks production */ }
    }

    report(limit?: number) {
        return directorAnalyticsRepository.report(limit);
    }
}

export const directorAnalyticsService = new DirectorAnalyticsService();
