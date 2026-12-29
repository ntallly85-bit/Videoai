import { Request } from 'express';
import { PROJECT_NAME } from '../constants/config';
import { layout } from './layout.view';

const STYLES = `
.sb-wrap{max-width:1180px;margin:0 auto;padding:18px 16px 120px}
.sb-head{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;margin-bottom:14px}
.sb-head h1{font-size:1.45rem;margin:0}
.sb-head .sub{color:var(--muted);font-size:.85rem}
.sb-panel{background:var(--surface,#fff);border:1px solid var(--border,#e5e7eb);border-radius:16px;padding:16px;margin-bottom:14px}
.sb-panel h2{font-size:1rem;margin:0 0 12px}
.sb-drop{border:2px dashed var(--border,#cbd5e1);border-radius:16px;padding:26px 16px;text-align:center;transition:.15s;cursor:pointer}
.sb-drop.over{border-color:var(--brand,#ff6b35);background:rgba(255,107,53,.06)}
.sb-drop strong{display:block;font-size:1.05rem;margin-bottom:6px}
.sb-drop small{color:var(--muted)}
.sb-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:12px}
.sb-btn{appearance:none;border:1px solid transparent;border-radius:12px;padding:10px 16px;font:inherit;font-weight:600;cursor:pointer;background:var(--brand,#ff6b35);color:#fff;min-height:44px}
.sb-btn.secondary{background:transparent;border-color:var(--border,#cbd5e1);color:inherit}
.sb-btn.ghost{background:transparent;border-color:transparent;color:var(--muted)}
.sb-btn:disabled{opacity:.55;cursor:not-allowed}
.sb-btn.small{padding:6px 10px;min-height:34px;font-size:.82rem}
.sb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
.sb-card{border:1px solid var(--border,#e5e7eb);border-radius:14px;overflow:hidden;background:var(--surface,#fff);display:flex;flex-direction:column}
.sb-card.drag{outline:2px solid var(--brand,#ff6b35)}
.sb-thumb{position:relative;aspect-ratio:9/16;max-height:260px;background:#0e1116;overflow:hidden}
.sb-thumb img{width:100%;height:100%;object-fit:cover;display:block}
.sb-thumb .idx{position:absolute;inset-inline-start:8px;top:8px;background:rgba(0,0,0,.65);color:#fff;border-radius:9px;padding:2px 9px;font-size:.8rem}
.sb-thumb .tools{position:absolute;inset-inline-end:6px;top:6px;display:flex;gap:4px}
.sb-thumb .tools button{background:rgba(0,0,0,.6);color:#fff;border:0;border-radius:8px;width:30px;height:30px;cursor:pointer;font-size:.9rem}
.sb-fields{padding:10px;display:grid;gap:8px;font-size:.82rem}
.sb-field{display:grid;gap:4px}
.sb-field > span{color:var(--muted);font-size:.75rem}
.sb-field input[type=text],.sb-field textarea,.sb-field select,.sb-settings input,.sb-settings select{width:100%;padding:8px;border:1px solid var(--border,#d1d5db);border-radius:10px;font:inherit;background:var(--surface,#fff);color:inherit}
.sb-field textarea{min-height:58px;resize:vertical}
.sb-row{display:flex;gap:8px;align-items:center}
.sb-row input[type=range]{flex:1}
.sb-settings{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
.sb-settings .sb-field > span{font-size:.75rem}
.sb-banner{border-radius:12px;padding:10px 12px;font-size:.82rem;margin-bottom:12px;display:none}
.sb-banner.show{display:block}
.sb-banner.warn{background:#fff7ed;border:1px solid #fdba74;color:#9a3412}
.sb-banner.info{background:#eff6ff;border:1px solid #93c5fd;color:#1e3a8a}
.sb-bar{position:fixed;inset-inline:0;bottom:0;background:var(--surface,#fff);border-top:1px solid var(--border,#e5e7eb);padding:10px 14px;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap;z-index:40;box-shadow:0 -6px 18px rgba(0,0,0,.06)}
.sb-bar .meta{font-size:.8rem;color:var(--muted)}
.sb-modal{position:fixed;inset:0;background:rgba(3,7,18,.88);display:none;align-items:center;justify-content:center;z-index:60;padding:16px}
.sb-modal.show{display:flex}
.sb-modal video{max-width:100%;max-height:86vh;border-radius:12px;background:#000}
.sb-modal .close{position:absolute;top:14px;inset-inline-end:16px;background:#111;color:#fff;border:0;border-radius:10px;width:40px;height:40px;font-size:1.2rem;cursor:pointer}
.sb-empty{color:var(--muted);text-align:center;padding:26px 10px;font-size:.9rem}
.sb-toast{position:fixed;inset-inline:0;bottom:74px;margin:auto;width:max-content;max-width:90%;background:#111;color:#fff;border-radius:12px;padding:10px 16px;font-size:.85rem;opacity:0;pointer-events:none;transition:.2s;z-index:70}
.sb-toast.show{opacity:1}
.sb-progress{height:6px;background:var(--border,#e5e7eb);border-radius:99px;overflow:hidden;margin-top:10px;display:none}
.sb-progress.show{display:block}
.sb-progress > i{display:block;height:100%;width:0;background:var(--brand,#ff6b35);transition:width .2s}
@media(min-width:760px){.sb-grid{grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}}
`;

