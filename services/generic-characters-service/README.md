# Generic Characters Service — خدمة مستقلة

خدمة إنتاج فيديوهات قصيرة عمودية بشخصيات عامة أصلية مرسومة بالكود.
**مستقلة تمامًا عن مشروع Videoai الأساسي**: لا تستورد منه شيئًا، ولا تعدّل أي ملف منه،
وتعمل حتى لو حُذف بقية المشروع. حذف هذا المجلد بالكامل لا يؤثر على المشروع بأي شكل.

## ما فيها

| الملف | الوظيفة |
|---|---|
| `characters.py` | 4 شخصيات عامة (رجل، امرأة، ولد، بنت) بطبقات قابلة للتبديل: ملابس، شعر، لحية، إكسسوارات (عمامة/تاج/قبعة/حجاب/كوفية/نظارة)، 7 تعبيرات، ووضعيات حركة |
| `make_video.py` | يحوّل ملف قصة JSON إلى MP4 عمودي 720×1280: بطاقة عنوان + مشاهد + ترجمة عربية + صوت |
| `examples/story-sample.json` | مثال قصة جاهز للتجربة |
| `../../.github/workflows/generic-characters-video.yml` | تشغيل سحابي من الهاتف عبر GitHub Actions |
| `setup-termux.sh` | إعداد تلقائي لمرة واحدة داخل Termux على الهاتف |
| `fonts/NotoSansArabic-Bold.ttf` | خط عربي احتياطي مدمج داخل الخدمة (يعمل على Termux والسحابة دون تثبيت خطوط نظام) |

## الشخصيات العامة

نفس الجسم والوجه لأي دور. لتغيير الدور غيّر فقط:

- `outfit`: جلابية، عباية، فستان، بدلة، كاجوال، رياضي، بالطو طبيب، روب ملكي...
- `headwear`: عمامة، تاج، قبعة، برنيطة، حجاب، كوفية، نظارة
- `hair_style` / `hair_color` / `beard`: قصير/طويل/كعكة/أصلع، أسود/بني/أشقر/رمادي/أبيض
- `expression`: عادي، سعيد، حزين، غاضب، متفاجئ، مفكّر، فخور
- `skin`: 5 درجات لون بشرة

أدوار جاهزة للنسخ: `judge, king, vizier, elder, doctor, teacher, farmer, student`
(في `ROLE_COSTUMES` داخل `characters.py`) — يمكنك تعديلها أو إضافة أدوارك.

## صيغة ملف القصة JSON — كيف تكتب قصتك الخاصة

القصة الافتراضية `examples/story-sample.json` ليست إجبارية إطلاقًا.
لاستبدالها انسخ ملف القالب الجاهز `examples/my-story-template.json`
إلى اسم جديد مثل `mystory.json` داخل مجلد الخدمة، ثم عدّل النصوص فيه.
أو ببساطة مرّر أي ملف JSON آخر بخيار `--story` عند التشغيل.

البنية كاملة:

| المفتاح | معناه | إجباري؟ |
|---|---|---|
| `title` | العنوان الكبير في بطاقة الافتتاح | لا، الافتراضي «قصة جديدة» |
| `subtitle` | سطر صغير تحت العنوان | لا، يمكن حذفه |
| `palette` | قائمة ألوان خلفية، كل عنصر `[لون علوي, لون سفلي]` بأرقام RGB من 0 إلى 255، وتتكرر بالتناوب على المشاهد | لا، يوجد افتراضي |
| `scenes` | قائمة المشاهد بالترتيب، وهي قلب القصة | **نعم، لا يوجد فيديو بدونها** |

كل مشهد داخل `scenes` يحتوي:

| المفتاح | معناه |
|---|---|
| `text` | النص الظاهر على الشاشة كترجمة أسفل المشهد |
| `narration` | نص التعليق الصوتي عند استخدام `--tts`، وإن غاب يُستخدم `text` بدلًا منه |
| `characters` | قائمة الشخصيات الظاهرة في المشهد، من شخصية واحدة إلى أربع، وتُوزّع أفقيًا تلقائيًا |

كل شخصية داخل `characters` تقبل هذه المفاتيح، وكلها اختيارية عدا `base`:

| المفتاح | القيم المتاحة |
|---|---|
| `base` | `man` رجل، `woman` امرأة، `boy` ولد، `girl` بنت |
| `role` | `king` ملك، `vizier` وزير، `judge` قاضٍ، `elder` شيخ، `doctor` طبيب، `teacher` معلم، `farmer` فلاح، `student` طالب، `mother` أم |
| `outfit` | `galabeya_white/teal/maroon`، `abaya_black/plum`، `dress_blue/rose/green`، `casual_jeans/green/mustard`، `suit_navy/grey`، `doctor_white`، `teacher_red`، `sport_blue/pink/green`، `farmer_brown`، `uniform_school`، `royal_purple`، `robe_green/blue` |
| `headwear` | `turban` عمامة، `crown` تاج، `cap` قبعة رياضية، `hat` برنيطة، `hijab` حجاب، `keffiyeh` كوفية، `glasses` نظارة، أو احذفه للشعر الطبيعي |
| `expression` | `neutral` عادي، `happy` سعيد، `sad` حزين، `angry` غاضب، `surprised` متفاجئ، `thinking` مفكّر، `proud` فخور |
| `pose` | `stand` واقف، `walk` يمشي، `point` يشير، `wave` يلوّح، `sit` جالس |
| `hair_style` | `short` قصير، `long` طويل، `bun` كعكة |
| `hair_color` / `skin` | الشعر: `black/brown/blond/red/grey/white` — البشرة: `light/medium/tan/brown/deep` |
| `beard` | `true` لحية أو `false` بدون، و`beard_color` للون مستقل مثل `grey` |
| `flip` | `true` لعكس اتجاه الشخصية أفقيًا |

