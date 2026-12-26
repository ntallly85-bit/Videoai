export function libraryLogic(): string {
    return `
(function () {
    var cards = document.getElementById('library-cards');
    var search = document.getElementById('library-search');
    var sort = document.getElementById('library-sort');
    var statusFilter = document.getElementById('library-status-filter');
    var refresh = document.getElementById('library-refresh');
    var feedback = document.getElementById('library-feedback');
    var pagination = document.getElementById('library-pagination');
    if (!cards || !search || !sort || !statusFilter || !refresh || !feedback || !pagination) return;

    var videos = [];
    var page = 1;
    var pageSize = 9;
    var loading = false;

    function makeLink(label, href, className, download) {
        var link = document.createElement('a');
        link.textContent = label;
        link.href = href;
        link.className = className;
        if (download) link.setAttribute('download', '');
        return link;
    }

    function createCard(video) {
        var card = document.createElement('article');
        card.className = 'card';
        var thumbLink = makeLink('', video.watchUrl || ('/videos/' + encodeURIComponent(video.id)), 'thumb', false);
        if (video.thumbnailUrl) {
            thumbLink.style.backgroundImage = 'url(' + JSON.stringify(video.thumbnailUrl) + ')';
            thumbLink.setAttribute('aria-label', 'مشاهدة ' + (video.title || 'الفيديو'));
        }
        card.appendChild(thumbLink);

        var body = document.createElement('div');
        body.className = 'card-body';
        var title = document.createElement('h3');
        title.textContent = video.title || 'فيديو بلا عنوان';
        body.appendChild(title);
        var status = document.createElement('p');
        status.className = 'muted';
        var statusLabels = { pending: 'في الانتظار', processing: 'قيد الإنتاج', awaiting_review: 'بانتظار المراجعة', cancelling: 'جارٍ الإلغاء', cancelled: 'ملغى', completed: 'مكتمل', failed: 'فشل' };
        var state = video.status || 'completed';
        status.textContent = (video.orientation === 'landscape' ? 'أفقي' : 'عمودي') + ' · ' + (statusLabels[state] || state);
        body.appendChild(status);
        if (state !== 'completed' && Number.isFinite(Number(video.progress))) {
            var progress = document.createElement('p');
            progress.className = 'muted';
            progress.textContent = 'التقدم: ' + Math.max(0, Math.min(100, Number(video.progress))) + '%';
            body.appendChild(progress);
        }
        var details = document.createElement('div');
        details.className = 'row';
        if (Number(video.durationSeconds) > 0) {
            var duration = document.createElement('span');
            duration.className = 'pill';
            duration.textContent = Math.round(Number(video.durationSeconds)) + ' ثانية';
            details.appendChild(duration);
        }
        var date = document.createElement('span');
        date.className = 'pill';
        var parsedDate = new Date(video.createdAt);
        date.textContent = Number.isNaN(parsedDate.getTime()) ? '' : parsedDate.toLocaleString('ar-EG');
        details.appendChild(date);
        body.appendChild(details);

        var actions = document.createElement('div');
        actions.className = 'row library-actions';
        var canPlay = state === 'completed' && video.fileAvailable !== false;
        if (canPlay) {
            actions.appendChild(makeLink('مشاهدة', video.watchUrl || ('/videos/' + encodeURIComponent(video.id)), 'button button-primary', false));
            if (video.downloadUrl) actions.appendChild(makeLink('تنزيل', video.downloadUrl, 'button button-secondary', true));
        }
        actions.appendChild(makeLink('التفاصيل', video.detailsUrl || video.watchUrl || ('/videos/' + encodeURIComponent(video.id)), 'button button-secondary', false));
        body.appendChild(actions);
        card.appendChild(body);
        return card;
    }

    function render() {
        var query = String(search.value || '').trim().toLocaleLowerCase();
        var filtered = videos.filter(function (video) {
            var matchesTitle = String(video.title || '').toLocaleLowerCase().indexOf(query) !== -1;
            var matchesStatus = statusFilter.value === 'all' || (video.status || 'completed') === statusFilter.value;
            return matchesTitle && matchesStatus;
        });
        filtered.sort(function (left, right) {
            var delta = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
            return sort.value === 'oldest' ? delta : -delta;
        });
        var totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
        page = Math.min(page, totalPages);
        while (cards.firstChild) cards.removeChild(cards.firstChild);

        if (filtered.length === 0) {
            var empty = document.createElement('div');
            empty.className = 'empty-state';
            var heading = document.createElement('h3');
            heading.textContent = query ? 'لا توجد نتائج مطابقة' : 'لا توجد فيديوهات في المكتبة بعد';
            empty.appendChild(heading);
            var message = document.createElement('p');
            message.className = 'muted';
            message.textContent = query ? 'جرّب عبارة بحث أخرى.' : 'ستظهر مهامك وفيديوهاتك هنا تلقائياً.';
            empty.appendChild(message);
            cards.appendChild(empty);
        } else {
            filtered.slice((page - 1) * pageSize, page * pageSize).forEach(function (video) {
                cards.appendChild(createCard(video));
            });
        }

        while (pagination.firstChild) pagination.removeChild(pagination.firstChild);
        if (totalPages > 1) {
            var previous = document.createElement('button');
            previous.type = 'button';
            previous.className = 'button button-secondary';
            previous.textContent = 'السابق';
            previous.disabled = page <= 1;
            previous.addEventListener('click', function () { page -= 1; render(); });
            pagination.appendChild(previous);
            var label = document.createElement('span');
            label.className = 'muted';
            label.textContent = 'صفحة ' + page + ' من ' + totalPages;
            pagination.appendChild(label);
            var next = document.createElement('button');
            next.type = 'button';
            next.className = 'button button-secondary';
            next.textContent = 'التالي';
            next.disabled = page >= totalPages;
            next.addEventListener('click', function () { page += 1; render(); });
            pagination.appendChild(next);
        }
        if (videos.length > 0) feedback.textContent = 'عدد عناصر المكتبة: ' + filtered.length;
    }

    async function loadVideos() {
        if (loading) return;
        loading = true;
        refresh.disabled = true;
        if (videos.length === 0) feedback.textContent = 'جارٍ تحميل المكتبة…';
        try {
            var response = await fetch('/api/videos', { cache: 'no-store', headers: { Accept: 'application/json' } });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            var payload = await response.json();
            var rows = payload && payload.success === true ? payload.data : payload;
            if (!Array.isArray(rows)) throw new Error('Invalid video list response');
            videos = rows;
            page = 1;
            render();
        } catch (error) {
            feedback.textContent = 'تعذّر تحديث مكتبة الفيديوهات. ستبقى النتائج السابقة معروضة.';
            console.error('Unable to refresh video library', error);
            if (videos.length === 0) render();
        } finally {
            loading = false;
            refresh.disabled = false;
        }
    }

    search.addEventListener('input', function () { page = 1; render(); });
    sort.addEventListener('change', function () { page = 1; render(); });
    statusFilter.addEventListener('change', function () { page = 1; render(); });
    refresh.addEventListener('click', loadVideos);
    loadVideos();
    window.setInterval(function () {
        if (!document.hidden) loadVideos();
    }, 30000);
})();
`;
}
