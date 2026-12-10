# خطة تطوير منصة المزودين والوسائط والصوت

## القرار المقترح

يُنقل إعداد المزودين إلى صفحة مستقلة باسم **إدارة المزودين والوسائط**. تحفظ بيانات المزودين في SQLite داخل مساحة العمل، بينما تحفظ المفاتيح نفسها مشفرة باستخدام AES-GCM ولا تُرسل إلى المتصفح بعد الحفظ. يختار المستخدم مزود الصور ومزود الصوت والموسيقى والمؤثرات من الصفحة نفسها، ثم تنتقل الاختيارات إلى كل مهمة عبر `providerProfileId` ولقطة إعدادات محفوظة مع المهمة.

يجب فصل ثلاثة أشياء عن بعضها:

1. **تعريف المزود:** الاسم، النوع، الرابط، النموذج، القدرات، الحالة.
2. **الاعتماد:** المفتاح أو الرمز السري المشفر، مع تلميح آخر أربعة أحرف فقط.
3. **اختيار المهمة:** المزود المستخدم في هذه المهمة، وسياسة fallback، وإعدادات الجودة والميزانية.

بهذا لا تتأثر المهام القديمة عند تغيير مزود افتراضي، ولا تضطر الواجهة إلى تخزين أي مفتاح في `localStorage` أو `sessionStorage`.

## الوضع الحالي في المشروع

يحتوي المشروع على أجزاء مهمة يمكن إعادة استخدامها:

- صفحة إدارة المزودين الحالية في `src/views/ai-providers.view.ts`.
- مستودع مزودي الذكاء الاصطناعي في `src/infrastructure/persistence/ai-provider-repository.ts`.
- مستودع الاعتمادات المشفرة في `src/infrastructure/persistence/secure-credential-repository.ts`.
- خدمة ElevenLabs في `src/agentic/services/tts/elevenlabs.ts`.
- مدير الصوت في `src/agentic/services/tts/manager.ts`.
- جلب الصور والفيديو في `src/lib/visual-fetcher/`.
- مولد الصوت الأساسي في `src/lib/voice-generator.ts`.
- الموسيقى ومزوداتها في `src/music-system/providers/`.
- المؤثرات الصوتية في `src/agentic/operations/sfx.ts` و`src/agentic/media/sfx-selector.ts`.
- خط إنشاء الفيديو الأساسي في `src/video-generator.ts`.
- إدارة المهمة والتقدم في `src/services/job.service.ts` و`src/infrastructure/persistence/job-store.ts`.

الفجوة الحالية أن تعريفات المزودين موجودة جزئيًا، لكن مسار `generateVideo` الأساسي لا يملك سياسة موحدة لاختيار مزود الصورة أو الصوت من إعداد المهمة. كما أن ElevenLabs متكامل في مسار TTS الخاص به، لكنه ليس المزود الافتراضي لمسار الإنشاء الأساسي. المؤثرات الصوتية موجودة في المسار agentic، لكنها ليست خيارًا كاملًا في نموذج إنشاء الفيديو الرئيسي.

## الصفحة الجديدة لإدارة المزودين

المسار المقترح:

```text
/providers
```

ويظل `/ai-providers` متاحًا مؤقتًا للتوافق، ثم يعاد توجيهه إلى الصفحة الجديدة.

### أقسام الصفحة

#### مزودو التخطيط والذكاء الاصطناعي

- Ollama المحلي.
- OpenAI-compatible.
- Gemini.
- OpenRouter.
- المزودون المسجلون في `ai-provider-repository`.

لكل مزود تظهر:

- الاسم ونوع المزود.
- `baseUrl`.
- النموذج.
- القدرات المعلنة، مثل النص والرؤية والصور.
- الحالة: متصل، متعذر، غير مختبر.
- زر اختبار الاتصال.
- زر اكتشاف النماذج.
- زر جعله الافتراضي.

#### مزودو الصور والفيديو

الحد الأدنى المقترح:

