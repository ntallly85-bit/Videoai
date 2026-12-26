export function librarySection(cards: string): string {
    return `
    <!-- ═══════════════════════════════════════════════════════════════════════
         VIDEO LIBRARY
         ═══════════════════════════════════════════════════════════════════════ -->
    <section id="recent-videos" class="panel">
        <div class="panel-head">
            <div>
                <span class="eyebrow">المكتبة</span>
                <h2>أرشيف الفيديوهات</h2>
                <p class="muted">يُحفظ كل فيديو مكتمل هنا تلقائيًا.</p>
            </div>
        </div>
        <div class="library-controls" role="search">
            <label class="sr-only" for="library-search">ابحث بعنوان الفيديو</label>
            <input id="library-search" type="search" placeholder="ابحث بعنوان الفيديو" autocomplete="off">
            <label class="sr-only" for="library-sort">ترتيب الفيديوهات</label>
            <select id="library-sort"><option value="newest">الأحدث أولاً</option><option value="oldest">الأقدم أولاً</option></select>
            <label class="sr-only" for="library-status-filter">تصفية حسب الحالة</label>
            <select id="library-status-filter"><option value="all">كل الحالات</option><option value="pending">في الانتظار</option><option value="processing">قيد الإنتاج</option><option value="awaiting_review">بانتظار المراجعة</option><option value="cancelling">جارٍ الإلغاء</option><option value="cancelled">ملغى</option><option value="completed">مكتمل</option><option value="failed">فشل</option></select>
            <button id="library-refresh" type="button" class="button button-secondary">تحديث القائمة</button>
        </div>
        <p id="library-feedback" class="muted" role="status" aria-live="polite"></p>
        <div id="library-cards" class="cards">${cards}</div>
        <nav id="library-pagination" class="library-pagination" aria-label="ترقيم صفحات المكتبة"></nav>
    </section>`;
}
