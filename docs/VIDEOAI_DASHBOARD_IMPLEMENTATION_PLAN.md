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