| المزود | الاستخدام | نوع الاعتماد | fallback |
|---|---|---|---|
| Pexels | صور وفيديو Stock | API key | Pixabay ثم المصادر المجانية |
| Pixabay | صور وفيديو Stock | API key | Openverse وWikimedia |
| Openverse | صور مجانية | دون مفتاح غالبًا | Wikimedia |
| Wikimedia | صور مجانية | دون مفتاح غالبًا | placeholder محلي |
| OpenAI Images | صور مولدة بالذكاء الاصطناعي | API key | Stock media |
| مزود OpenAI-compatible للصور | صور مولدة | API key أو دون مفتاح محليًا | Stock media |

لا يكفي اختيار مزود الصور. يجب أن يحدد المستخدم أيضًا سياسة الاستخدام:

- `stock-first`: يبدأ بالمصادر المجانية ثم ينتقل إلى التوليد.
- `ai-first`: يحاول توليد صورة لكل مشهد ثم يستخدم Stock عند الفشل.
- `local-only`: يستخدم الملفات الموجودة في `input` فقط.
- `free-only`: يمنع أي طلب مدفوع.

#### مزودو الصوت

- Edge-TTS: افتراضي ومجاني ولا يحتاج مفتاحًا.
- ElevenLabs: صوت سحابي بجودة أعلى، ويحتاج مفتاحًا مشفرًا.
- Kokoro أو OpenAI-compatible المحلي: تشغيل محلي عند توفر الخادم.
- XTTS أو Voicebox: مزودات محلية اختيارية.
- صوت المستخدم: ملف صوتي يرفع إلى مجلد الإدخال ولا يرسل إلى مزود خارجي تلقائيًا.

لكل مزود صوت تحفظ أيضًا:

- `voiceId`.
- اللغة واللهجة.
- السرعة والنبرة.
- أسلوب الأداء إن كان المزود يدعمه.
- هل يسمح باستخدامه في المعاينة فقط أو في الإنتاج.

#### الموسيقى والمؤثرات الصوتية

قسم مستقل يضم:

- الملفات المحلية في `input/bgm` و`input/sfx`.
- مزودات الموسيقى الحالية في `src/music-system/providers`.
- Free SFX من `src/lib/free-sfx`.
- مزود SFX خارجي اختياري إذا أضيف لاحقًا.
- مستوى الصوت، التطبيع، التكرار، وتجنب تغطية التعليق الصوتي.

## نموذج قاعدة البيانات

يُنصح باستخدام SQLite في الملف التالي:

```text
workspace/catalog/videoai.sqlite
```

ويجب أن تُنفذ الهجرة الأولى مع نسخة احتياطية من ملفات JSON الحالية. لا تُحذف ملفات JSON قبل نجاح الهجرة والتحقق منها.

### الجداول الأساسية

```sql
CREATE TABLE provider_profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  base_url TEXT,
  model TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  is_default INTEGER NOT NULL DEFAULT 0,
  capabilities_json TEXT NOT NULL DEFAULT '[]',
  settings_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'unknown',
  last_tested_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE provider_credentials (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  credential_kind TEXT NOT NULL,
  encrypted_value TEXT NOT NULL,
  key_hint TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY(provider_id) REFERENCES provider_profiles(id) ON DELETE CASCADE
);

CREATE TABLE provider_routes (
  id TEXT PRIMARY KEY,
  profile_id TEXT NOT NULL,
  capability TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  enabled INTEGER NOT NULL DEFAULT 1,
  fallback_profile_id TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY(profile_id) REFERENCES provider_profiles(id),
  FOREIGN KEY(fallback_profile_id) REFERENCES provider_profiles(id)
);

CREATE TABLE job_provider_snapshots (
  job_id TEXT PRIMARY KEY,
  image_provider_id TEXT,
  image_policy TEXT NOT NULL DEFAULT 'free-first',
  tts_provider_id TEXT,
  tts_voice_id TEXT,
  music_provider_id TEXT,
  sfx_provider_id TEXT,
  settings_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE provider_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT,
  provider_id TEXT NOT NULL,
  capability TEXT NOT NULL,
  scene_index INTEGER,
  status TEXT NOT NULL,
  latency_ms INTEGER,
  error_code TEXT,
  created_at TEXT NOT NULL
);
```

### لماذا تحفظ لقطة مع المهمة؟

