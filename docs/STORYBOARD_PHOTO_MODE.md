# وضع «فيديو من صورك» (Storyboard / Photo Mode)

مسار إنتاج **مستقل تماماً** عن مسار التوليد بالذكاء الاصطناعي: يبني فيديو من صور يرفعها المستخدم،
مع حركة، وانتقالات، ونصوص، وتعليق صوتي اختياري — بلا أي استدعاء لمزوّدي توليد الصور أو الفيديو.

- **الواجهة:** `/storyboard` (صفحة عربية RTL تعمل على الجوال، بدون أطر عمل).
- **الحالة:** مسار إضافي (additive). مسار التوليد الحالي (`/`, `/api/agentic/*`, الطابور) لم يتغيّر سلوكه.

---

## 1. كيف يختلف عن مسار التوليد؟

| | مسار الذكاء الاصطناعي (الحالي) | وضع «فيديو من صورك» (الجديد) |
|---|---|---|
| مصدر المشاهد | سكربت → بحث/توليد صور وفيديو | صور يرفعها المستخدم فقط |
| المزوّدات | LLM + صور + فيديو + TTS | TTS فقط (اختياري) |
| الشبكة | لازمة غالباً | غير لازمة عند استخدام محرّك صوت محلي |
| الطابور | نفسه (نفس `job.service`) | نفسه، لكن عبر `PhotoFfmpegRenderer` |
| عند فشل مولّد | fallback بين المزوّدات | لا علاقة — لا يوجد مزوّد وسائط أصلاً |

الوضع يُختار صراحةً: `mode: 'storyboard'` في خيارات المهمة، و`resolveRendererKind()` يوجّه هذه المهام
إلى مُرمِّز FFmpeg دائماً، بغض النظر عن `VIDEO_RENDERER`. مهام `mode: 'ai'` (أو بلا `mode`) تبقى كما هي.

---

## 2. تجربة المستخدم

1. اسحب الصور (أو التقطها بالكاميرا على الجوال) — تُستقبل بالترتيب.
2. اضبط إعدادات عامة: المقاس (9:16 / 16:9 / 1:1)، الجودة، المدة الافتراضية للمشهد، الانتقال الافتراضي،
   النصوص، الموسيقى الخلفية.
3. لكل صورة: مدة، حركة (Ken Burns)، انتقال، تدريج ألوان، نص على الصورة، تعليق صوتي (TTS أو ملف مسجّل).
4. «معاينة سريعة» = فيديو نصف الدقة (سريع، غير مُدرج في المكتبة)، «إنشاء الفيديو» = تصدير كامل إلى المكتبة.

الصور المكرّرة (نفس المحتوى بايت-ببايت) لا تُضاف مرتين، ورفع صورة غير صالحة يُرفض قبل الترميز.

---

## 3. المعمارية

```
src/storyboard/
├── media.ts        استقبال الصور: تحقّق من نوعها، تدوير EXIF، تطبيع، مصغّرة، بصمة SHA-256
├── compiler.ts     صور → مشاهد + خط زمني (تداخل التلاشي، حدود المدد، حركة حتمية)
├── ass.ts          توليد ترجمة ASS مع الهروب من وسوم التنسيق
├── render.ts       ترميز كل مشهد ثم concat ثم الترميز النهائي (يدعم الإلغاء)
├── service.ts      مشاريع/وسائط/معاينة/طابور التصدير + سجلات [STORYBOARD]
├── paths.ts        تخطيط أدلة المشروع
└── audio/
    ├── local.ts      piper (WAV) و espeak (WAV) — بناء أوامر قابل للاختبار
    └── providers.ts  كشف القدرات + التوجيه + fallback + تخزين مؤقت بالبصمة
```

التخزين على القرص (لا قاعدة بيانات جديدة):

```
workspace/storyboard/<projectId>/
├── project.json          إعدادات + عناصر المشاهد
├── assets.json           فهرس الوسائط (بصمة، أبعاد، مصغّرة)
├── assets/*.jpg          نسخ مطبَّعة (أطول ضلع ≤ 2560)
├── assets/thumbs/*.jpg   مصغّرات
├── audio/                تعليق صوتي مخزَّن مؤقتاً ببصمة النص
├── render/               مخرجات الترميز المؤقتة
└── preview/              preview.mp4 + signature.json + scene-data.json
```

المشروع الناتج يُسلَّم إلى الطابور نفسه، فيظهر تلقائياً في `/api/videos` وصفحة المشاهدة والتنزيل،
مع نفس التحقّق من الملف النهائي (`video verifier`).

### الترميز

