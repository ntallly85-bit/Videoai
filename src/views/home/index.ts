import { Request } from 'express';
import {
    AVAILABLE_VOICES,
    DEFAULT_SITE_DESCRIPTION,
    PROJECT_NAME,
    PROJECT_REPOSITORY_URL,
    DEFAULT_SITE_KEYWORDS,
} from '../../constants/config';
import { VideoRecord, SetupStatus } from '../../types/server.types';
import { layout } from '../layout.view';
import { absoluteUrl } from '../../shared/http/public-url';

import {
    buildVideoCards,
    buildMusicOptions,
    buildVoiceOptions,
    buildLanguageOptions,
} from './helpers';

import { workspaceSection } from './components/workspace.component';
import { librarySection } from './components/library.component';
import { browserModalComponent } from './components/browser-modal.component';

import { assembleHomeScript } from './scripts/index';

export function homePage(
    req: Request,
    videos: VideoRecord[],
    _setup: SetupStatus,
    musicFiles: string[],
    voiceFiles: string[],
    cspNonce?: string,
): string {
    const defaultOgImage = absoluteUrl(req, '/og-image.svg');
    const voicesList = AVAILABLE_VOICES as Record<string, { male: string[]; female: string[] }>;
    const defaultTitle = videos.length === 0 ? 'الروبوت الصغير وأول لوحة رسم' : '';
    const defaultScript = videos.length === 0
        ? `[Visual: مدينة عربية في الصباح الباكر]
يبدأ الروبوت الصغير يومه بحثًا عن صديق يشاركه اللعب.

[Visual: حديقة مليئة بالأطفال]
تتغير رحلته عندما يلتقي بطفلة تحب الرسم وتقرر تعليمه كيف يرسم ابتسامة.

[Visual: سماء برتقالية عند الغروب]
يعود الروبوت إلى بيته وهو يحمل أول لوحة رسمها بيده.`
        : '';

    // Build reusable fragments
    const cards = buildVideoCards(videos);
    const musicOptions = buildMusicOptions(musicFiles);
    const voiceOptions = buildVoiceOptions(voiceFiles);
    const languageOptions = buildLanguageOptions(voicesList);
    const voicesJson = JSON.stringify(
        Object.fromEntries(
            Object.entries(voicesList).map(([lang, groups]) => [
                lang,
                [
                    ...groups.female.map((n) => ({ name: n, gender: 'Female' })),
                    ...groups.male.map((n) => ({ name: n, gender: 'Male' })),
                ],
            ]),
        ),
    );

    // Assemble components
    const body = `
        ${workspaceSection(defaultTitle, defaultScript, musicOptions, voiceOptions, languageOptions)}
        ${librarySection(cards)}
        ${browserModalComponent()}
    `;

    // Final page layout
    return layout(
        'استوديو إنشاء الفيديو | VideoAI',
        body,
        {
            canonical: absoluteUrl(req, '/'),
            cspNonce,
            description: 'استوديو خفيف لتحويل فكرة مكتوبة إلى فيديو قصير جاهز للنشر، مع خيارات الصوت والستايل والترجمة.',
            dir: 'rtl',
            imageUrl: videos[0]?.thumbnailUrl || defaultOgImage,
            jsonLd: [
                {
                    '@context': 'https://schema.org',
                    '@type': 'SoftwareApplication',
                    applicationCategory: 'MultimediaApplication',
                    description: DEFAULT_SITE_DESCRIPTION,
                    isAccessibleForFree: true,
                    name: PROJECT_NAME,
                    offers: {
                        '@type': 'Offer',
                        price: '0',
                        priceCurrency: 'USD',
                    },
                    operatingSystem: 'Windows, macOS, Linux',
                    sameAs: PROJECT_REPOSITORY_URL,
                    url: absoluteUrl(req, '/'),
                    author: {
                        '@type': 'Person',
                        name: 'Premkumar',
                        url: 'https://github.com/itsPremkumar',
                    },
                },
                {
                    '@context': 'https://schema.org',
                    '@type': 'SoftwareSourceCode',
                    codeRepository: PROJECT_REPOSITORY_URL,
                    description: DEFAULT_SITE_DESCRIPTION,
                    license: 'MIT',
                    name: PROJECT_NAME,
                    programmingLanguage: ['TypeScript', 'React'],
                    runtimePlatform: 'Node.js',
                    author: {
                        '@type': 'Person',
                        name: 'Premkumar',
                        url: 'https://github.com/itsPremkumar',
                    },
                },
                {
                    '@context': 'https://schema.org',
                    '@type': 'Organization',
                    name: PROJECT_NAME,
                    url: absoluteUrl(req, '/'),
                    sameAs: PROJECT_REPOSITORY_URL,
                    description: DEFAULT_SITE_DESCRIPTION,
                },
            ],
            keywords: DEFAULT_SITE_KEYWORDS,
            lang: 'ar',
            ogType: 'website',
        },
        assembleHomeScript(voicesJson),
    );
}
