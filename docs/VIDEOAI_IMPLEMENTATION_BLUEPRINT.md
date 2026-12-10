# VideoAI 5.0.0 — مخطط تثبيت خط الإنتاج ولوحة التحكم

**المستودع:** `ntallly85-bit/Videoai`  
**الفرع والالتزام:** `main` عند `2ad6d2d`  
**نوع الوثيقة:** تصميم تنفيذي، بلا تعديل كود

## القرار التنفيذي

يجب تثبيت مسار المهام والتخزين أولاً، ثم توحيد واجهة الرندر، ثم إصلاح زر بدء التوليد ومسار Termux، وبعد ذلك بناء صفحات لوحة التحكم فوق عقود API مستقرة. لا يُنصح بإعادة بناء المشروع كـSPA أو حذف Remotion أو المسار الوكيلي.

المشكلة الحالية ليست غياب محرك واحد. المشروع يملك خطاً قديماً يعتمد Remotion وخطاً وكيلياً يعتمد FFmpeg، لكنهما لا يشتركان في هوية المهمة ومساحة التخزين وواجهة الحالة. لذلك تُنفذ الخطة على شكل طبقات توافقية، مع إبقاء المخرجات القديمة قابلة للقراءة.

## نطاق العمل والأدلة

| المجال | الدليل الفعلي | النتيجة |
|---|---|---|
| زر البدء | `src/views/home/components/workspace.component.ts:249` و`src/views/home/scripts/form.ts:5` | الزر `type="button"` بلا مستمع؛ `BROKEN` |
| إنشاء المهمة | `src/app.ts`، `src/adapters/http/jobs-controller.ts`، `src/application/pipeline-app.service.ts` | المسار موجود لكنه غير مغطى باختبار HTTP كامل |
| التخزين | `src/infrastructure/persistence/job-store.ts` | JSON ذري، والطابور في الذاكرة |
| الرندر | `src/render.ts` و`src/agentic/orchestrator/render.ts` | محركان بمساحتين وعقود مختلفة |
| Termux | `src/lib/remotion-bundler-shim.cjs` و`docs/development/ANDROID_TERMUX.md` | Remotion معطل؛ يلزم FFmpeg fallback للمسار الذي تستخدمه اللوحة |
| Windows | `electron/*`، `src/lib/ffmpeg.ts`، اختبارات win32 | فروع منصة موجودة، لكن الاختبار الفعلي على Windows غير منفذ |
| الاختبارات | `api-routes.test.ts` ومخرجات التشغيل | تسجيل مسارات أكثر من اختبار سلوك دورة الحياة |

## سلسلة زر Start Rendering

### السلسلة الحالية

```text
زر #generate-start-btn
  └─ type="button" ولا يوجد click listener
      └─ لا يحدث submit عند النقر
          └─ لا POST /generate-video
              └─ لا createAndRunJob
```

الضغط على Enter داخل النموذج قد يطلق submit ويصل إلى `form.ts`، لذلك المسار الخلفي ليس غائباً بالكامل. هذا السلوك غير متوقع للمستخدم ولا يثبت أن زر الواجهة يعمل.

### السلسلة المتوقعة بعد الإصلاح

```text
click #generate-start-btn
  → submit #generate-form
  → form.ts يمنع الإرسال الافتراضي
  → POST /generate-video
  → startJobController
  → pipelineAppService.createJob
  → jobService.createAndRunJob
  → JobStore.save + PersistentQueue.enqueue
  → Plan → Acquire → Verify → Voice → Compose → Render → Export
  → jobs.json + output/<publicId>
  → redirect /jobs/:publicId
  → polling أو أحداث تقدم
```

### الملفات المرشحة للتعديل