- كل مشهد: صورة مقصوصة (cover) + zoompan خفيف + fade + حرق ترجمة ASS → مقطع MP4 صغير.
- الانتقالات: تلاشي عبر `xfade` (يقتطع من المدة الكلية) أو قطع مباشر.
- التعليق الصوتي: `adelay` لكل مشهد ثم `amix` مع الموسيقى (والتحكم في مستواها).
- **لماذا ترميز مشهد-بمشهد؟** استهلاك ذاكرة ثابت تقريباً مهما بلغ عدد الصور، وإمكانية الإلغاء السريع،
  وسلوك متوقّع على أجهزة ضعيفة (Termux/جوال) بدل سلسلة فلاتر واحدة ضخمة.

---

## 4. الصوت (متعدد المزوّدات)

| الخيار | يحتاج إنترنت؟ | متى يُستخدم |
|---|---|---|
| `local` (piper) | لا | صوت عربي طبيعي، الأفضل عند توفّر الموديل |
| `local` (espeak) | لا | بديل مضمون على أي توزيعة |
| `elevenlabs` | نعم + مفتاح | أعلى جودة عند توفّر `ELEVENLABS_API_KEY` |
| `auto` (الافتراضي) | — | يختار الأفضل المتاح ثم يتراجع محلياً عند الفشل |

`GET /api/storyboard/capabilities` يعيد ما هو متاح فعلاً على الجهاز مع `recommended`،
وكل عملية نطق تُخزَّن مؤقتاً في `workspace/storyboard/<projectId>/audio` ببصمة (نص + محرّك + إعدادات)
فلا يُعاد توليدها، واختبار الصوت من الواجهة يُحفظ في `workspace/storyboard/.voice-preview` ويُقلَّم تلقائياً.

المتغيّرات:

| المتغيّر | الأثر |
|---|---|
| `STORYBOARD_PIPER_MODEL` | مسار موديل piper صريح (`.onnx`) |
| `STORYBOARD_PIPER_MODEL_DIR` | دليل إضافي للبحث عن موديلات piper |
| `STORYBOARD_PIPER_VOICE` | تفضيل اسم صوت (مثل `ar_JO-kareem`) |
| `STORYBOARD_CAPTION_FONT` | اسم الخط في ASS |
| `STORYBOARD_FONTS_DIR` | دليل خطوط إضافي (يُمرَّر إلى FFmpeg) |
| `ELEVENLABS_API_KEY` | تفعيل مزوّد ElevenLabs |
| `STORYBOARD_ENABLED=0` | إيقاف كامل للمسار (كل المسارات تُعيد 404) |

دليل البحث عن موديل piper: `STORYBOARD_PIPER_MODEL_DIR`، `input/tts/voices`، `~/.local/share/piper`،
`/usr/share/piper`، بالإضافة إلى `STORYBOARD_PIPER_MODEL` إن حُدِّد.

---

## 5. واجهة HTTP

كل المسارات تحت `/api/storyboard` ومحميّة بـ `requireLocalAccess` (مثل `/api/agentic`)،
مع حدّ معدّل على عمليات التصدير.

| الطريقة | المسار | الوظيفة |
|---|---|---|
| `GET` | `/capabilities` | الحالة، الحدود، محرّكات الصوت المتاحة |
| `GET` | `/projects` | قائمة المشاريع |
| `POST` | `/projects` | مشروع جديد |
| `GET` | `/projects/:id` | المشروع + الوسائط + التقدير |
| `PUT` | `/projects/:id` | حفظ الإعدادات والمشاهد (تحقّق صارم) |
| `DELETE` | `/projects/:id` | حذف المشروع بوسائطه |
| `POST` | `/projects/:id/assets?name=` | رفع صورة (جسم الطلب = البايتات) |
| `POST` | `/projects/:id/audio?name=` | رفع تسجيل صوتي لمشهد |
| `GET` | `/projects/:id/assets/:assetId/thumb` | مصغّرة الصورة |
| `GET` | `/projects/:id/assets/:assetId/file` | الصورة المطبَّعة |
| `DELETE` | `/projects/:id/assets/:assetId` | حذف وسيط |
| `DELETE` | `/projects/:id/items/:itemId` | حذف مشهد (يبقي الصورة لإعادة الاستخدام) |
| `POST` | `/projects/:id/preview` | معاينة سريعة (نصف الدقة) |
| `GET` | `/projects/:id/preview.mp4` | ملف المعاينة |
| `POST` | `/projects/:id/render` | تصدير كامل عبر الطابور |
| `GET` | `/voices` | محرّكات وأصوات TTS المتاحة |
| `POST` | `/voices/preview` | اختبار نص قصير قبل التصدير |

الحدود المفروضة: 60 صورة/مشروع، 25 ميجابايت/صورة، أطول ضلع 2560، إجمالي 600 ثانية،
مدة مشهد 1–15 ثانية، انتقال ≤ 2 ثانية، تعليق ≤ 1200 حرف.

---

## 6. التوافق مع الأنظمة (Termux / Linux / Windows)

