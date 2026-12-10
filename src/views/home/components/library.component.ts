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
        <div class="cards">${cards}</div>
    </section>`;
}