1. `src/views/home/components/workspace.component.ts`: جعل الزر `type="submit"` أو ربطه صراحةً بـ`form.requestSubmit()`.
2. `src/views/home/scripts/form.ts`: توحيد حالة الزر، منع النقر المكرر، ومعالجة أخطاء HTTP.
3. `src/app.ts` و`src/adapters/http/jobs-controller.ts`: تثبيت عقد الاستجابة، وإرجاع معرف العرض العام بوضوح.
4. `src/application/pipeline-app.service.ts`: تمرير معرف المهمة إلى مدير المهام الموحد.
5. `src/services/job.service.ts`: نقل التنفيذ إلى Job Manager دون كسر دوال التوافق الحالية.
6. اختبار جديد لـHTTP يغطي النقر المنطقي عبر `POST /generate-video` حتى ظهور المهمة في التخزين.

## توحيد التخزين دون نقل الملفات

### المشكلة

المسار القديم يستخدم غالباً:

- `workspace/cache/jobs.json` للحالة.
- `output/<publicId>/scene-data.json` وملفات MP4.
- `workspace/<publicId>/videos|audio|visuals` للأصول المرحلية.
- `public/staging/<publicId>` أو مسارات staging المكافئة.

المسار الوكيلي يستخدم:

- `workspace/jobs/<jobId>/job.json`.
- `workspace/jobs/<jobId>/scene-data.json`.
- `workspace/jobs/<jobId>/render` للمخرجات.

كما أن `editor-controller` يبني أحياناً `output/<jobId>`، مع أن `jobId` ليس بالضرورة `publicId`. هذا سبب مباشر لفشل `critique` و`revise` و`restitch` على المهام العادية.

### التصميم المقترح

إضافة مفهوم منطقي مركزي باسم `JobStorageResolver` في طبقة البنية التحتية. لا ينقل الملفات؛ بل يكتشف الشكل القديم ويعيد مساراته المعيارية.

```ts
interface JobStorageResolver {
    resolve(jobRef: string): Promise<ResolvedJobStorage>;
    resolveForCreate(input: CreateJobStorageInput): Promise<ResolvedJobStorage>;
    exists(jobRef: string): Promise<boolean>;
}

interface ResolvedJobStorage {
    jobId: string;
    publicId: string;
    metadataFile: string;
    sceneDataFile: string;
    workspaceDir: string;
    outputDir: string;
    renderDir: string;
    compatibility: 'legacy' | 'agentic' | 'unified';
}
```

ترتيب الاكتشاف:

1. قراءة سجل المهمة من `jobs.json` وربط `jobId` بـ`publicId`.
2. فحص `workspace/jobs/<jobId>/job.json` للمسار الوكيلي.
3. فحص `output/<publicId>/scene-data.json` للمسار القديم.
4. رفض أي مسار لا يمر عبر `local-filesystem` و`path-safety`.

كل من `editor-controller` و`scene-editor` و`media-app.service` و`file-routes` يجب أن يطلب المسار من المحلل، لا أن يبنيه محلياً.

## مدير المهام المستمر

### الحالة المستهدفة

الحالة الدائمة يجب أن تحتوي على:

```text
id, publicId, renderer, phase, status, progress,
checkpoint, retryCount, cancelRequested, timestamps,
error, errorDetails, inputFingerprint, sceneManifestVersion
```

الحالات الأساسية:

```text
pending → processing → awaiting_review → processing → completed
pending → cancelled
processing → cancelling → cancelled
processing → failed → pending (retry)
```

لا يجوز تحويل مهمة `processing` إلى `failed` لمجرد إعادة تشغيل الخادم. يجب تحويلها إلى `recoverable` أو إعادة وضعها في الطابور من آخر checkpoint، حسب قابلية المرحلة للاستئناف.

### مكونات التنفيذ

- `PersistentQueue`: يسجل `queued`, `leasedAt`, `attempt`, و`workerId` في التخزين.
- `JobStateMachine`: يتحقق من الانتقالات ويرفض الانتقال غير القانوني.
- `CheckpointStore`: يحفظ آخر مرحلة ومخرجاتها القابلة للتحقق.
- `ProgressEventBus`: يبدأ مؤقتاً بأحداث داخلية مع polling متوافق، ثم يضيف SSE.
- `JobErrorStore`: يحفظ رسالة مختصرة و`stderr/stdout/stack` مع حجم محدود.
- `RecoveryCoordinator`: يفحص الملفات ويعيد المهام القابلة للاستئناف عند الإقلاع.

