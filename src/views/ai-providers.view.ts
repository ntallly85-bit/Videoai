import { escapeHtml, layout } from './layout.view.js';
import { PROJECT_NAME } from '../constants/config.js';
import type { Request } from 'express';

export function aiProvidersPage(_req: Request, nonce?: string): string {
    const nonceAttr = nonce ? ` nonce="${escapeHtml(nonce)}"` : '';
    const body = `<main style="max-width:1100px;margin:0 auto;padding:32px 20px;direction:rtl">
        <style>
            #preview-form textarea { width:100%; min-height:140px; resize:vertical; }
            .preview-table { width:100%; border-collapse:collapse; font-size:14px; }
            .preview-table th, .preview-table td { padding:8px; border-bottom:1px solid var(--line); text-align:right; }
        </style>
        <p><a href="/dashboard">العودة إلى لوحة التحكم</a></p>
        <h1>مزودو الذكاء الاصطناعي</h1>
        <p class="muted">أدر Ollama والمزودين المتوافقين مع OpenAI من دون حفظ مفاتيحهم في المتصفح.</p>

        <section class="card" style="padding:24px;margin:20px 0">
            <h2>توجيهات المخرج الذكي</h2>
            <p class="muted">يتحكم هذا القسم في توجيه المشاهد عبر مزود الذكاء. عند تعطيله أو فشل المزود يعود المخرج تلقائيًا إلى التخطيط الحتمي دون إيقاف الإنتاج.</p>
            <form id="director-form" style="display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));align-items:end">
                <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="enabled"> تفعيل التوجيه الذكي</label>
                <label style="display:grid;gap:6px">المزود
                    <select name="providerId" id="director-provider"><option value="">تلقائي — يفضّل Ollama المحلي</option></select>
                </label>
                <label style="display:grid;gap:6px">لغة التوجيه
                    <select name="directionLanguage"><option value="ar">العربية</option><option value="en">English</option></select>
                </label>
                <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="hookFirst"> افتتاحية من أقوى مشهد</label>
                <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" name="variablePacing"> إيقاع متغير حسب الطاقة</label>
                <button type="submit">حفظ التوجيهات</button>
            </form>
            <p id="director-status" class="muted" style="margin-top:12px">جارٍ تحميل حالة التوجيه...</p>
            <p id="director-feedback" class="muted" role="status"></p>
            <h3 style="margin-top:20px">معاينة على سيناريو</h3>
            <p class="muted">يحلل السيناريو بمحلل المشاهد الحقيقي، ثم يعرض توجيهات المخرج والحركة دون تشغيل الرندر.</p>
            <form id="preview-form" style="display:grid;gap:10px">
                <textarea name="script" rows="6" required placeholder="اكتب السيناريو هنا، مع وسوم [Visual: ...] اختياريًا">هل تعلم أن الصحراء تخفي كنوزًا؟ [Visual: desert dunes sunrise]
الماء كان أساس الحياة في القوافل القديمة. [Visual: ancient caravan water well]
اليوم تحوّلت تلك الطرق إلى قصص يرويها المسافرون. [Visual: travelers desert night]</textarea>
                <div style="display:flex;gap:10px;flex-wrap:wrap">
                    <input name="title" placeholder="العنوان" style="flex:1;min-width:180px">
                    <select name="orientation"><option value="portrait">عمودي</option><option value="landscape">أفقي</option><option value="square">مربع</option></select>
                    <select name="language"><option value="ar">العربية</option><option value="en">English</option></select>
                    <button type="submit">معاينة التوجيهات</button>
                </div>
            </form>
            <div id="preview-results" style="margin-top:12px"></div>
        </section>

        <section class="card" style="padding:24px;margin:20px 0">
            <h2>إضافة مزود</h2>
            <form id="provider-form" style="display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
                <input name="name" placeholder="الاسم" required>
                <select name="kind" id="kind-select"><option value="ollama">Ollama</option></select>
                <input name="baseUrl" type="text" inputmode="url" value="http://127.0.0.1:11434" placeholder="Base URL" required>
                <input name="model" value="qwen2.5:0.5b" placeholder="النموذج" required>
                <input name="apiKey" type="password" autocomplete="new-password" placeholder="API Key (اختياري)">
                <label><input name="isDefault" type="checkbox"> المزود الافتراضي</label>
                <textarea name="imageAdapter" rows="3" placeholder='اختياري — محوّل JSON: {"request":{"path":"/v1/images","body":{"prompt":"{{prompt}}"}},"response":{"urlPath":"data[0].url"}}' style="grid-column:1/-1;font-family:ui-monospace,monospace;font-size:12px"></textarea>
                <button type="submit">حفظ المزود</button>
            </form>
            <p id="feedback" class="muted" role="status"></p>
            <p class="muted">مزود صور بلا محوّل مدمج؟ أضف مواصفته في <code>IMAGE_ADAPTERS_JSON</code> أو أرسل <code>imageAdapter</code> عند الإنشاء — يعمل بلا كود.</p>
        </section>

        <section class="card" style="padding:24px;margin:20px 0">
            <h2>اكتشاف Ollama المحلي</h2>
            <p class="muted">يفحص الخادم المحلي والنماذج المثبتة فقط، ولا ينزّل أي نموذج. استخدم عنوانًا يصل إليه الخادم عندما يعمل على جهاز آخر.</p>
            <form id="ollama-form" style="display:flex;gap:10px;flex-wrap:wrap">
                <input name="baseUrl" type="url" value="http://127.0.0.1:11434" placeholder="http://127.0.0.1:11434" style="flex:1;min-width:240px">
                <button type="submit">اكتشاف النماذج</button>
            </form>
            <p id="ollama-feedback" class="muted" role="status"></p>
        </section>

        <section class="card" style="padding:24px;margin:20px 0">
            <h2>أداء وتحليلات AI Director</h2>
            <p class="muted">إحصاءات مجهّلة من تشغيلات الإنتاج والمعاينة، ولا تتضمن نصوص السيناريو أو مفاتيح API.</p>
            <div id="director-analytics" class="muted">جارٍ تحميل التقرير...</div>
        </section>

        <section class="card" style="padding:24px;margin:20px 0">
            <h2>ElevenLabs — أصوات الفيديو</h2>
            <p class="muted">يُشفّر المفتاح داخل التخزين المحلي ولا يُعاد إلى المتصفح. سيستخدمه محرك الصوت تلقائيًا عند اختيار ElevenLabs.</p>
            <form id="eleven-form" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
                <input name="apiKey" type="password" autocomplete="new-password" placeholder="مفتاح ElevenLabs" style="flex:1;min-width:240px">
                <button type="submit">حفظ المفتاح</button>
                <button type="button" id="eleven-test">اختبار الاتصال</button>
                <button type="button" id="eleven-remove">حذف المفتاح</button>
            </form>
            <p id="eleven-status" class="muted" role="status">جارٍ تحميل حالة المفتاح...</p>
            <div id="eleven-voices" class="muted"></div>
        </section>
        <section class="card" style="padding:24px;margin:20px 0">
            <h2>الهوية البصرية</h2>
            <p class="muted">هوية واحدة تُطبَّق على الصور المولّدة: شخصية متكررة + علامة تجارية + أسلوب فني. لا تُحفظ أي مفاتيح هنا، فقط أوصاف ومسارات صور مرجعية محلية.</p>
            <form id="identity-form" style="display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));align-items:end">
                <label style="display:grid;gap:6px">اسم الهوية<input name="name" required placeholder="مثال: شخصية المذيع"></label>
                <label style="display:grid;gap:6px">الوصف<input name="description" placeholder="اختياري"></label>
                <label style="display:grid;gap:6px">الشخصية — وصف<input name="characterName" placeholder="اسم الشخصية"></label>
                <label style="display:grid;gap:6px">الشخصية — برومبت<input name="characterPrompt" placeholder="رجل أربعيني، لحية قصيرة…"></label>
                <label style="display:grid;gap:6px">الشخصية — سلبي<input name="characterNegative" placeholder="بدون نظارات…"></label>
                <label style="display:grid;gap:6px">صور مرجعية (مفصولة بفاصلة)<input name="characterRefs" placeholder="workspace/refs/face.png"></label>
                <label style="display:grid;gap:6px">المراجع — الطريقة<select name="referenceStrategy"><option value="collage">دمج في لوحة واحدة</option><option value="first">الصورة الأولى فقط</option><option value="all">كل الصور</option></select></label>
                <label style="display:grid;gap:6px">Seed<input name="seed" type="number" min="0" placeholder="12345"></label>
                <label style="display:grid;gap:6px">العلامة — الاسم<input name="brandName" placeholder="اسم القناة"></label>
                <label style="display:grid;gap:6px">العلامة — الألوان<input name="brandColors" placeholder="#1f6feb, #0b1220"></label>
                <label style="display:grid;gap:6px">العلامة — الشعار<input name="brandLogo" placeholder="workspace/refs/logo.png"></label>
                <label style="display:grid;gap:6px">العلامة — التوقيع<input name="brandTagline" placeholder="شعار قصير"></label>
                <label style="display:grid;gap:6px">الأسلوب — برومبت<input name="stylePrompt" placeholder="إضاءة سينمائية، عدسة 35mm…"></label>
                <label style="display:grid;gap:6px">الأسلوب — سلبي<input name="styleNegative" placeholder="بدون ضباب…"></label>
                <label style="display:grid;gap:6px">الأسلوب — التدرّج<input name="styleGrade" placeholder="cinematic"></label>
                <button type="submit">حفظ الهوية</button>
            </form>
            <p id="identity-feedback" class="muted" role="status"></p>
            <div id="identities" style="display:grid;gap:12px"></div>
        </section>

        <section id="providers" style="display:grid;gap:14px"></section>
    </main>`;

    const script = `<script${nonceAttr}>
const directorForm=document.getElementById('director-form');
const directorProvider=document.getElementById('director-provider');
const directorStatus=document.getElementById('director-status');
const directorFeedback=document.getElementById('director-feedback');
const form=document.getElementById('provider-form');
const list=document.getElementById('providers');
const kindSelect=document.getElementById('kind-select');
const identityForm=document.getElementById('identity-form');
const identityFeedback=document.getElementById('identity-feedback');
const identitiesEl=document.getElementById('identities');
const feedback=document.getElementById('feedback');
const ollamaForm=document.getElementById('ollama-form');
const ollamaFeedback=document.getElementById('ollama-feedback');
const previewForm=document.getElementById('preview-form');
	const previewResults=document.getElementById('preview-results');
const analyticsResults=document.getElementById('director-analytics');
const elevenForm=document.getElementById('eleven-form');
const elevenStatus=document.getElementById('eleven-status');
const elevenVoices=document.getElementById('eleven-voices');
const esc=(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(url,options){const r=await fetch(url,options);let j;try{j=await r.json();}catch{j={success:false,error:'استجابة غير صالحة من الخادم.'};}if(!r.ok||!j.success)throw new Error(j.error||('HTTP '+r.status));return j.data;}
function renderDirectorOptions(providers,selected){const options=['<option value="">تلقائي — يفضّل Ollama المحلي</option>'];let found=!selected;for(const p of providers){if(p.id===selected)found=true;options.push('<option value="'+esc(p.id)+'"'+(p.id===selected?' selected':'')+'>'+esc(p.name)+' — '+esc(p.model)+(p.enabled?'':' (معطّل)')+'</option>');}if(!found)options.push('<option value="'+esc(selected)+'" selected>مزود غير متاح</option>');directorProvider.innerHTML=options.join('');}
function renderStatus(data){const s=data.settings;const rt=data.runtime;if(!s.enabled){directorStatus.textContent='التوجيه الذكي معطّل: يستخدم خط الإنتاج المخرج الحتمي.';return;}if(rt.mode==='ai'){directorStatus.textContent='التوجيه مفعّل عبر '+(rt.provider?rt.provider.name+' ('+rt.provider.model+')':'المزود الافتراضي')+'.';}else{directorStatus.textContent='المخرج الحتمي نشط: '+(rt.reason||'لا يوجد مزود متاح')+'.';}}
	async function loadDirector(){try{const data=await api('/api/ai/director/settings');renderDirectorOptions(data.providers,data.settings.providerId);directorForm.elements.enabled.checked=data.settings.enabled;directorForm.elements.hookFirst.checked=data.settings.hookFirst;directorForm.elements.variablePacing.checked=data.settings.variablePacing;directorForm.elements.directionLanguage.value=data.settings.directionLanguage;renderStatus(data);}catch(e){directorStatus.textContent='تعذر تحميل إعدادات المخرج: '+e.message;}}
	async function loadAnalytics(){try{const d=await api('/api/ai/director/analytics?limit=8');const t=d.totals;const rate=t.aiRuns?Math.round(t.successfulAiRuns/t.aiRuns*100):0;const recent=(d.recent||[]).map(e=>'<li>'+esc(new Date(e.at).toLocaleString())+' · '+esc(e.mode)+(e.providerName?' · '+esc(e.providerName):'')+' · '+esc(e.durationMs)+'ms'+(e.fallback?' · fallback':'')+'</li>').join('');analyticsResults.innerHTML='<p><strong>'+t.runs+'</strong> تشغيل · AI: <strong>'+t.aiRuns+'</strong> · fallback: <strong>'+t.fallbackRuns+'</strong> · نجاح AI: <strong>'+rate+'%</strong> · متوسط الزمن: <strong>'+t.averageDurationMs+'ms</strong></p><p>التوجيهات: '+t.directionsApplied+' مطبقة / '+t.directionsReceived+' مستلمة · غير صالحة: '+t.invalidDirections+' · tokens: '+t.totalTokens+'</p><h3>آخر التشغيلات</h3><ul>'+(recent||'<li>لا توجد بيانات بعد.</li>')+'</ul>';}catch(e){analyticsResults.textContent='تعذر تحميل تحليلات المخرج: '+e.message;}}
directorForm.addEventListener('submit',async e=>{e.preventDefault();directorFeedback.textContent='جارٍ الحفظ...';try{const body={enabled:directorForm.elements.enabled.checked,providerId:directorForm.elements.providerId.value||null,hookFirst:directorForm.elements.hookFirst.checked,variablePacing:directorForm.elements.variablePacing.checked,directionLanguage:directorForm.elements.directionLanguage.value};const data=await api('/api/ai/director/settings',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});directorFeedback.textContent='تم حفظ توجيهات المخرج.';renderStatus(data);renderDirectorOptions(data.providers,data.settings.providerId);}catch(e){directorFeedback.textContent='تعذر حفظ التوجيهات: '+e.message;}});
function credentialRow(id,c){const state=c.status==='cooldown'?' · تهدئة حتى '+esc(c.cooldownUntil||''):'';return '<li>'+esc(c.label||'مفتاح')+' · '+esc(c.hint)+' · استُخدم '+esc(c.useCount)+' مرة'+state+' <button data-remove-cred="'+esc(id)+'" data-cred="'+esc(c.id)+'">حذف</button></li>';}
async function load(){const r=await fetch('/api/ai/providers');const j=await r.json();list.innerHTML=(j.data||[]).map(p=>'<article class="card" style="padding:18px"><h3>'+esc(p.name)+(p.isDefault?' <span>★</span>':'')+'</h3><p>'+esc(p.kind)+' · '+esc(p.model)+(p.enabled?'':' · معطّل')+'</p><p class="muted">'+esc(p.baseUrl)+' · الحالة: '+esc(p.status)+'</p><h4>المفاتيح ('+(p.credentials||[]).length+')</h4><ul>'+((p.credentials||[]).map(c=>credentialRow(p.id,c)).join('')||'<li class="muted">لا توجد مفاتيح محفوظة.</li>')+'</ul><form data-cred-form="'+esc(p.id)+'" style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0"><input name="apiKey" type="password" autocomplete="new-password" placeholder="مفتاح إضافي" style="flex:1;min-width:180px"><input name="label" placeholder="تسمية" style="width:140px"><button type="submit">إضافة مفتاح</button></form><button data-test="'+p.id+'">اختبار الاتصال</button> <button data-image-test="'+p.id+'">اختبار صورة</button> <button data-models="'+p.id+'">اكتشاف النماذج</button> '+(p.isDefault?'':'<button data-default="'+p.id+'">تعيين افتراضي</button> ')+'<button data-toggle="'+p.id+'" data-enabled="'+p.enabled+'">'+(p.enabled?'تعطيل':'تفعيل')+'</button> <button data-delete="'+p.id+'">حذف</button></article>').join('')||'<p class="muted">لا يوجد مزودون محفوظون.</p>';}
async function loadPresets(){try{const presets=await api('/api/ai/provider-presets');const groups={text:'نص',image:'صور',video:'فيديو',audio:'صوت',local:'محلي'};const by={};for(const p of presets){(by[p.group]=by[p.group]||[]).push(p);}kindSelect.innerHTML=Object.keys(groups).filter(g=>by[g]).map(g=>'<optgroup label="'+groups[g]+'">'+by[g].map(p=>'<option value="'+esc(p.id)+'" data-base="'+esc(p.defaultBaseUrl)+'" data-model="'+esc(p.defaultModel||'')+'">'+esc(p.label)+'</option>').join('')+'</optgroup>').join('');}catch(e){kindSelect.innerHTML='<option value="openai-compatible">OpenAI-compatible</option>';}}
kindSelect.addEventListener('change',()=>{const o=kindSelect.selectedOptions[0];if(!o)return;if(o.dataset.base)form.elements.baseUrl.value=o.dataset.base;if(o.dataset.model)form.elements.model.value=o.dataset.model;});
function splitList(v){return String(v||'').split(',').map(s=>s.trim()).filter(Boolean);}
async function loadIdentities(){try{const items=await api('/api/visual-identities');identitiesEl.innerHTML=(items||[]).map(it=>{const c=it.character||{};const b=it.brand||{};const s=it.style||{};return '<article class="card" style="padding:16px"><h3>'+esc(it.name)+'</h3><p class="muted">'+esc(it.description||'')+'</p><p>الشخصية: '+esc(c.name||'—')+' · '+esc(c.promptFragment||'')+'</p><p>العلامة: '+esc(b.name||'—')+' · '+esc((b.colors||[]).join(' '))+'</p><p>الأسلوب: '+esc(s.promptFragment||'—')+' · تدرّج: '+esc(s.grade||'—')+'</p><button data-identity-delete="'+esc(it.id)+'">حذف</button></article>';}).join('')||'<p class="muted">لا توجد هويات محفوظة.</p>';}catch(e){identitiesEl.textContent='تعذر تحميل الهويات: '+e.message;}}
identityForm.addEventListener('submit',async e=>{e.preventDefault();const f=identityForm.elements;const body={name:f.name.value,description:f.description.value||undefined};const character={};if(f.characterName.value)character.name=f.characterName.value;if(f.characterPrompt.value)character.promptFragment=f.characterPrompt.value;if(f.characterNegative.value)character.negativePrompt=f.characterNegative.value;const refs=splitList(f.characterRefs.value);if(refs.length)character.referenceImages=refs;if(f.referenceStrategy.value)character.referenceStrategy=f.referenceStrategy.value;if(f.seed.value!=='')character.seed=Number(f.seed.value);if(Object.keys(character).length)body.character=character;const brand={};if(f.brandName.value)brand.name=f.brandName.value;const colors=splitList(f.brandColors.value);if(colors.length)brand.colors=colors;if(f.brandLogo.value)brand.logo=f.brandLogo.value;if(f.brandTagline.value)brand.tagline=f.brandTagline.value;if(Object.keys(brand).length)body.brand=brand;const style={};if(f.stylePrompt.value)style.promptFragment=f.stylePrompt.value;if(f.styleNegative.value)style.negativePrompt=f.styleNegative.value;if(f.styleGrade.value)style.grade=f.styleGrade.value;if(Object.keys(style).length)body.style=style;try{await api('/api/visual-identities',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});identityFeedback.textContent='تم حفظ الهوية.';identityForm.reset();loadIdentities();}catch(err){identityFeedback.textContent='تعذر الحفظ: '+err.message;}});
identitiesEl.addEventListener('click',async e=>{const b=e.target.closest('button[data-identity-delete]');if(!b)return;if(!confirm('حذف الهوية؟'))return;try{await api('/api/visual-identities/'+b.dataset.identityDelete,{method:'DELETE'});identityFeedback.textContent='تم الحذف.';loadIdentities();}catch(err){identityFeedback.textContent='تعذر الحذف: '+err.message;}});
list.addEventListener('submit',async e=>{const f=e.target.closest('form[data-cred-form]');if(!f)return;e.preventDefault();const id=f.dataset.credForm;try{await api('/api/ai/providers/'+id+'/credentials',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({apiKey:f.elements.apiKey.value,label:f.elements.label.value||undefined})});feedback.textContent='تمت إضافة المفتاح.';load();}catch(err){feedback.textContent=err.message;}});
list.addEventListener('click',async e=>{const b=e.target.closest('button[data-remove-cred]');if(!b)return;if(!confirm('حذف هذا المفتاح؟'))return;try{await api('/api/ai/providers/'+b.dataset.removeCred+'/credentials/'+b.dataset.cred,{method:'DELETE'});feedback.textContent='تم حذف المفتاح.';load();}catch(err){feedback.textContent=err.message;}});
async function loadEleven(){try{const s=await api('/api/tts/elevenlabs');elevenStatus.textContent=s.hasApiKey?'مفتاح محفوظ '+(s.apiKeyHint||'')+'. لا يتم عرض قيمته.':'لا يوجد مفتاح محفوظ.';}catch(e){elevenStatus.textContent='تعذر تحميل حالة ElevenLabs: '+e.message;}}
elevenForm.addEventListener('submit',async e=>{e.preventDefault();try{await api('/api/tts/elevenlabs',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({apiKey:elevenForm.elements.apiKey.value})});elevenForm.reset();elevenStatus.textContent='تم حفظ المفتاح مشفرًا.';}catch(err){elevenStatus.textContent='تعذر حفظ المفتاح: '+err.message;}});
document.getElementById('eleven-test').addEventListener('click',async()=>{elevenStatus.textContent='جارٍ اختبار الاتصال...';try{await api('/api/tts/elevenlabs/test',{method:'POST'});elevenStatus.textContent='اتصال ElevenLabs ناجح.';}catch(e){elevenStatus.textContent='فشل اتصال ElevenLabs: '+e.message;}});
document.getElementById('eleven-remove').addEventListener('click',async()=>{if(!confirm('حذف مفتاح ElevenLabs؟'))return;try{await api('/api/tts/elevenlabs',{method:'DELETE'});elevenStatus.textContent='تم حذف المفتاح.';elevenVoices.textContent='';}catch(e){elevenStatus.textContent='تعذر حذف المفتاح: '+e.message;}});
form.addEventListener('submit',async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(form));d.enabled=true;d.isDefault=d.isDefault==='on';const rawAdapter=String(d.imageAdapter||'').trim();delete d.imageAdapter;if(rawAdapter){try{d.imageAdapter=JSON.parse(rawAdapter);}catch{feedback.textContent='مواصفة المحوّل ليست JSON صالحًا.';return;}}try{await api('/api/ai/providers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});feedback.textContent='تم حفظ المزود.';form.reset();load();loadDirector();}catch(err){feedback.textContent=err.message;}});
list.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const id=b.dataset.test||b.dataset.imageTest||b.dataset.models||b.dataset.default||b.dataset.toggle||b.dataset.delete;if(!id)return;try{if(b.dataset.delete){if(!confirm('حذف المزود؟'))return;await api('/api/ai/providers/'+id,{method:'DELETE'});}else if(b.dataset.test){const r=await api('/api/ai/providers/'+id+'/test',{method:'POST'});feedback.textContent='الاتصال ناجح: '+r.model;}else if(b.dataset.imageTest){feedback.textContent='جارٍ توليد صورة اختبار عبر '+id+'...';const r=await api('/api/ai/providers/'+id+'/test-image',{method:'POST'});feedback.textContent='نجح توليد صورة اختبار ('+r.data.bytes+' بايت).';}else if(b.dataset.models){const models=await api('/api/ai/providers/'+id+'/models');feedback.textContent='النماذج: '+models.join(', ');}else if(b.dataset.default){await api('/api/ai/providers/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({isDefault:true,enabled:true})});feedback.textContent='تم تعيين المزود الافتراضي.';}else{await api('/api/ai/providers/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:b.dataset.enabled!=='true'})});feedback.textContent='تم تحديث حالة المزود.';}}catch(err){feedback.textContent=err.message;}load();loadDirector();});
ollamaForm.addEventListener('submit',async e=>{e.preventDefault();ollamaFeedback.textContent='جارٍ فحص Ollama...';try{const data=await api('/api/ai/ollama/discover',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseUrl:ollamaForm.elements.baseUrl.value})});ollamaFeedback.textContent='تم الاتصال. النماذج المثبتة ('+data.models.length+'): '+(data.models.join(', ')||'لا توجد نماذج مثبتة');load();loadDirector();}catch(err){ollamaFeedback.textContent='تعذر اكتشاف Ollama: '+err.message;}});
previewForm.addEventListener('submit',async e=>{e.preventDefault();previewResults.innerHTML='<p class="muted">جارٍ بناء الخطة وتوجيه المشاهد...</p>';try{const data=await api('/api/ai/director/preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({script:previewForm.elements.script.value,title:previewForm.elements.title.value||undefined,orientation:previewForm.elements.orientation.value,language:previewForm.elements.language.value})});const mode=data.director.mode==='ai'?'توجيه AI عبر '+esc(data.director.providerName||data.director.model||'المزود'):'تخطيط حتمي'+(data.director.reason?' — '+esc(data.director.reason):'');const rows=data.beats.map((b,i)=>{const scene=data.plan.scenes[i]||{};return '<tr><td>'+esc(b.sceneIndex+1)+'</td><td>'+esc(scene.voiceoverText||'')+'</td><td>'+esc(b.beat)+'</td><td>'+esc(b.shotSize)+'</td><td>'+esc(b.cameraMove)+'</td><td>'+esc(b.pacingSec)+'</td></tr>';}).join('');previewResults.innerHTML='<p>'+mode+' · '+esc(data.plan.sceneCount)+' مشاهد · Timeline '+(data.timeline.valid?'صالح':'فيه ملاحظات')+' · '+esc(data.timeline.durationSec)+' ث</p><div style="overflow:auto"><table class="preview-table"><thead><tr><th>#</th><th>النص</th><th>الدور</th><th>اللقطة</th><th>الكاميرا</th><th>الثواني</th></tr></thead><tbody>'+rows+'</tbody></table></div>';}catch(err){previewResults.innerHTML='<p class="muted">تعذرت المعاينة: '+esc(err.message)+'</p>';}});
                load();loadDirector();loadAnalytics();loadEleven();loadPresets();loadIdentities();
</script>`;
    return layout(`AI Providers | ${PROJECT_NAME}`, body, { cspNonce: nonce, description: 'Manage AI providers and director direction for VideoAI.' }, script);
}