function optionList(values: Array<[string, string]>, selected: string): string {
    return values
        .map(([value, label]) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`)
        .join('');
}

export function storyboardPage(_req: Request, cspNonce?: string): string {
    const body = `
<style>${STYLES}</style>
<div class="sb-wrap">
  <div class="sb-head">
    <div>
      <h1>فيديو من صورك</h1>
      <div class="sub">ارفع صورك، رتّبها، وأضف التعليق الصوتي — يعمل محليًا بدون إنترنت.</div>
    </div>
    <div class="sb-row">
      <select id="sb-project-select" aria-label="مشروع"></select>
      <button class="sb-btn secondary small" id="sb-new" type="button">مشروع جديد</button>
    </div>
  </div>

  <div class="sb-banner" id="sb-caps"></div>

  <section class="sb-panel">
    <h2>1) أضف صورك</h2>
    <div class="sb-drop" id="sb-drop">
      <strong>اسحب الصور هنا أو اضغط للاختيار</strong>
      <small>JPG أو PNG أو WebP · حتى 25MB للصورة · 60 صورة كحد أقصى</small>
      <div class="sb-actions">
        <button class="sb-btn" id="sb-pick" type="button">اختيار صور</button>
        <button class="sb-btn secondary" id="sb-camera-btn" type="button">التقاط صورة</button>
      </div>
    </div>
    <input type="file" id="sb-file" accept="image/jpeg,image/png,image/webp" multiple hidden>
    <input type="file" id="sb-camera" accept="image/*" capture="environment" hidden>
    <div class="sb-progress" id="sb-progress"><i></i></div>
    <div class="sub" id="sb-upload-status" style="margin-top:8px"></div>
  </section>

  <section class="sb-panel">
    <h2>2) إعدادات الفيديو</h2>
    <div class="sb-settings">
      <label class="sb-field"><span>عنوان الفيديو</span><input type="text" id="sb-title" maxlength="120"></label>
      <label class="sb-field"><span>المقاس</span><select id="sb-aspect">
        ${optionList([['9:16', 'عمودي 9:16'], ['16:9', 'أفقي 16:9'], ['1:1', 'مربع 1:1']], '9:16')}
      </select></label>
      <label class="sb-field"><span>الجودة</span><select id="sb-quality">
        ${optionList([['fast', 'سريع 720p'], ['balanced', 'متوازن 1080p'], ['high', 'عالي 1080p+']], 'balanced')}
      </select></label>
      <label class="sb-field"><span>ملاءمة الصورة</span><select id="sb-fit">
        ${optionList([['cover', 'ملء الإطار'], ['blur', 'الصورة كاملة + خلفية ضبابية']], 'cover')}
      </select></label>
      <label class="sb-field"><span>المدة الافتراضية للمشهد (ثانية)</span><input type="number" id="sb-duration" min="1" max="15" step="0.5" value="3"></label>
      <label class="sb-field"><span>الانتقال الافتراضي</span><select id="sb-transition">
        ${optionList(
            [
                ['fade', 'تلاشي'],
                ['slideleft', 'انزلاق لليسار'],
                ['slideright', 'انزلاق لليمين'],
                ['wipeleft', 'مسح لليسار'],
                ['wiperight', 'مسح لليمين'],
                ['zoomin', 'تقريب'],
                ['circleopen', 'دائرة'],
                ['cut', 'قطع مباشر'],
            ],
            'fade',
        )}
      </select></label>
      <label class="sb-field"><span>مدة الانتقال (ثانية)</span><input type="number" id="sb-transition-dur" min="0" max="2" step="0.1" value="0.5"></label>
      <label class="sb-field"><span>التعليق الصوتي</span><select id="sb-voice-provider">
        ${optionList([['auto', 'محلي (بدون إنترنت)'], ['local', 'محلي فقط'], ['elevenlabs', 'ElevenLabs (إنترنت + مفتاح)']], 'auto')}
      </select></label>
      <label class="sb-field"><span>صوت ElevenLabs</span><select id="sb-voice-id"><option value="">افتراضي</option></select></label>
      <label class="sb-field"><span>سرعة الكلام</span><input type="number" id="sb-rate" min="0.5" max="2" step="0.05" value="1"></label>
      <label class="sb-field"><span>الموسيقى</span><select id="sb-music">
        ${optionList([['none', 'بدون موسيقى'], ['auto', 'موسيقى مجانية من المكتبة']], 'none')}
      </select></label>
      <label class="sb-field"><span>مستوى الموسيقى</span><input type="number" id="sb-music-vol" min="0" max="1" step="0.05" value="0.22"></label>
      <label class="sb-field"><span>النصوص على الصور</span><select id="sb-captions">
        ${optionList([['on', 'مفعّلة'], ['off', 'مخفية']], 'on')}
      </select></label>
      <label class="sb-field"><span>حجم الخط</span><input type="number" id="sb-caption-size" min="18" max="90" step="2" value="44"></label>
    </div>
  </section>

  <section class="sb-panel">
    <h2>3) المشاهد <span class="sub" id="sb-count"></span></h2>
    <div class="sb-grid" id="sb-items"></div>
    <div class="sb-empty" id="sb-empty">لا توجد صور بعد. ابدأ برفع صورك من الخطوة الأولى.</div>
  </section>