### JSON أم SQLite؟

المرحلة الأولى تبقى على JSON لأن المشروع يستخدمه فعلياً، ولأن SQLite يضيف اعتماداً وتشغيلاً جديداً في Termux وWindows. يجب تحسين JSON بإقفال كتابة، schema version، سجل أحداث محدود، وعمليات تحديث ذرية.

يُعاد تقييم SQLite فقط إذا احتاجت اللوحة إلى بحث متزامن، تاريخ طويل للأحداث، أو عدة عمال متوازين. لا تُدخل SQLite ضمن إصلاح زر البدء أو توحيد المسارات.

## توحيد خطي الإنتاج

يُعرّف التطبيق عقداً واحداً للرندر:

```ts
interface Renderer {
    readonly kind: 'remotion' | 'ffmpeg';
    canRun(context: RenderContext): Promise<boolean>;
    render(context: RenderContext): Promise<RenderResult>;
    renderScene(context: SceneRenderContext): Promise<SceneRenderResult>;
    validate(output: RenderOutput): Promise<ValidationResult>;
    cancel(jobId: string): Promise<void>;
}
```

`RemotionRenderer` يغلف `src/render.ts`. و`FfmpegRenderer` يغلف `src/agentic/orchestrator/render.ts`. اختيار المحرك يتم بواسطة `RendererSelector`:

- Termux: FFmpeg افتراضياً.
- Windows: Remotion إن كان متاحاً، وإلا FFmpeg.
- بيئة غير معروفة: فحص capability قبل إنشاء مرحلة الرندر.

المحركان يشتركان في `SceneManifest`, `AssetRef`, `VoiceRef`, `RenderOptions`, و`RenderResult`. يبقى شكل الملفات القديمة مدعوماً عبر `JobStorageResolver`.

## ترتيب التنفيذ

1. عقود التخزين والحالات والاختبارات.
2. `JobStorageResolver` وربط المتحكمات به.
3. `PersistentQueue` والاستعادة والتراجع الآمن.
4. واجهة `Renderer` ومحدد المحرك.
5. إصلاح زر البدء ومسار HTTP.
6. تشغيل FFmpeg تلقائياً على Termux.
7. Scene Rendering API.
8. أحداث التقدم وRender Queue في الواجهة.
9. صفحات الوحدات المتبقية.

## بوابات القبول

- النقر على Start ينشئ مهمة مرة واحدة ويعيد رابط `/jobs/:id`.
- إعادة تشغيل الخادم لا تفقد المهمة ولا تحولها تلقائياً إلى فشل نهائي.
- مهمة قديمة بمسار `output/<publicId>` تبقى قابلة للقراءة والتعديل.
- Termux لا يستدعي Remotion في مسار اللوحة.
- كل endpoint للتحرير يستخدم `publicId` و`jobId` عبر resolver واحد.
- اختبار HTTP كامل يغطي create، status، confirm، cancel، retry، وrecovery.
- لا تظهر أزرار في الواجهة قبل وجود API واختبار قبول لها.


---

# VideoAI 5.0.0 — تصميم محرك المهام

**الحالة:** مقترح تنفيذي مرتبط بالكود الحالي  
**القيد:** لا نقل للملفات ولا حذف للمحركات

## الهدف

تحويل `src/services/job.service.ts` من طابور داخل الذاكرة إلى مدير مهام يحتفظ بالحالة والـcheckpoint والتقدم والأخطاء بعد إعادة تشغيل Node، مع إبقاء API الحالي متوافقاً.

## الوضع الحالي