لو غيّر المستخدم مزود الصور غدًا، يجب أن تبقى المهمة القديمة قابلة لإعادة المحاولة بنفس المزود والإعدادات التي بدأت بها. لذلك تحفظ المهمة نسخة من الاختيار، ولا تعتمد على الإعداد الافتراضي الحالي وقت إعادة التشغيل.

### مفتاح التشفير

يستمر استخدام `AI_PROVIDER_ENCRYPTION_KEY` أو اسم موحد جديد مثل `CREDENTIAL_ENCRYPTION_KEY`. يجب تثبيت الاسم في إعدادات المشروع وعدم تغييره من غير migration.

- المفتاح الرئيسي لا يدخل قاعدة البيانات.
- قيمة API key لا تدخل السجل أو SSE أو استجابة API.
- واجهة المتصفح تستقبل `hasApiKey` و`apiKeyHint` فقط.
- اختبار المزود ينفذ في الخادم.
- الحذف يزيل القيمة المشفرة والتلميح.

## ربط المزودين بمسار إنشاء الصور

### طبقة موحدة

تنشأ خدمة جديدة:

```text
src/services/media-provider-router.ts
```

وتستخدم واجهة موحدة:

```ts
export type ImageRequest = {
  prompt: string;
  keywords: string[];
  orientation: 'portrait' | 'landscape';
  sceneIndex: number;
  policy: 'free-only' | 'free-first' | 'ai-first' | 'local-only';
};

export type ImageProviderResult = {
  type: 'image' | 'video';
  url?: string;
  localPath?: string;
  providerId: string;
  source: 'generated' | 'stock' | 'local' | 'fallback';
  attribution?: string;
};
```

### مسار اختيار صورة لكل مشهد

1. يبني AI Director وصف المشهد والكلمات المفتاحية.
2. يقرأ `job_provider_snapshots`.
3. يطبق سياسة الصورة للمهمة.
4. يجرب المزود الأول.
5. ينزل الملف إلى مساحة المهمة ويحسب fingerprint.
6. يتحقق من النوع والحجم و`ffprobe` للفيديو.
7. يسجل نجاح أو فشل المزود في `provider_usage`.
8. ينتقل إلى fallback عند الفشل.
9. يرسل تحديث SSE مثل:

```text
media: scene 2/4 ready via pexels
media: scene 3/4 fallback to openverse
```

### ربط OpenAI أو المزود المولد

يُعاد استخدام `src/lib/gen-image.ts` عبر Adapter بدل استدعائه مباشرة من `video-generator.ts`. لا يعمل توليد الصور إلا إذا:

- كانت قدرة `image-generation` معلنة للمزود.
- كان الاعتماد محفوظًا.
- كانت سياسة المهمة تسمح بالتوليد.
- لم يتجاوز المستخدم حد الميزانية أو عدد المحاولات.

عند غياب المفتاح أو فشل المولد، يعود المسار إلى Stock أو placeholder محلي ولا يفشل الفيديو كله بسبب مشهد واحد.

## ربط ElevenLabs بمسار الصوت الرئيسي

تُضاف حقول إلى طلب المهمة:

```ts
voiceProviderId?: string;
voiceId?: string;
voiceFallbackPolicy?: 'edge-tts' | 'local' | 'silent';
voiceStability?: number;
voiceSimilarity?: number;
voiceStyle?: number;
```

### المسار المقترح

1. يقرأ `job_provider_snapshots.tts_provider_id`.
2. يطلب مفتاح ElevenLabs من `secureCredentialRepository` داخل الخادم.
3. ينفذ `elevenlabs.synthesize` لكل مشهد.
4. يحفظ MP3 في مساحة المهمة الخاصة.
5. يستخرج المدة ويولد caption segments إن كانت متاحة.
6. يسجل الاستخدام والزمن والخطأ.
7. يستخدم Edge-TTS أو مزودًا محليًا عند الفشل حسب سياسة المهمة.

يجب أن يستمر `Edge-TTS` كخيار افتراضي للمستخدم الذي لا يملك مفتاحًا. يجب ألا تتوقف المهمة بسبب عدم توفر ElevenLabs إذا كانت سياسة fallback تسمح ببديل.