</div>

<div class="sb-bar">
  <div class="meta" id="sb-estimate">—</div>
  <div class="sb-row">
    <button class="sb-btn secondary" id="sb-preview" type="button">معاينة سريعة</button>
    <button class="sb-btn" id="sb-render" type="button">إنشاء الفيديو</button>
  </div>
</div>

<div class="sb-modal" id="sb-modal">
  <button class="close" id="sb-modal-close" type="button">✕</button>
  <video id="sb-video" controls playsinline></video>
</div>
<div class="sb-toast" id="sb-toast"></div>
`;

    const script = `
(function () {
  'use strict';
  var API = '/api/storyboard';
  var state = { bundle: null, caps: null, projects: [], saveTimer: null, busy: false, dragId: null };
  var MOTIONS = [['auto','تلقائي'],['none','بدون حركة'],['zoomIn','تقريب داخل'],['zoomOut','تقريب خارج'],['panLeft','تحريك يسار'],['panRight','تحريك يمين']];
  var TRANSITIONS = [['fade','تلاشي'],['slideleft','انزلاق لليسار'],['slideright','انزلاق لليمين'],['wipeleft','مسح لليسار'],['wiperight','مسح لليمين'],['zoomin','تقريب'],['circleopen','دائرة'],['cut','قطع']];
  var GRADES = [['none','طبيعي'],['warm','دافئ'],['cool','بارد'],['cinematic','سينمائي'],['vivid','زاهي']];

  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function opts(list, selected) {
    return list.map(function (pair) {
      return '<option value="' + pair[0] + '"' + (pair[0] === selected ? ' selected' : '') + '>' + esc(pair[1]) + '</option>';
    }).join('');
  }
  function toast(message) {
    var el = $('sb-toast');
    el.textContent = message;
    el.classList.add('show');
    window.clearTimeout(toast._t);
    toast._t = window.setTimeout(function () { el.classList.remove('show'); }, 2600);
  }
  function setBusy(flag) {
    state.busy = flag;
    ['sb-render', 'sb-preview', 'sb-new'].forEach(function (id) { if ($(id)) $(id).disabled = flag; });
  }
  async function request(path, options) {
    var response = await fetch(API + path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, options || {}));
    var json = null;
    try { json = await response.json(); } catch (error) { json = null; }
    if (!response.ok || !json || json.success === false) {
      throw new Error((json && json.error) || ('فشل الطلب (' + response.status + ')'));
    }
    return json.data;
  }

  function projectId() { return state.bundle && state.bundle.project ? state.bundle.project.id : null; }

  function renderProjects() {
    var select = $('sb-project-select');
    select.innerHTML = state.projects.map(function (project) {
      return '<option value="' + project.id + '">' + esc(project.title) + ' (' + project.items + ')</option>';
    }).join('') || '<option value="">—</option>';
    if (projectId()) select.value = projectId();
  }

  function renderSettings() {
    var settings = state.bundle.project.settings;
    $('sb-title').value = state.bundle.project.title;
    $('sb-aspect').value = settings.aspect;
    $('sb-quality').value = settings.quality;
    $('sb-fit').value = settings.fit === 'contain' ? 'blur' : settings.fit;
    $('sb-duration').value = settings.defaultDurationSec;
    $('sb-transition').value = settings.transitionDefault.type;
    $('sb-transition-dur').value = settings.transitionDefault.durationSec;
    $('sb-voice-provider').value = settings.voice.provider;
    $('sb-rate').value = settings.voice.rate;
    $('sb-music').value = settings.music.source === 'file' ? 'auto' : settings.music.source;
    $('sb-music-vol').value = settings.music.volume;
    $('sb-captions').value = settings.captions.enabled ? 'on' : 'off';
    $('sb-caption-size').value = settings.captions.fontSize;
  }

  function cardHtml(item, asset, index) {
    var audioMode = item.audio ? item.audio.mode : 'none';
    var narration = item.audio && item.audio.text ? item.audio.text : '';
    var transitionType = item.transition ? item.transition.type : state.bundle.project.settings.transitionDefault.type;
    var transitionDur = item.transition ? item.transition.durationSec : state.bundle.project.settings.transitionDefault.durationSec;
    return '' +
      '<div class="sb-card" draggable="true" data-id="' + esc(item.id) + '">' +
        '<div class="sb-thumb">' +
          '<img loading="lazy" src="' + API + '/projects/' + projectId() + '/assets/' + esc(item.assetId) + '/thumb" alt="' + esc(asset ? asset.originalName : '') + '">' +
          '<span class="idx">' + (index + 1) + '</span>' +
          '<div class="tools">' +
            '<button type="button" data-act="up" title="أعلى">↑</button>' +
            '<button type="button" data-act="down" title="أسفل">↓</button>' +
            '<button type="button" data-act="delete" title="حذف">✕</button>' +
          '</div>' +
        '</div>' +
        '<div class="sb-fields">' +
          '<label class="sb-field"><span>المدة: <output>' + Number(item.durationSec).toFixed(1) + 's</output></span>' +
            '<input type="range" min="1" max="10" step="0.5" value="' + item.durationSec + '" data-field="duration"></label>' +
          '<label class="sb-field"><span>الحركة</span><select data-field="motion">' + opts(MOTIONS, item.motion) + '</select></label>' +
          '<div class="sb-row">' +
            '<label class="sb-field" style="flex:1"><span>الانتقال</span><select data-field="transition">' + opts(TRANSITIONS, transitionType) + '</select></label>' +
            '<label class="sb-field" style="width:84px"><span>مدته</span><input type="number" min="0" max="2" step="0.1" value="' + transitionDur + '" data-field="transitionDur"></label>' +
          '</div>' +
          '<label class="sb-field"><span>تدريج الألوان</span><select data-field="grade">' + opts(GRADES, item.grade) + '</select></label>' +
          '<label class="sb-field"><span>نص على الصورة</span><input type="text" maxlength="240" value="' + esc(item.text ? item.text.content : '') + '" data-field="text"></label>' +
          '<label class="sb-field"><span>التعليق الصوتي</span><select data-field="audioMode">' +
            opts([['none','بدون'],['tts','نص يُقرأ آليًا'],['file','ملف صوتي مسجّل']], audioMode) + '</select></label>' +
          '<div data-region="tts" style="display:' + (audioMode === 'tts' ? 'grid' : 'none') + '">' +
            '<textarea maxlength="1200" placeholder="اكتب التعليق لهذا المشهد" data-field="narration">' + esc(narration) + '</textarea>' +
            '<button class="sb-btn ghost small" type="button" data-act="voice-preview">تجربة الصوت</button>' +
          '</div>' +
          '<div data-region="file" style="display:' + (audioMode === 'file' ? 'grid' : 'none') + ';gap:6px">' +
            '<div class="sub">' + (item.audio && item.audio.fileAssetId ? 'تم رفع ملف صوتي ✓' : 'لم يُرفع ملف بعد') + '</div>' +
            '<button class="sb-btn secondary small" type="button" data-act="audio-upload">رفع ملف صوتي</button>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  function renderItems() {
    var items = state.bundle.project.items;
    var assets = {};
    state.bundle.assets.forEach(function (asset) { assets[asset.id] = asset; });
    $('sb-count').textContent = items.length ? '(' + items.length + ')' : '';
    $('sb-empty').style.display = items.length ? 'none' : 'block';
    $('sb-items').innerHTML = items.map(function (item, index) {
      return cardHtml(item, assets[item.assetId], index);
    }).join('');
  }

  function renderEstimate() {
    var estimate = state.bundle.estimate;
    if (!estimate) {
      $('sb-estimate').textContent = state.bundle.estimateError ? ('تعذّر الحساب: ' + state.bundle.estimateError) : 'أضف صورًا لحساب المدة.';
      return;
    }
    var seconds = Math.round(estimate.durationSec);
    $('sb-estimate').textContent = 'المدة ~' + seconds + ' ثانية · الحجم ~' + estimate.estimatedOutputMB + 'MB · ' + estimate.width + '×' + estimate.height + (estimate.hasNarration ? ' · مع تعليق صوتي (قد يطول المشهد ليتسع للتعليق)' : '');
  }

  function renderAll() {
    renderProjects();
    renderSettings();
    renderItems();
    renderEstimate();
  }

  function applyBundle(bundle, full) {
    state.bundle = bundle;
    if (full) {
      renderAll();
    } else {
      renderEstimate();
      renderProjects();
    }
  }

  function collectSettings() {
    var settings = state.bundle.project.settings;
    settings.aspect = $('sb-aspect').value;
    settings.quality = $('sb-quality').value;
    settings.fit = $('sb-fit').value;
    settings.defaultDurationSec = Number($('sb-duration').value) || 3;
    settings.transitionDefault = { type: $('sb-transition').value, durationSec: Number($('sb-transition-dur').value) || 0 };
    settings.voice.provider = $('sb-voice-provider').value;
    settings.voice.rate = Number($('sb-rate').value) || 1;
    settings.music.source = $('sb-music').value;
    settings.music.volume = Number($('sb-music-vol').value) || 0;
    settings.captions.enabled = $('sb-captions').value === 'on';
    settings.captions.fontSize = Number($('sb-caption-size').value) || 44;
    return settings;
  }

  function scheduleSave() {
    window.clearTimeout(state.saveTimer);
    state.saveTimer = window.setTimeout(save, 600);
  }

  async function save() {
    if (!projectId()) return;
    try {
      var bundle = await request('/projects/' + projectId(), {
        method: 'PUT',
        body: JSON.stringify({
          title: $('sb-title').value || 'فيديو من صوري',
          settings: collectSettings(),
          items: state.bundle.project.items
        })
      });
      applyBundle(bundle, false);
    } catch (error) {
      toast('تعذّر الحفظ: ' + error.message);
    }
  }

  function itemFrom(node) {
    var card = node.closest('.sb-card');
    if (!card) return null;
    var id = card.getAttribute('data-id');
    return state.bundle.project.items.find(function (item) { return item.id === id; }) || null;
  }

  function move(itemId, delta) {
    var items = state.bundle.project.items;
    var index = items.findIndex(function (item) { return item.id === itemId; });
    var next = index + delta;
    if (index < 0 || next < 0 || next >= items.length) return;
    var copy = items.slice();
    var moved = copy.splice(index, 1)[0];
    copy.splice(next, 0, moved);
    state.bundle.project.items = copy;
    renderItems();
    scheduleSave();
  }

  async function deleteItem(itemId) {
    try {
      var bundle = await request('/projects/' + projectId() + '/items/' + itemId, { method: 'DELETE' });
      applyBundle(bundle, true);
    } catch (error) {
      toast('تعذّر الحذف: ' + error.message);
    }
  }

  function onItemInput(event) {
    var field = event.target.getAttribute('data-field');
    if (!field) return;
    var item = itemFrom(event.target);
    if (!item) return;
    var value = event.target.value;
    if (field === 'duration') {
      item.durationSec = Math.max(1, Math.min(10, Number(value) || 3));
      var output = event.target.parentElement.querySelector('output');
      if (output) output.textContent = item.durationSec.toFixed(1) + 's';
    } else if (field === 'motion') {
      item.motion = value;
    } else if (field === 'grade') {
      item.grade = value;
    } else if (field === 'transition' || field === 'transitionDur') {
      var card = event.target.closest('.sb-card');
      var type = card.querySelector('[data-field="transition"]').value;
      var duration = Number(card.querySelector('[data-field="transitionDur"]').value) || 0;
      item.transition = { type: type, durationSec: Math.max(0, Math.min(2, duration)) };
    } else if (field === 'text') {
      item.text = value.trim() ? { content: value.slice(0, 240), position: 'bottom' } : undefined;
    } else if (field === 'narration') {
      item.audio = { mode: 'tts', text: value.slice(0, 1200) };
    } else if (field === 'audioMode') {
      if (value === 'none') item.audio = { mode: 'none' };
      else if (value === 'tts') item.audio = { mode: 'tts', text: (item.audio && item.audio.text) || '' };
      else item.audio = { mode: 'file', fileAssetId: item.audio && item.audio.fileAssetId };
      var cardNode = event.target.closest('.sb-card');
      var tts = cardNode.querySelector('[data-region="tts"]');
      var fileRegion = cardNode.querySelector('[data-region="file"]');
      if (tts) tts.style.display = value === 'tts' ? 'grid' : 'none';
      if (fileRegion) fileRegion.style.display = value === 'file' ? 'grid' : 'none';
    }
    scheduleSave();
  }

  async function onItemClick(event) {
    var action = event.target.getAttribute('data-act');
    if (!action) return;
    var item = itemFrom(event.target);
    if (!item) return;
    if (action === 'up') return move(item.id, -1);
    if (action === 'down') return move(item.id, 1);
    if (action === 'delete') return deleteItem(item.id);
    if (action === 'audio-upload') return triggerAudioUpload(item.id);
    if (action === 'voice-preview') return previewVoice(item);
  }

  var audioTargetItem = null;
  function triggerAudioUpload(itemId) {
    audioTargetItem = itemId;
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = 'audio/mpeg,audio/wav,audio/mp4,audio/ogg,audio/*';
    input.onchange = function () {
      if (input.files && input.files[0]) uploadAudio(input.files[0], itemId);
    };
    input.click();
  }
  async function uploadAudio(file, itemId) {
    try {
      setUploadStatus('جارٍ رفع الملف الصوتي…', 10);
      var response = await fetch(API + '/projects/' + projectId() + '/audio?name=' + encodeURIComponent(file.name), {
        method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file
      });
      var json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.error || 'فشل رفع الصوت');
      var item = state.bundle.project.items.find(function (entry) { return entry.id === itemId; });
      if (item) item.audio = { mode: 'file', fileAssetId: json.data.asset.id };
      setUploadStatus('تم رفع الملف الصوتي ✓', 100);
      await save();
      renderItems();
    } catch (error) {
      toast('تعذّر رفع الصوت: ' + error.message);
      setUploadStatus('', 0);
    }
  }

  async function previewVoice(item) {
    var text = item.audio && item.audio.text ? item.audio.text : '';
    if (!text.trim()) return toast('اكتب نصًا أولًا لتجربة الصوت.');
    try {
      toast('جارٍ توليد عيّنة الصوت…');
      var response = await fetch(API + '/voices/preview', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text.slice(0, 300),
          provider: state.bundle.project.settings.voice.provider,
          voiceId: $('sb-voice-id').value || undefined,
          rate: state.bundle.project.settings.voice.rate
        })
      });
      if (!response.ok) {
        var payload = await response.json().catch(function () { return null; });
        throw new Error((payload && payload.error) || 'تعذّر توليد الصوت');
      }
      var blob = await response.blob();
      var audio = new Audio(URL.createObjectURL(blob));
      audio.play();
      toast('المحرّك: ' + (response.headers.get('X-Narration-Engine') || 'محلي'));
    } catch (error) {
      toast(error.message);
    }
  }

  function setUploadStatus(text, percent) {
    $('sb-upload-status').textContent = text || '';
    var bar = $('sb-progress');
    bar.classList.toggle('show', Boolean(text));
    bar.querySelector('i').style.width = String(Math.max(0, Math.min(100, percent || 0))) + '%';
  }

  function uploadOne(file) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', API + '/projects/' + projectId() + '/assets?name=' + encodeURIComponent(file.name));
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.upload.onprogress = function (event) {
        if (event.lengthComputable) setUploadStatus('جارٍ رفع ' + file.name, Math.round((event.loaded / event.total) * 100));
      };
      xhr.onload = function () {
        var payload = null;
        try { payload = JSON.parse(xhr.responseText); } catch (error) { payload = null; }
        if (xhr.status >= 200 && xhr.status < 300 && payload && payload.success) resolve(payload.data);
        else reject(new Error((payload && payload.error) || ('فشل رفع ' + file.name)));
      };
      xhr.onerror = function () { reject(new Error('انقطع الاتصال أثناء رفع ' + file.name)); };
      xhr.send(file);
    });
  }

  async function uploadFiles(files) {
    if (!files || !files.length || !projectId()) return;
    setBusy(true);
    var uploaded = 0;
    try {
      for (var i = 0; i < files.length; i += 1) {
        setUploadStatus('رفع ' + (i + 1) + ' من ' + files.length, 0);
        var data = await uploadOne(files[i]);
        applyBundle(data.bundle, false);
        uploaded += 1;
      }
      var bundle = await request('/projects/' + projectId());
      applyBundle(bundle, true);
      setUploadStatus('تمت إضافة ' + uploaded + ' صورة ✓', 100);
      window.setTimeout(function () { setUploadStatus('', 0); }, 1600);
    } catch (error) {
      toast(error.message);
      setUploadStatus('', 0);
      try { applyBundle(await request('/projects/' + projectId()), true); } catch (inner) { /* keep UI as-is */ }
    } finally {
      setBusy(false);
    }
  }

  async function loadProject(id) {
    var bundle = await request('/projects/' + id);
    applyBundle(bundle, true);
    try { window.localStorage.setItem('videoai.storyboard.project', id); } catch (error) { /* private mode */ }
  }

  async function boot() {
    try {
      state.caps = await request('/capabilities');
      var caps = state.caps;
      var banner = $('sb-caps');
      if (!caps.ffmpeg) {
        banner.className = 'sb-banner warn show';
        banner.textContent = 'FFmpeg غير متاح: لن يعمل إنشاء الفيديو. ثبّت ffmpeg أو اضبط FFMPEG_BIN.';
      } else if (caps.filters && caps.filters.ass === false) {
        banner.className = 'sb-banner warn show';
        banner.textContent = 'نسخة FFmpeg هذه بلا libass: سيُنشأ الفيديو بدون نصوص مكتوبة. ثبّت نسخة تدعم libass لعرض النص.';
      } else if (!caps.narration.local.available) {
        banner.className = 'sb-banner info show';
        banner.textContent = 'الصوت المحلي غير جاهز (ثبّت Piper أو eSpeak NG). يمكنك رفع تسجيل صوتي أو اختيار ElevenLabs.';
      }
      if (caps.captions && caps.captions.arabicFontFound === false) {
        toast('لم يُعثر على خط عربي على الجهاز؛ قد تظهر النصوص غير واضحة.');
      }
    } catch (error) {
      toast('تعذّر جلب حالة النظام: ' + error.message);
    }

    try {
      state.projects = await request('/projects');
    } catch (error) {
      state.projects = [];
    }

    var last = null;
    try { last = window.localStorage.getItem('videoai.storyboard.project'); } catch (error) { last = null; }
    var exists = state.projects.some(function (project) { return project.id === last; });
    if (exists) {
      await loadProject(last);
    } else if (state.projects.length > 0) {
      await loadProject(state.projects[0].id);
    } else {
      var created = await request('/projects', { method: 'POST', body: JSON.stringify({}) });
      applyBundle(created, true);
      try { window.localStorage.setItem('videoai.storyboard.project', created.project.id); } catch (error) { /* ignore */ }
    }
    await loadVoiceOptions();
  }

  async function loadVoiceOptions() {
    try {
      var data = await request('/voices');
      var select = $('sb-voice-id');
      var voices = (data.elevenLabs && data.elevenLabs.voices) || [];
      select.innerHTML = '<option value="">افتراضي</option>' + voices.map(function (voice) {
        return '<option value="' + esc(voice.id) + '">' + esc(voice.name) + '</option>';
      }).join('');
      if (!data.elevenLabs.configured) {
        select.disabled = true;
        select.title = 'أضف مفتاح ElevenLabs من مركز الإعدادات لاستخدامه.';
      }
    } catch (error) { /* voice list is optional */ }
  }

  function wire() {
    $('sb-pick').addEventListener('click', function (event) { event.stopPropagation(); $('sb-file').click(); });
    $('sb-camera-btn').addEventListener('click', function (event) { event.stopPropagation(); $('sb-camera').click(); });
    $('sb-drop').addEventListener('click', function () { $('sb-file').click(); });
    $('sb-file').addEventListener('change', function (event) { uploadFiles(event.target.files); event.target.value = ''; });
    $('sb-camera').addEventListener('change', function (event) { uploadFiles(event.target.files); event.target.value = ''; });

    var drop = $('sb-drop');
    ['dragenter', 'dragover'].forEach(function (name) {
      drop.addEventListener(name, function (event) { event.preventDefault(); drop.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (name) {
      drop.addEventListener(name, function (event) { event.preventDefault(); drop.classList.remove('over'); });
    });
    drop.addEventListener('drop', function (event) {
      if (event.dataTransfer && event.dataTransfer.files) uploadFiles(event.dataTransfer.files);
    });

    ['sb-title', 'sb-aspect', 'sb-quality', 'sb-fit', 'sb-duration', 'sb-transition', 'sb-transition-dur',
     'sb-voice-provider', 'sb-rate', 'sb-music', 'sb-music-vol', 'sb-captions', 'sb-caption-size'].forEach(function (id) {
      $(id).addEventListener('change', scheduleSave);
    });
    $('sb-title').addEventListener('input', scheduleSave);

    $('sb-items').addEventListener('input', onItemInput);
    $('sb-items').addEventListener('change', onItemInput);
    $('sb-items').addEventListener('click', onItemClick);

    $('sb-items').addEventListener('dragstart', function (event) {
      var card = event.target.closest('.sb-card');
      if (!card) return;
      state.dragId = card.getAttribute('data-id');
      card.classList.add('drag');
    });
    $('sb-items').addEventListener('dragend', function (event) {
      var card = event.target.closest('.sb-card');
      if (card) card.classList.remove('drag');
      state.dragId = null;
    });
    $('sb-items').addEventListener('dragover', function (event) {
      if (state.dragId) event.preventDefault();
    });
    $('sb-items').addEventListener('drop', function (event) {
      if (!state.dragId) return;
      event.preventDefault();
      var target = event.target.closest('.sb-card');
      if (!target) return;
      var items = state.bundle.project.items;
      var from = items.findIndex(function (item) { return item.id === state.dragId; });
      var to = items.findIndex(function (item) { return item.id === target.getAttribute('data-id'); });
      if (from < 0 || to < 0 || from === to) return;
      var copy = items.slice();
      var moved = copy.splice(from, 1)[0];
      copy.splice(to, 0, moved);
      state.bundle.project.items = copy;
      renderItems();
      scheduleSave();
    });

    $('sb-new').addEventListener('click', async function () {
      try {
        var created = await request('/projects', { method: 'POST', body: JSON.stringify({ title: 'فيديو جديد' }) });
        state.projects = await request('/projects');
        applyBundle(created, true);
        try { window.localStorage.setItem('videoai.storyboard.project', created.project.id); } catch (error) { /* ignore */ }
      } catch (error) {
        toast('تعذّر إنشاء مشروع: ' + error.message);
      }
    });

    $('sb-project-select').addEventListener('change', function (event) {
      if (event.target.value) loadProject(event.target.value).catch(function (error) { toast(error.message); });
    });

    $('sb-preview').addEventListener('click', async function () {
      if (!projectId()) return;
      if (!state.bundle.project.items.length) return toast('أضف صورًا أولًا.');
      setBusy(true);
      toast('جارٍ إنشاء معاينة سريعة…');
      try {
        await save();
        var data = await request('/projects/' + projectId() + '/preview', { method: 'POST' });
        var video = $('sb-video');
        video.src = data.url;
        $('sb-modal').classList.add('show');
        video.play().catch(function () { /* autoplay may be blocked */ });
      } catch (error) {
        toast('تعذّر إنشاء المعاينة: ' + error.message);
      } finally {
        setBusy(false);
      }
    });

    $('sb-modal-close').addEventListener('click', function () {
      $('sb-video').pause();
      $('sb-modal').classList.remove('show');
    });

    $('sb-render').addEventListener('click', async function () {
      if (!projectId()) return;
      if (!state.bundle.project.items.length) return toast('أضف صورًا أولًا.');
      setBusy(true);
      toast('جارٍ بدء الإنشاء…');
      try {
        await save();
        var data = await request('/projects/' + projectId() + '/render', { method: 'POST' });
        toast('تم بدء الإنشاء. سيتم تحويلك لصفحة المهمة.');
        window.setTimeout(function () { window.location.href = data.statusPageUrl; }, 900);
      } catch (error) {
        toast('تعذّر بدء الإنشاء: ' + error.message);
        setBusy(false);
      }
    });
  }

  wire();
  boot().catch(function (error) { toast('تعذّر تحميل الصفحة: ' + error.message); });
})();
`;

    return layout(
        `فيديو من صورك | ${PROJECT_NAME}`,
        body,
        {
            robots: 'noindex, nofollow',
            cspNonce,
            lang: 'ar',
            dir: 'rtl',
            description: 'إنشاء فيديو من مجموعة صور: ترتيب، حركة، انتقالات، وتعليق صوتي محلي بدون إنترنت.',
        },
        script,
    );
}