`jobStore` يحتفظ بخريطة داخل الذاكرة ويكتب `workspace/cache/jobs.json` كتابة ذرية. `pendingTasks` و`activeJobs` داخل الذاكرة فقط. عند الإقلاع، تقوم `recoverInterruptedJobs` في `src/infrastructure/persistence/job-store.ts` بتحويل الحالات النشطة إلى `failed`. الإلغاء تعاوني، وإعادة المحاولة تعيد المرحلة حسب الحالة ووجود `scene-data.json`.

هذا يثبت حفظاً جزئياً للبيانات، لكنه لا يثبت استمرارية التنفيذ. إغلاق الواجهة لا يوقف المهمة ما دام الخادم حياً، أما إغلاق الخادم فيفقد الطابور ويُنهي المهمة.

## نموذج البيانات

```ts
interface PersistentJobRecord {
    id: string;
    publicId: string;
    status: JobStatus;
    phase: JobPhase;
    renderer: 'remotion' | 'ffmpeg';
    progress: number;
    checkpoint?: Checkpoint;
    retryCount: number;
    cancelRequested: boolean;
    inputFingerprint?: string;
    sceneManifestVersion?: string;
    createdAt: string;
    updatedAt: string;
    startedAt?: string;
    completedAt?: string;
    error?: string;
    errorDetails?: ErrorDetails;
}
```

المراحل:

```text
create → plan → acquire → verify → voice → compose → render → export
```

الحالة ليست هي المرحلة. `status=processing` يمكن أن تكون في `voice` أو `render`، بينما `phase` تحدد checkpoint القابل للاستئناف.

## آلة الحالات

| الحالة الحالية | الحدث | الحالة التالية | الشرط |
|---|---|---|---|
| `pending` | `start` | `processing` | وجود worker lease |
| `processing` | `review-required` | `awaiting_review` | حفظ scene manifest |
| `awaiting_review` | `confirm` | `processing` | manifest صالح |
| `processing` | `complete` | `completed` | فحص ملف التصدير |
| `processing` | `cancel` | `cancelling` | تسجيل cancel request |
| `cancelling` | `checkpoint` | `cancelled` | توقف آمن |
| `processing` | `error` | `failed` | حفظ errorDetails |
| `failed` | `retry` | `pending` | retry policy تسمح |
| `cancelled` | `retry` | `pending` | وجود مدخلات صالحة |

كل انتقال يكتب السجل قبل تنفيذ الأثر الخارجي إذا كان ذلك ممكناً. بعد الأثر الخارجي يُحفظ checkpoint جديد.

## التخزين والتوافق

يظل `workspace/cache/jobs.json` مخزن التوافق الأول. يضاف schema version إلى الملف، وتكتب التحديثات إلى ملف مؤقت ثم `rename`. يمنع مدير واحد الكتابة المتزامنة عبر queue داخل العملية.

`JobStorageResolver` في طبقة البنية التحتية يربط:

- `jobId` بمعرف `publicId`.
- `output/<publicId>` بمسار المخرجات القديم.
- `workspace/jobs/<jobId>` بمسار Agentic.
- `scene-data.json` في كلا الشكلين.

لا تبني المتحكمات المسار من `req.params.jobId` مباشرة.

## الاستعادة بعد إعادة التشغيل

عند الإقلاع:

1. قراءة سجل المهام والتحقق من schema.
2. فحص `lease` القديم ومقارنة `updatedAt` بمهلة worker.
3. لكل مهمة نشطة، تحميل checkpoint.
4. التحقق من مخرجات checkpoint بالمسار والحجم و`ffprobe` عند الحاجة.
5. إعادة المهمة إلى الطابور من المرحلة الآمنة.
6. إذا فشل التحقق، تسجيل سبب recovery ثم تحويلها إلى `failed` قابلة لإعادة المحاولة.

المراحل القابلة لإعادة التنفيذ بأمان هي `plan`, `acquire`, `verify`, `voice`, `compose`. مرحلة `render` تعاد إذا لم يثبت ملف MP4 سليم. `export` يعاد إذا كان الملف النهائي ناقصاً أو غير قابل للقراءة.

