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
