# VideoAI 5.0.0 — معمارية الرندر الموحدة

## القرار

يبقى Remotion وFFmpeg معاً. تُضاف طبقة `Renderer` مشتركة تفصل اختيار المحرك عن دورة المهمة، وتستخدم `JobStorageResolver` نفسه. لا يُحذف `src/render.ts` ولا `src/agentic/orchestrator/render.ts`.

## الفروق الحالية

| البعد | Remotion/Legacy | Agentic/FFmpeg |
|---|---|---|
| الدخول | `POST /generate-video` و`POST /api/jobs` | `/api/agentic/run` وCLI/MCP |
| التخطيط | `src/video-generator.ts` | `src/agentic/orchestrator/pipeline.ts` |
| الصوت | مراحل legacy | `src/agentic/media/tts.ts` |
| الرندر | `src/render.ts` | `src/agentic/orchestrator/render.ts` |
| مساحة العمل | `workspace/<publicId>` و`output/<publicId>` | `workspace/jobs/<jobId>` |
| الحالة | `jobs.json` | `job.json` وسجل داخلي |
| الواجهة | صفحة `/jobs/:jobId` | لا واجهة لوحة |
| Termux | الشيمي يعطل Remotion | FFmpeg هو المسار المناسب |

الاختلاف ليس في ملف MP4 فقط. الاختلاف يشمل نموذج المشهد، التوقيت، التحقق، ومعرفات التخزين.

## العقود المشتركة

```ts
interface RenderContext {
    jobId: string;
    publicId: string;
    storage: ResolvedJobStorage;
    scenes: SceneManifest;
    assets: AssetRef[];
    audio?: AudioTrackRef;
    options: RenderOptions;
    signal?: AbortSignal;
}

interface Renderer {
    readonly kind: 'remotion' | 'ffmpeg';
    canRun(context: RenderContext): Promise<CapabilityResult>;
    render(context: RenderContext): Promise<RenderResult>;
    renderScene(context: SceneRenderContext): Promise<SceneRenderResult>;
    validate(output: RenderOutput): Promise<ValidationResult>;
    cancel(jobId: string): Promise<void>;
}
```

يجب أن يصف `SceneManifest` لكل مشهد:

```text
sceneId, order, scriptText, durationSec, visualRef,
voiceRef, assetVersion, timingVersion, status
```

## اختيار المحرك

`RendererSelector` يقرأ قدرات النظام قبل بدء المهمة:

1. إذا كان Termux أو `REMOTION_DISABLED_ON_TERMUX` مفعلاً، يختار FFmpeg.
2. إذا كان Windows وتتوفر متطلبات Remotion، يمكن اختيار Remotion.
3. إذا طلب المستخدم محركاً محدداً، يتحقق من capability ويرجع خطأ واضحاً عند عدم توفره.
4. إذا فشل capability check قبل التنفيذ، لا تُنشأ مهمة رندر غير قابلة للعمل.

ينبغي ربط ذلك بـ`src/lib/ffmpeg.ts` و`src/lib/ffprobe-static-shim.cjs`، مع استخدام resolver واحد بدلاً من فحص PATH مستقل داخل health وcompose.

## Remotion adapter

`RemotionRenderer` يغلف:

- bundling وcomposition في `src/render.ts`.
- إخراج المقاطع ودمجها.
- اكتشاف ملف MP4 النهائي.
- الإلغاء عبر process handle.
- التحقق عبر `ffprobe`.

لا يغير الـadapter منطق `video-generator.ts` في الإصدار الأول. وظيفته تحويل `SceneManifest` إلى الشكل الذي يتوقعه Remotion.

## FFmpeg adapter

`FfmpegRenderer` يغلف `src/agentic/orchestrator/render.ts`، ويضيف:

- إخراجاً إلى `ResolvedJobStorage.renderDir`.
- سجل أوامر لا يحتوي مفاتيح سرية.
- checkpoint بعد كل مشهد أو مجموعة مشاهد.
- `ffprobe` للتحقق من المدة والصوت والأبعاد.
- إلغاء تعاوني مع قتل process عند الحاجة.