## قائمة انتظار دائمة

يُحفظ لكل عنصر:

```text
jobId, priority, enqueuedAt, attempt, leaseOwner, leaseExpiresAt
```

`MAX_CONCURRENT_JOBS` يبقى افتراضياً 1 على Termux لتقليل ضغط الذاكرة. لا يُزاد قبل وجود قياس فعلي للذاكرة ونجاح اختبارات التوازي.

## الإلغاء والاستئناف والإيقاف المؤقت

- الإلغاء لا يقتل العملية قسراً أثناء كتابة ملف؛ يضع `cancelRequested=true`.
- كل مرحلة تفحص الإشارة عند حدود آمنة.
- `pause` يحفظ checkpoint وينتظر نهاية العملية الحالية.
- `resume` يعيد العنصر إلى `pending` ويستخدم checkpoint.
- قتل عملية FFmpeg أو Remotion لا يعد نجاحاً؛ يسجل `terminationReason`.

الاستئناف ليس متاحاً للمرحلة التي لا تنتج مخرجاً قابلاً للتحقق. في هذه الحالة يعاد تشغيل المرحلة من بدايتها.

## أحداث التقدم

الحد الأدنى:

```ts
interface JobProgressEvent {
    jobId: string;
    status: JobStatus;
    phase: JobPhase;
    progress: number;
    message?: string;
    timestamp: string;
}
```

المرحلة الأولى تستخدم event bus داخلياً مع polling الحالي كل 3 ثوانٍ. المرحلة الثانية تضيف `GET /api/jobs/:id/events` عبر SSE. يبقى polling fallback للأجهزة أو الوكلاء الذين لا يدعمون SSE.

## الأخطاء والسجلات

يُحفظ:

- رسالة مفهومة للمستخدم.
- `code` ثابت للبرمجة والاختبار.
- `phase` التي وقع فيها الخطأ.
- `stack` في وضع التطوير أو سجل محلي محدود.
- `stderr/stdout` مقصوصان بحجم محدد.
- مرجع الملف أو العملية الخارجية إن وجد.

لا تعرض الواجهة stack أو مفاتيح البيئة. `GET /api/jobs/:id` يعيد error summary، بينما التفاصيل تحتاج endpoint محلي محمي أو صفحة Logs.

## واجهة التوافق

تبقى الدوال الحالية في `job.service.ts` كواجهات facade:

```text
createAndRunJob → JobManager.create
confirmJob       → JobManager.confirm
cancelJob        → JobManager.cancel
retryJob         → JobManager.retry
getJobData       → JobManager.get
```

بهذا لا تحتاج كل المتحكمات إلى تغيير دفعة واحدة.

## الاختبارات المطلوبة

1. حفظ واستعادة سجل JSON بعد انقطاع الكتابة.
2. رفض انتقال غير قانوني في آلة الحالات.
3. إنشاء مهمة ثم قراءة سجلها عبر HTTP.
4. recovery لمهمة `processing` مع checkpoint صالح.
5. recovery لمخرج ناقص وتحويل المهمة إلى `failed` مع سبب.
6. retry من `review` و`render` و`failed`.
7. إلغاء pending وإلغاء مهمة نشطة عند checkpoint.
8. عدم إنشاء مهمتين عند طلبين متزامنين لنفس idempotency key.
9. استمرار المهمة بعد إغلاق العميل.
10. اختبار SSE أو fallback polling.

## قرار JSON مقابل SQLite

يبقى JSON في الإصدار الأول. السبب هو تقليل التغيير، توافق Termux، وعدم وجود حاجة مثبتة إلى استعلامات متعددة العمال. يجب عزل واجهة `JobRepository` بحيث يمكن إضافة SQLite لاحقاً دون تغيير `JobsController` أو الواجهة.

يصبح SQLite مبرراً عند إضافة عدة workers، تاريخ أحداث كبير، بحث متعدد المعايير، أو عمليات تحرير متزامنة. عندها يجب اختباره على Android وWindows قبل اعتماده.