### منع تسريب المفتاح

- لا يظهر المفتاح في صفحة المهمة.
- لا يظهر في `job.errorDetails`.
- لا يمر إلى المتصفح.
- لا يدخل prompt أو metadata.
- لا يسجل في logs حتى عند فشل طلب ElevenLabs.

## إضافة المؤثرات الصوتية SFX

المؤثرات الصوتية يجب أن تكون قناة مستقلة عن التعليق والموسيقى:

```text
A1: voiceover
A2: background music
A3: sound effects
```

المشروع يملك أجزاء جاهزة لهذا المسار في `src/agentic/operations/sfx.ts` و`src/agentic/media/sfx-selector.ts` ومرحلة المزج في `src/agentic/orchestrator/render.ts`. المطلوب هو نقل هذا السلوك إلى طلب المهمة الرئيسي، بدل بقائه محصورًا في agentic pipeline.

### نموذج إعداد SFX للمهمة

```ts
sfx: {
  enabled: boolean;
  providerId?: string;
  mode: 'auto' | 'manual' | 'off';
  onSceneCut: boolean;
  byScene?: Record<number, string>;
  volume: number;
  duckVoiceByDb: number;
}
```

### كيف تختار المؤثرات؟

- `manual`: يحدد المستخدم استعلامًا لكل مشهد، مثل `magic sparkle` أو `door knock`.
- `auto`: يحلل AI Director وصف المشهد ويقترح مؤثرًا مناسبًا.
- `onSceneCut`: يضيف whoosh أو transition عند انتقال المشاهد.
- `off`: لا ينزل مؤثرات ولا ينشئ قناة A3.

### مراحل تنفيذ SFX

1. يحدد المخطط المؤثرات المطلوبة.
2. يبحث `sfx-selector` في مكتبة محلية أو مصدر مجاني.
3. ينزل الملف إلى `workspace/jobs/<jobId>/audio/sfx/`.
4. يطبع الصوت إلى صيغة موحدة مثل WAV أو MP3.
5. يقص أو يكرر المؤثر حتى طول المقطع المطلوب.
6. يضعه عند بداية المشهد أو نقطة الانتقال.
7. يطبق ducking على الموسيقى، وليس على التعليق إلا عند الحاجة.
8. يمزج A1 وA2 وA3 بواسطة FFmpeg.
9. يتحقق من أن الناتج يحوي قناة صوت صالحة.

### واجهة المستخدم

في صفحة إنشاء الفيديو:

- مفتاح تشغيل المؤثرات.
- اختيار `auto` أو `manual`.
- مستوى المؤثرات.
- خيار مؤثر عند الانتقال.
- قائمة مؤثر لكل مشهد داخل محرر المشاهد.
- زر معاينة المؤثر قبل الرندر.

في لوحة المهمة:

- مرحلة `audio` تعرض عدد ملفات التعليق والموسيقى وSFX.
- بطاقة لكل مشهد تعرض `voice`, `music`, `sfx`.
- عرض خطأ تنزيل المؤثر مع fallback واضح.

## شكل API المقترح

### المزودون

```text
GET    /api/providers
POST   /api/providers
PATCH  /api/providers/:id
DELETE /api/providers/:id
POST   /api/providers/:id/test
GET    /api/providers/:id/models
PUT    /api/providers/:id/credential
DELETE /api/providers/:id/credential
```

تستبدل هذه المسارات تدريجيًا المسارات القديمة أو تعمل كطبقة توافق لها.

### ملفات تعريف الوسائط

```text
GET   /api/provider-routes
PATCH /api/provider-routes/:capability
```

القيم المحتملة لـ`capability`:

```text
planning
image-generation
stock-image
stock-video
tts
music
sfx
verification
```

### المهمة

يضاف إلى طلب إنشاء الفيديو:

```json
{
  "providerProfileId": "profile_default_short_video",
  "imagePolicy": "free-first",
  "imageProviderId": "provider-pexels",
  "voiceProviderId": "provider-elevenlabs",
  "voiceId": "arabic-voice-id",
  "sfx": {
    "enabled": true,
    "mode": "auto",
    "onSceneCut": true,
    "volume": 0.45,
    "duckVoiceByDb": 0
  }
}
```