| البند | Termux (Android ARM64) | Linux | Windows |
|---|---|---|---|
| FFmpeg | **مطلوب تثبيته**: `pkg install ffmpeg` — لا يوجد بناء `ffmpeg-static` لـ android | `ffmpeg-static` أو ffmpeg النظام | `ffmpeg-static` المرفق يعمل |
| تثبيت الحزم | `npm ci --ignore-scripts` ثم `pkg install ffmpeg espeak-ng` (سكربت `ffmpeg-static` يفشل على android/arm64 ويوقف `npm install`) | `npm ci` | `npm ci` |
| ffprobe | يأتي مع حزمة ffmpeg في Termux | مع ffmpeg النظام | يأتي مع ffmpeg-static |
| libass (النصوص) | موجود في ffmpeg من Termux — يُفحص تلقائياً | يُفحص تلقائياً | يُفحص تلقائياً |
| خط عربي | `/system/fonts` (NotoNaskhArabic) يُكتشف ويُمرَّر إلى libass | نوتو/Debian يُكتشف تلقائياً | يعتمد على خطوط النظام |
| piper / espeak | `$PREFIX/bin` أو `~/.local/bin` (يُبحث فيهما) | PATH | `piper.exe` / `espeak-ng.exe` عبر PATHEXT |
| مسارات مؤقتة | `workspace/storyboard/<id>/render/run_*` | نفسه | نفسه (تُكتب بشرطات مائلة أمامية لتفكيك concat) |

**فحص تلقائي بدل الافتراض:** `GET /api/storyboard/capabilities` يعيد الآن:

- `filters`: `{ ass, xfade, zoompan, sidechaincompress }` — مأخوذة من `ffmpeg -filters` الفعلي للنسخة المستخدمة.
- `captions`: `{ font, fontsDir, arabicFontFound }` — الخط العربي المكتشف فعلياً.
- `localEngines`: piper/espeak مع سبب عدم التوفّر.

إذا كانت نسخة FFmpeg بلا `ass` (libass) لا يتوقف التصدير: يُنشأ الفيديو بدون نصوص، وتظهر لافتة تحذير
في الواجهة، ويُسجّل التحذير في سجل المهمة.

### Piper: نسختان مختلفتان

`--output_file` (البناء C++ الكلاسيكي) و`--output-file` (حزمة `pip install piper-tts`). يُجرَّب الأول ثم الثاني
تلقائياً. وإذا فشل piper أثناء التشغيل (مثل غياب onnxruntime) ينتقل التعليق الصوتي تلقائياً إلى eSpeak بدل
إفشال التصدير.

---

## 7. الأداء على أجهزة محدودة (Termux)

- استهلاك الذاكرة ثابت تقريباً (~مشهد واحد) لأن الترميز تسلسلي.
- المعاينة بنصف الدقة تُنتج في ثوانٍ (مثال: مشهدان + تعليق ≈ 2.3 ثانية).
- تصدير 1080p لمشهدين ≈ 5–10 ثوانٍ على حاوية عادية.
- يمكن ضبط الجودة `720p` لتقليل الزمن والحجم على الجوال.
- لا حاجة لمزوّد خارجي: FFmpeg + piper/espeak تكفي.

---

## 8. استكشاف الأخطاء

| العرض | السبب المرجّح | الحل |
|---|---|---|
| 404 على كل مسارات `/api/storyboard` | `STORYBOARD_ENABLED=0` | أزل المتغيّر أو اضبطه على `1` |
| «This endpoint is only available from local trusted clients» | طلب غير محلي | افتح الواجهة من نفس الجهاز أو خلف نفق موثوق |
| `narration.recommended = none` | لا piper ولا espeak ولا مفتاح ElevenLabs | ثبّت `espeak` (الأخف) أو موديل piper |
| صوت عربي غير مفهوم | espeak يعمل بدل piper | ضع موديل `ar_JO-kareem-medium.onnx` في أحد أدلة البحث |
| التصدير يفشل عند الترميز | مساحة قرص/ذاكرة | جرّب جودة `720p` أو قلّل عدد المشاهد |
| لا تظهر النصوص على الفيديو | نسخة FFmpeg بلا libass (`filters.ass = false`) | ثبّت FFmpeg مع libass (Termux: `pkg install ffmpeg`) |
| النصوص تظهر مربّعات | لا خط عربي على الجهاز (`captions.arabicFontFound = false`) | ضع خطاً عربياً في `STORYBOARD_FONTS_DIR` واضبط `STORYBOARD_CAPTION_FONT` |
| `npm install` يفشل على Termux | سكربت `ffmpeg-static` لا يجد بناء android/arm64 | `npm ci --ignore-scripts` ثم `pkg install ffmpeg` |
| «تم إنتاج فيديو بدون مسار صوتي…» | طُلب تعليق صوتي لكن الملف الناتج بلا صوت | تحقّق من المحرّك في `/capabilities` أو ارفع ملفاً صوتياً مسجّلاً |
| رفع ملف صوتي مرفوض | الملف بلا مسار صوتي فعلي (فيديو أُعيدت تسميته) | ارفع MP3/WAV/M4A/OGG حقيقياً |