يجب أن يبقى المسار الوكيلي قابلاً للعمل مستقلاً. التغيير المطلوب هو جعله Renderer قابلاً للاستدعاء من Job Manager والواجهة.

## رندر المشهد منفرداً

الواجهة الجديدة لا تعيد رندر كل الفيديو عند تعديل مشهد واحد. التدفق:

```text
update scene
  → increment scene version
  → resolve asset/voice/script fingerprints
  → renderScene
  → validate scene output
  → save scene artifact + manifest
  → mark neighboring scenes reusable
  → compose final video from valid scene artifacts
```

ملف كل مشهد يجب أن يحمل بصمة:

```text
sceneId, sceneVersion, assetFingerprint,
voiceFingerprint, scriptFingerprint, rendererKind,
outputPath, duration, validatedAt
```

إذا تغير النص أو الصوت أو الأصل، يعاد المشهد. إذا لم تتغير البصمات، يعاد استخدام المخرج. تغيير الترتيب قد يتطلب إعادة تركيب فقط، لا إعادة رندر المشاهد.

## التوقيت

مصدر الحقيقة هو `durationSec` في `SceneManifest`. يجب ألا يحسب Remotion وFFmpeg المدة بطريقتين متناقضتين. كل adapter يستقبل مدة صريحة، ويرجع مدة فعلية من `ffprobe`.

عند وجود فرق يتجاوز tolerance محدداً، تفشل مرحلة `validate` وتكتب سبباً قابلاً للعرض في Job Monitor.

## ملفات الإخراج

المسارات لا تُنشأ من `jobId` مباشرة. يستخدم كل محرك:

- `scene-data.json` عبر resolver.
- `render/scenes/<sceneId>-<version>.*` للمخرجات المرحلية.
- `render/final.mp4` للمخرج الداخلي.
- `output/<publicId>/*.mp4` للمخرج العام القديم والمتوافق.

لا تُنقل الملفات القديمة. عند اعتماد مسار جديد، يكتب `manifest` مرجعاً للمكانين إذا احتاجت صفحات المشاهدة القديمة ذلك.

## الأخطاء

كل خطأ يحدد:

```text
renderer, phase, sceneId?, command?, exitCode?, stderr?, retryable
```

أخطاء capability أو binary غير موجودة غير قابلة لإعادة المحاولة قبل تغيير البيئة. أخطاء الشبكة أو تنزيل أصل يمكن إعادة محاولتها. خطأ ملف MP4 ناقص يعيد مرحلة الرندر بعد تنظيف مخرجها المؤقت.

## Termux وWindows

### Termux

- FFmpeg هو renderer الافتراضي.
- يمنع استدعاء Remotion مبكراً برسالة capability واضحة.
- يعتمد resolver على `FFMPEG_BIN`, `FFPROBE_BIN`, و`$PREFIX/bin`.
- يظل `MAX_CONCURRENT_JOBS=1` ما لم يثبت القياس غير ذلك.

### Windows

- يدعم `taskkill /F /T` للإلغاء القسري عند الحاجة.
- يتحقق من مسارات `C:\` قبل تمريرها إلى POSIX helpers.
- يفحص fonts و`drawtext` في capability check.
- يختبر Electron مع server manager وuserData الحقيقيين.

## اختبارات القبول

- اختيار FFmpeg تلقائياً على Termux وعدم تحميل Remotion.
- اختيار Remotion على Windows عند توفره.
- render contract واحد يعيد مخرجاً قابلاً للقراءة من كلا المحركين.
- فشل واضح عند غياب ffmpeg أو ffprobe.
- رندر مشهد واحد مع إعادة استخدام مشهد غير متغير.
- إعادة تركيب الفيديو بعد reorder من دون رندر كل المشاهد.
- إلغاء process وتسجيل exit reason.
- تحقق مدة وصوت وأبعاد MP4 عبر ffprobe.