لا يحوي الطلب المفتاح نفسه. المفتاح يبقى في قاعدة بيانات الخادم.

## التحديثات المطلوبة في الواجهة

### الصفحة المستقلة

تنقسم الصفحة إلى تبويبات:

1. المزودون.
2. التوجيه الافتراضي.
3. الأصوات.
4. الموسيقى والمؤثرات.
5. حدود الاستخدام.
6. سجل الاختبارات والأخطاء.

### صفحة إنشاء الفيديو

تحتوي على:

- اختيار ملف تعريف جاهز، مثل `مجاني` أو `جودة عالية` أو `محلي بالكامل`.
- اختيار مزود الصور.
- اختيار مزود الصوت وصوت ElevenLabs.
- تشغيل SFX.
- سياسة fallback.
- مؤشر يوضح إن كان المزود يحتاج مفتاحًا.

تستمر الصفحة في عدم عرض أي قيمة سرية. تعرض فقط اسم المزود، حالته، وآخر أربعة أحرف من المفتاح إن كان ذلك مسموحًا.

## الأدوات الناقصة المقترحة

### قاعدة البيانات والهجرة

المشروع يحتاج طبقة SQLite ومهاجرات ونسخ احتياطية. يفضل اختيار مكتبة واحدة فقط وعدم خلط JSON وSQLite في المسار الجديد.

### مدير الملفات والـartifacts

يحتاج المشروع إلى سجل artifacts موحد لكل مهمة:

- الصورة أو الفيديو لكل مشهد.
- ملف الصوت لكل مشهد.
- ملف SFX.
- ملف الموسيقى.
- captions.
- final MP4.
- تقرير الفحص.

كل artifact يحتاج `kind`, `path`, `mime`, `size`, `duration`, `providerId`, و`fingerprint`.

### سياسات التكلفة والحصص

قبل ربط مزودات مدفوعة يجب إضافة:

- حد أقصى للمشاهد المولدة.
- حد أقصى لمحاولات retry.
- حد زمني لكل طلب.
- حد استخدام يومي اختياري.
- إيقاف تلقائي عند تكرار فشل المزود.

### نظام health checks

يوجد فحص جزئي للمزودين. المطلوب فحص موحد يعيد:

- زمن الاستجابة.
- النموذج المتاح.
- القدرات.
- رسالة الخطأ المصنفة.
- وقت آخر نجاح.

### الاعتمادات والـOAuth

المفاتيح النصية تكفي حاليًا. مزودات مستقبلية مثل YouTube أو Google قد تحتاج OAuth وتخزين refresh token مشفرًا مع تدوير وإلغاء صلاحية.

### مراقبة الرندر

ينبغي تسجيل:

- زمن كل مرحلة.
- زمن كل مشهد.
- حجم الملف.
- مدة الصوت.
- مدة الفيديو.
- استهلاك الذاكرة.
- سبب fallback.

### أدوات الوسائط

يجب التحقق من توفر هذه الأدوات في Termux قبل تشغيل المهمة:

```text
ffmpeg
ffprobe
curl
python3
Edge-TTS أو مزود TTS محلي حسب الإعداد
```

ويفضل إضافة أمر:

```bash
npm run doctor
```

يعرض حالة الأدوات والمفاتيح دون طباعة القيم السرية.

## خطة التنفيذ على مراحل

### المرحلة 1: صفحة المزودين والطبقة الموحدة

- نقل الواجهة إلى `/providers`.
- توحيد DTOs للمزودين.
- إضافة `MediaProviderRouter`.
- الحفاظ على المسارات القديمة.
- إضافة اختبارات create/update/delete/test.

**معيار القبول:** يمكن إضافة مزود، اختباره، تعيينه افتراضيًا، وإخفاء مفتاحه بالكامل من المتصفح.

### المرحلة 2: SQLite والهجرة

- إنشاء مخطط SQLite.
- ترحيل المزودين والاعتمادات من JSON.
- إضافة backup وrollback.
- إضافة اختبارات إعادة التشغيل.