---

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


---

# VideoAI 5.0.0 — خطة تنفيذ لوحة التحكم

## مبدأ التصميم

تتوسع اللوحة فوق HTML/SSR الحالي بدلاً من إعادة بنائها من الصفر. يمكن استخراج JavaScript وCSS إلى وحدات صغيرة، لكن مصدر الحقيقة يبقى في API وخدمات التطبيق. لا يضاف زر أو صفحة ما لم توجد له عملية backend واختبار قبول.

## الهيكل المقترح

يبقى `src/views/layout.view.ts` shell مشتركاً، وتضاف مسارات عرض منظمة:

```text
/dashboard
/projects
/create
/jobs
/jobs/:id
/jobs/:id/scenes
/assets
/voices
/settings
/logs
```

في الإصدار الانتقالي يمكن أن تبقى `/` alias لـ`/dashboard`، و`/jobs/:id` للصفحة الحالية. لا يلزم React أو router عميل في هذه المرحلة.

## مخزون قابل لإعادة الاستخدام

- `layout.view.ts`: shell، الثيم، CSP، نقاط الاستجابة.
- `home/components/workspace.component.ts`: نموذج الإنشاء بعد إصلاح الزر.
- `home/scripts/form.ts`: submit ورفع الحالة.
- `home/scripts/browser.ts`: مستعرض الأصول.
- `job-status.view.ts`: مراقبة مهمة ومحرر المشاهد بعد تفكيكه.
- `watch.view.ts`: معاينة وتصدير الفيديو.
- `video-download.view.ts`: عمليات التنزيل.
- `api-routes.ts` وcontrollers: عقود موجودة تحتاج تغطية سلوكية.

## الوحدات السبع عشرة/الثماني عشرة

| الوحدة | الوضع الحالي | المكونات المعاد استخدامها | API والخدمات المطلوبة | التفاعل وحالات الفشل | اختبار قبول |
|---|---|---|---|---|---|
| Dashboard Overview | `MISSING` | `layout`, بطاقات library | `GET /api/overview`، `jobStore`, `health.service` | تحميل بطاقات؛ فشل health مستقل | تعرض أعداد المهام والفيديوهات وحالة الجهاز من مصدر حقيقي |
| Projects | `MISSING` | `library.component` | ProjectRepository أو طبقة فوق `jobs.json` | إنشاء/فتح/أرشفة؛ رفض اسم غير صالح | مشروع جديد يظهر ويبقى بعد restart |
| Video Creation | `PARTIAL`، والزر `BROKEN` | `workspace`, `form.ts`, `setup` | `/generate-video`, `/api/jobs`, `/api/voices` | تعطيل submit أثناء الطلب؛ أخطاء validation | النقر ينشئ مهمة مرة واحدة |
| AI Director | `PARTIAL` | AI script button | `/api/ai/generate-script`, pipeline service | timeout ومفتاح مفقود | prompt ينتج script قابل للحفظ أو خطأ مفهوم |
| Scene Editor | `PARTIAL` | `job-status.view`, `scene-editor` | scenes CRUD، `renderScene` | حفظ نسخة، معاينة، retry | تعديل مشهد يعيد إنتاجه فقط ثم يعيد التركيب |
| Asset Library | `PARTIAL` | browser modal, gallery | `/api/fs/assets`, `/api/fs/view`, resolver | مسار خارج الجذر يظهر كخطأ مفهوم | اختيار أصل وتثبيته في scene manifest |
| Character Library | `MISSING` | asset cards | CharacterRepository وAPI جديدة | empty state؛ حذف محمي | إنشاء شخصية وربطها بمشهد |
| Voice Studio | `PARTIAL` | voices script، setup | `/api/voices`، voice service | المحرك المفقود لا يكسر الصفحة كلها | معاينة صوت وحفظ VoiceRef |
| Timeline | `PARTIAL` داخل صفحة المهمة | scene cards وpolling | scene manifest، timing API | overflow على الهاتف؛ مدة غير صالحة | reorder يحفظ الترتيب ويعيد حساب المدة |
| Render Queue | `MISSING` | job status polling | `GET /api/jobs`، queue manager، SSE | queued/running/failed | ترتيب المهام يتطابق مع التخزين بعد restart |
| Job Monitor | `PARTIAL` لمهمة واحدة | `job-status.view` | `/api/jobs/:id`, events, logs summary | retry/cancel/recover | إغلاق الصفحة لا يوقف المهمة وتظهر الحالة عند العودة |
| Channel Profiles | `MISSING` | settings form pattern | ChannelProfileRepository/API | validation للمنصة؛ لا export وهمي | حفظ profile واستخدامه في Export options |
| Templates | `MISSING` | workspace presets | TemplateRepository/API | template غير صالح يمنع الإنشاء | إنشاء فيديو من template محفوظ |
| Quality Control | `PARTIAL` في agentic gates | watch وjob status | validation service، ffprobe، quality report | fail gate يمنع export | MP4 غير صالح يظل failed ولا يظهر كcompleted |
| Export Center | `PARTIAL` في download page | `watch`, `video-download` | media service، format/aspect endpoints | progress وملفات مفقودة | تنزيل MP4 وmetadata من job مكتمل |
| Device Monitor | `MISSING` | setup status card | `health.service`, ffmpeg resolver، memory/process stats | degraded لا يمنع قراءة اللوحة | يعرض FFmpeg/ffprobe/voice وذاكرة التشغيل |
| Settings | `PARTIAL` | `setup.component`, setup scripts | `/api/setup/status`, `/api/setup/env` | حماية local access وإخفاء الأسرار | حفظ الإعداد وقراءة حالة منقحة |
| Logs | `MISSING` | job error panel | JobErrorStore، endpoint محلي | pagination وحجب الأسرار | يظهر خطأ المرحلة مع trace id دون secret |

