import { escapeHtml, layout } from './layout.view.js';
import { PROJECT_NAME } from '../constants/config.js';
import type { Request } from 'express';

export function aiProvidersPage(_req: Request, nonce?: string): string {
    const nonceAttr = nonce ? ` nonce="${escapeHtml(nonce)}"` : '';
    const body = `<main style="max-width:1100px;margin:0 auto;padding:32px 20px;direction:rtl">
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
        </section>

        <section class="card" style="padding:24px;margin:20px 0">
            <h2>إضافة مزود</h2>
            <form id="provider-form" style="display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
                <input name="name" placeholder="الاسم" required>
                <select name="kind"><option value="ollama">Ollama</option><option value="gemini">Google Gemini</option><option value="groq">Groq</option><option value="openrouter">OpenRouter</option><option value="cloudflare">Cloudflare Workers AI</option><option value="sambanova">SambaNova</option><option value="openai-compatible">OpenAI-compatible</option></select>
                <input name="baseUrl" type="url" value="http://127.0.0.1:11434" placeholder="Base URL" required>
                <input name="model" value="qwen2.5:0.5b" placeholder="النموذج" required>
                <input name="apiKey" type="password" autocomplete="new-password" placeholder="API Key (اختياري)">
                <label><input name="isDefault" type="checkbox"> المزود الافتراضي</label>
                <button type="submit">حفظ المزود</button>
            </form>
            <p id="feedback" class="muted" role="status"></p>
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

        <section id="providers" style="display:grid;gap:14px"></section>
    </main>`;

    const script = `<script${nonceAttr}>
const directorForm=document.getElementById('director-form');
const directorProvider=document.getElementById('director-provider');
const directorStatus=document.getElementById('director-status');
const directorFeedback=document.getElementById('director-feedback');
const form=document.getElementById('provider-form');
const list=document.getElementById('providers');
const feedback=document.getElementById('feedback');
const ollamaForm=document.getElementById('ollama-form');
const ollamaFeedback=document.getElementById('ollama-feedback');
const esc=(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(url,options){const r=await fetch(url,options);let j;try{j=await r.json();}catch{j={success:false,error:'استجابة غير صالحة من الخادم.'};}if(!r.ok||!j.success)throw new Error(j.error||('HTTP '+r.status));return j.data;}
function renderDirectorOptions(providers,selected){const options=['<option value="">تلقائي — يفضّل Ollama المحلي</option>'];let found=!selected;for(const p of providers){if(p.id===selected)found=true;options.push('<option value="'+esc(p.id)+'"'+(p.id===selected?' selected':'')+'>'+esc(p.name)+' — '+esc(p.model)+(p.enabled?'':' (معطّل)')+'</option>');}if(!found)options.push('<option value="'+esc(selected)+'" selected>مزود غير متاح</option>');directorProvider.innerHTML=options.join('');}
function renderStatus(data){const s=data.settings;const rt=data.runtime;if(!s.enabled){directorStatus.textContent='التوجيه الذكي معطّل: يستخدم خط الإنتاج المخرج الحتمي.';return;}if(rt.mode==='ai'){directorStatus.textContent='التوجيه مفعّل عبر '+(rt.provider?rt.provider.name+' ('+rt.provider.model+')':'المزود الافتراضي')+'.';}else{directorStatus.textContent='المخرج الحتمي نشط: '+(rt.reason||'لا يوجد مزود متاح')+'.';}}
async function loadDirector(){try{const data=await api('/api/ai/director/settings');renderDirectorOptions(data.providers,data.settings.providerId);directorForm.elements.enabled.checked=data.settings.enabled;directorForm.elements.hookFirst.checked=data.settings.hookFirst;directorForm.elements.variablePacing.checked=data.settings.variablePacing;directorForm.elements.directionLanguage.value=data.settings.directionLanguage;renderStatus(data);}catch(e){directorStatus.textContent='تعذر تحميل إعدادات المخرج: '+e.message;}}
directorForm.addEventListener('submit',async e=>{e.preventDefault();directorFeedback.textContent='جارٍ الحفظ...';try{const body={enabled:directorForm.elements.enabled.checked,providerId:directorForm.elements.providerId.value||null,hookFirst:directorForm.elements.hookFirst.checked,variablePacing:directorForm.elements.variablePacing.checked,directionLanguage:directorForm.elements.directionLanguage.value};const data=await api('/api/ai/director/settings',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});directorFeedback.textContent='تم حفظ توجيهات المخرج.';renderStatus(data);renderDirectorOptions(data.providers,data.settings.providerId);}catch(e){directorFeedback.textContent='تعذر حفظ التوجيهات: '+e.message;}});
async function load(){const r=await fetch('/api/ai/providers');const j=await r.json();list.innerHTML=(j.data||[]).map(p=>'<article class="card" style="padding:18px"><h3>'+esc(p.name)+(p.isDefault?' <span>★</span>':'')+'</h3><p>'+esc(p.kind)+' · '+esc(p.model)+(p.enabled?'':' · معطّل')+'</p><p class="muted">'+esc(p.baseUrl)+' · '+(p.hasApiKey?'مفتاح محفوظ':'بدون مفتاح')+' · الحالة: '+esc(p.status)+'</p><button data-test="'+p.id+'">اختبار الاتصال</button> <button data-models="'+p.id+'">اكتشاف النماذج</button> '+(p.isDefault?'':'<button data-default="'+p.id+'">تعيين افتراضي</button> ')+'<button data-toggle="'+p.id+'" data-enabled="'+p.enabled+'">'+(p.enabled?'تعطيل':'تفعيل')+'</button> <button data-delete="'+p.id+'">حذف</button></article>').join('')||'<p class="muted">لا يوجد مزودون محفوظون.</p>';}
form.addEventListener('submit',async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(form));d.enabled=true;d.isDefault=d.isDefault==='on';try{await api('/api/ai/providers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});feedback.textContent='تم حفظ المزود.';form.reset();load();loadDirector();}catch(err){feedback.textContent=err.message;}});
list.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const id=b.dataset.test||b.dataset.models||b.dataset.default||b.dataset.toggle||b.dataset.delete;try{if(b.dataset.delete){if(!confirm('حذف المزود؟'))return;await api('/api/ai/providers/'+id,{method:'DELETE'});}else if(b.dataset.test){const r=await api('/api/ai/providers/'+id+'/test',{method:'POST'});feedback.textContent='الاتصال ناجح: '+r.model;}else if(b.dataset.models){const models=await api('/api/ai/providers/'+id+'/models');feedback.textContent='النماذج: '+models.join(', ');}else if(b.dataset.default){await api('/api/ai/providers/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({isDefault:true,enabled:true})});feedback.textContent='تم تعيين المزود الافتراضي.';}else{await api('/api/ai/providers/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({enabled:b.dataset.enabled!=='true'})});feedback.textContent='تم تحديث حالة المزود.';}}catch(err){feedback.textContent=err.message;}load();loadDirector();});
ollamaForm.addEventListener('submit',async e=>{e.preventDefault();ollamaFeedback.textContent='جارٍ فحص Ollama...';try{const data=await api('/api/ai/ollama/discover',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseUrl:ollamaForm.elements.baseUrl.value})});ollamaFeedback.textContent='تم الاتصال. النماذج المثبتة ('+data.models.length+'): '+(data.models.join(', ')||'لا توجد نماذج مثبتة');load();loadDirector();}catch(err){ollamaFeedback.textContent='تعذر اكتشاف Ollama: '+err.message;}});
load();loadDirector();
</script>`;
    return layout(`AI Providers | ${PROJECT_NAME}`, body, { cspNonce: nonce, description: 'Manage AI providers and director direction for VideoAI.' }, script);
}