**معيار القبول:** تعود كل المزودين بعد إعادة تشغيل الخادم، ولا تضيع المفاتيح المشفرة.

### المرحلة 3: اختيار مزود الصور

- إضافة `imagePolicy` و`imageProviderId` إلى الطلب.
- ربط Pexels وPixabay وOpenverse وWikimedia عبر router.
- إضافة AI image adapter.
- تسجيل fallback وartifact لكل مشهد.

**معيار القبول:** يفشل مزود واحد دون فشل المهمة إذا كان fallback متاحًا.

### المرحلة 4: ElevenLabs في المسار الأساسي

- إضافة اختيار مزود الصوت وصوت ElevenLabs.
- استدعاء مدير TTS من `generateVideo`.
- استخراج المدة وcaptions.
- fallback إلى Edge-TTS.

**معيار القبول:** مهمة واحدة تستخدم ElevenLabs، ومهمة أخرى تعمل بلا مفتاح باستخدام Edge-TTS.

### المرحلة 5: SFX والمكساج

- إضافة إعدادات SFX إلى عقد المهمة.
- ربط `sfx-selector` و`resolveSfx`.
- بناء قناة A3.
- مزج الصوت مع ducking.
- إضافة اختبار FFmpeg للصوت بدون موسيقى وبوجود SFX فقط.

**معيار القبول:** ينتج الفيديو صوت التعليق والموسيقى والمؤثرات دون clipping أو فقدان قناة الصوت.

### المرحلة 6: لوحة الاستخدام والفحص

- عرض المزود المستخدم لكل artifact.
- عرض أسباب fallback.
- عرض تكلفة أو عدد الطلبات.
- إضافة تقرير جودة نهائي.

**معيار القبول:** يمكن تتبع كل ملف من المشهد إلى المزود والمرحلة التي أنتجته.

## الاختبارات المطلوبة

- اختبارات schema للطلبات الجديدة.
- اختبارات تشفير وعدم تسريب المفاتيح.
- اختبارات migration من JSON إلى SQLite.
- اختبارات health check لكل نوع مزود.
- اختبارات fallback عند `401`, `429`, timeout, وDNS failure.
- اختبار أن ElevenLabs لا يكشف المفتاح في السجل.
- اختبار Edge-TTS عند غياب ElevenLabs.
- اختبار SFX عند غياب الموسيقى والصوت.
- اختبار artifact fingerprint وإعادة استخدام الملف الصحيح.
- اختبار SSE لرسائل `planning`, `media`, `audio`, `sfx`, `render`, و`verification`.
- اختبار واجهة الهاتف وصفحة المزودين.
- اختبار تكامل كامل لمهمة قصيرة من 2 إلى 4 مشاهد.

## المخاطر وقرارات الحماية

- لا ينبغي جعل AI image generation شرطًا لنجاح المهمة. Stock أو placeholder يجب أن يبقى fallback.
- لا ينبغي جعل ElevenLabs شرطًا لنجاح الصوت. Edge-TTS أو الصوت المحلي بديلان واضحان.
- لا ينبغي حفظ أي مفتاح في JSON غير مشفر بعد الانتقال إلى SQLite.
- يجب عدم إرسال قيمة المفتاح إلى واجهة المهمة أو المتصفح.
- يجب منع التزامن غير المحدود مع مزودات الصور والصوت.
- يجب تنفيذ retry مع backoff، لكن بعدد محدود.
- يجب احترام نسب ومصادر الصور والموسيقى والمؤثرات عند الحاجة.
- يجب جعل المعاينة والـartifacts قابلة للتنظيف حتى لا يمتلئ تخزين الهاتف.

## النتيجة المستهدفة

بعد تنفيذ الخطة، يختار المستخدم ملف تعريف واحدًا في صفحة إنشاء الفيديو. يحدد الملف مزود الصور ومزود الصوت والموسيقى والمؤثرات وسياسات fallback. تنشئ الخدمة لقطة للإعدادات، ثم تنفذ المهمة عبر router موحد. تظهر في لوحة المهمة كل مرحلة ومزود وملف ناتج، بينما تبقى المفاتيح داخل الخادم ومشفرة طوال دورة الحياة.
