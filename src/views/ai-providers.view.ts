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
            <p id="feedback" class="muted"></p>
        </section>
        <section id="providers" style="display:grid;gap:14px"></section>
    </main>`;
    const script = `<script${nonceAttr}>
const form=document.getElementById('provider-form'); const list=document.getElementById('providers'); const feedback=document.getElementById('feedback');
const esc=(v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function load(){const r=await fetch('/api/ai/providers');const j=await r.json();list.innerHTML=(j.data||[]).map(p=>'<article class="card" style="padding:18px"><h3>'+esc(p.name)+(p.isDefault?' <span>★</span>':'')+'</h3><p>'+esc(p.kind)+' · '+esc(p.model)+'</p><p class="muted">'+esc(p.baseUrl)+' · '+(p.hasApiKey?'مفتاح محفوظ':'بدون مفتاح')+' · الحالة: '+esc(p.status)+'</p><button data-test="'+p.id+'">اختبار الاتصال</button> <button data-models="'+p.id+'">اكتشاف النماذج</button> <button data-delete="'+p.id+'">حذف</button></article>').join('')||'<p class="muted">لا يوجد مزودون محفوظون.</p>';}
form.addEventListener('submit',async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(form));d.enabled=true;d.isDefault=d.isDefault==='on';const r=await fetch('/api/ai/providers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});const j=await r.json();feedback.textContent=j.success?'تم حفظ المزود.':(j.error||'تعذر الحفظ.');if(j.success){form.reset();load();}});
list.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const id=b.dataset.test||b.dataset.models||b.dataset.delete;if(b.dataset.delete){if(!confirm('حذف المزود؟'))return;await fetch('/api/ai/providers/'+id,{method:'DELETE'});}else if(b.dataset.test){const r=await fetch('/api/ai/providers/'+id+'/test',{method:'POST'});const j=await r.json();feedback.textContent=j.success?'الاتصال ناجح.':(j.error||'فشل الاتصال.');}else{const r=await fetch('/api/ai/providers/'+id+'/models');const j=await r.json();feedback.textContent=j.success?'النماذج: '+(j.data||[]).join(', '):(j.error||'تعذر اكتشاف النماذج.');}load();});load();
</script>`;
    return layout(`AI Providers | ${PROJECT_NAME}`, body, { cspNonce: nonce, description: 'Manage AI providers for VideoAI.' }, script);
}