## API الأولوية الأولى

### عقود قائمة يجب تثبيتها

- `GET /api/jobs`: قائمة مع pagination وstatus filter.
- `GET /api/jobs/:jobId`: الحالة والـcheckpoint والروابط.
- `GET /api/jobs/:jobId/events`: SSE مع polling fallback.
- `POST /api/jobs`: create مع idempotency key.
- `POST /api/jobs/:jobId/confirm`.
- `POST /api/jobs/:jobId/cancel`.
- `POST /api/jobs/:jobId/retry`.
- `GET/POST/DELETE /api/jobs/:jobId/scenes/:sceneIndex`.
- `POST /api/jobs/:jobId/scenes/:sceneIndex/render`.
- `POST /api/jobs/:jobId/restitch` بعد توحيد resolver.

### عقود لاحقة

- `/api/overview`.
- `/api/projects`.
- `/api/templates`.
- `/api/characters`.
- `/api/channels`.
- `/api/logs`.
- `/api/device`.

كل endpoint جديد يحتاج controller، خدمة تطبيق، storage contract، consumer، واختبار HTTP.

## التنقل والحالة

يستبدل شريط التنقل العلوي وحده بـsidebar متجاوب على سطح المكتب وdrawer على الهاتف. يبقى الثيم في `localStorage`. حالة المهمة لا تُحفظ في DOM وحده؛ تستخدم الصفحة `JobViewModel` موحداً يستهلك API ويقبل SSE أو polling.

يجب إضافة `lang="ar"` أو اختيار لغة، و`dir="rtl"` عند العربية، واستخدام CSS properties منطقية. صفحة المهمة تحتاج breakpoints للبطاقات وشريط الإعدادات، لأن الشبكة الحالية `360px 1fr` وأعمدة الإعدادات الثابتة تسبب overflow.

## خطة التعديل المرتبطة بالملفات

