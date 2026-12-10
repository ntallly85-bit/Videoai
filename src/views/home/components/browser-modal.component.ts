export function browserModalComponent(): string {
    return `
    <!-- ═══════════════════════════════════════════════════════════════════════
         FILE BROWSER MODAL
         ═══════════════════════════════════════════════════════════════════════ -->
    <div id="browser-modal" class="browser-modal" dir="rtl" lang="ar">
        <div class="browser-content">
            <div class="browser-sidebar">
                <div class="sidebar-section">
                    <div class="sidebar-title">الوصول السريع</div>
                    <div id="quick-access-list" class="stack" style="gap:4px">
                        <!-- JS populated -->
                    </div>
                </div>
                <div class="sidebar-section">
                    <div class="sidebar-title">الأقراص / هذا الجهاز</div>
                    <div id="drives-list" class="stack" style="gap:4px">
                        <!-- JS populated -->
                    </div>
                </div>
            </div>
            <div class="browser-main">
                <div class="browser-header">
                    <h3 id="browser-title">اختر ملفًا</h3>
                    <div class="row">
                        <button type="button" id="browser-up-btn" class="ghost" title="الرجوع مستوى واحدًا">⤴ أعلى</button>
                        <button type="button" id="browser-close-btn" class="secondary">✕</button>
                    </div>
                </div>
                <div class="browser-path-wrapper">
                    <input id="browser-path" class="browser-path" placeholder="اكتب مسار المجلد..." title="اكتب المسار ثم اضغط Enter" dir="ltr">
                    <button type="button" id="browser-go-btn" class="secondary" style="padding:6px 12px;margin-inline-start:8px">انتقال</button>
                </div>
                <div id="browser-list" class="browser-list"></div>
                <div class="browser-footer">
                    <button type="button" id="browser-cancel-btn" class="secondary">إلغاء</button>
                </div>
            </div>
        </div>
    </div>`;
}
