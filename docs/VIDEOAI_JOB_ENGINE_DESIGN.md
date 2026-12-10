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