| Task | Existing Files | Files to Modify | Dependencies | Risk | Tests | Acceptance Criteria |
|---|---|---|---|---|---|---|
| تثبيت Start | workspace component, form | نفس الملفين، controller contract | لا اعتماد جديد | منخفض | browser/HTTP smoke | النقر ينشئ job مرة واحدة |
| توحيد المسارات | job-store, editor-controller, scene-editor | إضافة resolver وربط controllers | لا اعتماد جديد | عالٍ | legacy + agentic fixtures | old/new jobs قابلة للقراءة |
| محرك المهام | job.service, job-store | manager, state machine, queue | JSON الحالي | عالٍ | recovery/cancel/retry | لا فقد بعد restart |
| Renderer interface | render.ts, agentic render | adapters, selector | ffmpeg/ffprobe الحاليان | عالٍ | contract tests | Termux يستخدم FFmpeg |
| Scene render | scene-editor, job view | scene renderer/controller/view | renderer interface | عالٍ | changed/unchanged scenes | يعيد المشهد ثم restitch |
| API queue | api-routes, jobs-controller | list/events/logs routes | Job Manager | متوسط | HTTP integration | queue تعرض التخزين الحقيقي |
| Overview | layout/home | dashboard view + overview service | jobs/health APIs | متوسط | SSR + endpoint | أرقام حقيقية مع empty states |
| responsive/RTL | layout, job-status | CSS/templates | لا اعتماد جديد | منخفض | Playwright أو smoke viewport | لا overflow عند 360px |
| platform adapters | ffmpeg, electron, bootstrap | platform capability services | binaries الموجودة | عالٍ | Termux/Windows CI حيث أمكن | capability واضحة قبل render |
| Logs/QC/Export | watch, download, health | services/views/routes | error store/validation | متوسط | invalid MP4/error cases | لا export لمخرج غير متحقق |

## ترتيب الاعتماديات

1. عقود `JobStorageResolver` و`JobRepository`.
2. آلة الحالة وcheckpoint والتخزين.
3. Renderer contract وcapability detection.
4. Scene render وrestitch.
5. API القائمة والأحداث والسجلات.
6. إصلاح واجهة الإنشاء والمراقبة.
7. صفحات Overview وQueue وDevice وLogs.
8. Projects/Templates/Channels/Characters.
9. تحسينات RTL وresponsive واختبارات المتصفح.

## سياسة الاختبارات

قبل قبول أي وحدة، يجب وجود:

- اختبار وحدة للخدمة.
- اختبار HTTP للمسار الحقيقي دون mock للـcontroller.
- اختبار تخزين أو fixture يثبت الملفات الناتجة.
- اختبار فشل وempty state.
- اختبار قبول للزر أو التفاعل الرئيسي.

يجب رفع التغطية من اختبار تسجيل المسارات في `api-routes.test.ts` إلى دورة كاملة: create، status، scene edit، confirm، render، export. تُشغل `typecheck` وlint، وتُعالج أخطاء parsing الحالية في شيمي ffmpeg وRemotion ضمن بوابة الجودة، من دون إخفائها بإعداد lint أوسع.

## معايير عدم إضافة وظيفة شكلية

لا يضاف رابط أو زر إذا لم يملك:

1. endpoint أو عملية خدمة حقيقية.
2. حالة تحميل وفشل ونجاح.
3. تخزيناً أو نتيجة قابلة للقراءة لاحقاً.
4. اختبار قبول.
5. صلاحية وصول مناسبة، خصوصاً نقاط الكتابة و`requireLocalAccess`.

## بوابة الإصدار

لا تعتبر لوحة التحكم جاهزة قبل إثبات:

- زر Start يعمل بالنقر.
- Termux ينفذ مسار FFmpeg من اللوحة.
- Windows يمر باختبارات process وpaths الأساسية.
- المهمة تستمر بعد إغلاق المتصفح وتستعيد حالتها بعد restart.
- التعديل يعيد رندر المشهد المتغير فقط.
- queue وlogs وquality status تأتي من backend حقيقي.
- الواجهة تعمل عند 360px وتدعم RTL.