قواعد JSON الذهبية حتى لا يتعطّل الملف:

1. النصوص دائمًا بين علامتي تنصيص مزدوجة `"..."`، والفاصلة `,` بعد كل سطر عدا الأخير داخل كل قائمة وكائن.
2. الأقواس: `{ }` للكائنات و`[ ]` للقوائم، ولا تضع فاصلة بعد آخر عنصر قبل إغلاق القائمة.
3. لا تكتب تعليقات داخل JSON، فهي غير مدعومة وتكسر الملف.
4. حروف القيم الإنجليزية كما هي تمامًا (`happy` لا `سعيد`)، أما النصوص العربية فتبقى داخل التنصيص.
5. اختصر `text` قدر الإمكان لأنه ترجمة على الشاشة، وضع الجملة الكاملة في `narration` للصوت.

أمثلة التشغيل بعد كتابة قصتك:

```bash
# بصوت مولّد تلقائيًا (يحتاج إنترنت):
python3 make_video.py --story mystory.json --tts --out short.mp4
# بصوت جاهز مسجل عندك، تُوزّع مدده على المشاهد حسب طول النص:
python3 make_video.py --story mystory.json --audio narration.mp3 --out short.mp4
# مدة ثابتة لكل مشهد، مثلًا 4 ثوانٍ:
python3 make_video.py --story mystory.json --tts --seconds-per-scene 4 --out short.mp4
```

## التشغيل المحلي

```bash
pip install Pillow edge-tts
python3 make_video.py --story examples/story-sample.json --tts --out short.mp4
# أو بصوت جاهز عندك:
python3 make_video.py --story examples/story-sample.json --audio narration.mp3 --out short.mp4
```

## التشغيل داخل Termux على الهاتف (الطريقة الأساسية لك)

الخدمة تعمل داخل Termux مباشرة لأنها تحتاج فقط Python وPillow وFFmpeg،
ولا تحتاج Remotion أو Chromium غير المتاحين على Android. الخط العربي مدمج
داخل مجلد `fonts/` فلا حاجة لتثبيت خطوط نظام.

**أول مرة فقط — الإعداد التلقائي:**

```bash
cd ~/Videoai/services/generic-characters-service
bash setup-termux.sh
```

السكربت يثبّت `python` و`ffmpeg` عبر `pkg`، و`Pillow` و`edge-tts` عبر `pip`،
ثم يتحقق من الأدوات ويرندر فيديو اختباريًا صامتًا اسمه `test-termux.mp4`.
يحتاج إنترنت في هذه المرة فقط، ويستغرق عادة من 2 إلى 5 دقائق حسب الشبكة.

**بعد ذلك، في كل مرة لصنع فيديو:**

```bash
cd ~/Videoai/services/generic-characters-service
python3 make_video.py --story examples/story-sample.json --tts --out short.mp4
```

أو بصوت جاهز مسجل عندك:

```bash
python3 make_video.py --story examples/story-sample.json --audio narration.mp3 --out short.mp4
```

ملاحظات Termux المهمة:

- أبقِ Termux مفتوحًا في المقدمة أثناء الرندر، ولا تحذف التطبيق من التطبيقات الأخيرة.
- امنح Termux إذن التخزين مرة واحدة بأمر `termux-setup-storage` إن أردت حفظ المخرجات في مجلدات الهاتف، وإلا ستبقى الملفات داخل مجلد الخدمة.
- زمن الرندر على الهاتف لم يُقس بعد على جهازك؛ يُقاس بأول تشغيل فعلي. الرندر الصامت لقصة قصيرة خفيف، وأكبر زمن سيأتي من تنزيل Edge-TTS لكل مشهد.
- لإضافة قصة جديدة انسخ `examples/story-sample.json` إلى ملف جديد وعدّل النصوص والشخصيات فيه.

## التشغيل من الهاتف (سحابي)

1. افتح المستودع على GitHub من المتصفح أو التطبيق.
2. تبويب **Actions** ← اختر **Generic Characters Video**.
3. **Run workflow** ← اترك الافتراضي أو اختر ملف قصتك ← تشغيل.
4. بعد دقائق نزّل ملف `generic-characters-short` وبداخله `short.mp4` جاهزًا.

## حدود صادقة

- الرسوم مسطّحة برمجية (ليست أنيميشن ثلاثي الأبعاد)، والحركة الحالية اهتزاز بسيط ووضعيات ثابتة لكل مشهد.
- الصوت: إما ملفك الجاهز `--audio` أو Edge-TTS عند تفعيل `--tts`؛ بدون أي منهما يخرج الفيديو صامتًا ومُعلَّمًا كذلك في سجل التشغيل (لا صوت وهمي أبدًا).
- زمن الإنتاج الفعلي يُقاس بأول تشغيل؛ الهدف (≤10 دقائق للشورت) يُتحقق منه بالاختبار لا بالوعد.
- الخط العربي: خط Noto Sans Arabic مدمج داخل الخدمة ويُفضَّل تلقائيًا، مع بدائل نظامية إن وُجدت.
