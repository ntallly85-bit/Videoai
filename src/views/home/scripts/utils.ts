export function utilityFunctions(): string {
    return `
// ─── Utility Functions ─────────────────────────────────────────────────────────

function setMessage(element, text, isSuccess) {
    if (!element) return;
    element.hidden = false;
    element.textContent = text;
    element.classList.toggle('success', Boolean(isSuccess));
}

function estimateWordCount(text) {
    return text.trim() ? text.trim().split(/\\s+/).filter(Boolean).length : 0;
}

function estimateSceneCount(text) {
    const visualCount = (text.match(/\\[visual:/ig) || []).length;
    const paragraphCount = text.split(/\\n+/).map(function (line) { return line.trim(); }).filter(Boolean).length;
    return Math.max(visualCount, Math.min(Math.max(paragraphCount, 1), 12));
}

function estimateDurationSeconds(text) {
    const words = estimateWordCount(text);
    return words === 0 ? 0 : Math.max(5, Math.round(words / 2.6));
}

function updateScriptMetrics() {
    const field = document.getElementById('script');
    const metrics = document.getElementById('script-metrics');
    if (!field || !metrics) return;
    const text = field.value || '';
    const words = estimateWordCount(text);
    const scenes = estimateSceneCount(text);
    const seconds = estimateDurationSeconds(text);
    const format = function (value) { return Number(value).toLocaleString('ar-EG'); };
    metrics.innerHTML =
        '<span class="helper-badge">' + format(words) + ' كلمة</span>' +
        '<span class="metric-dot">·</span>' +
        '<span class="helper-badge">~' + format(scenes) + ' مشهد</span>' +
        '<span class="metric-dot">·</span>' +
        '<span class="helper-badge">~' + format(seconds) + ' ثانية</span>';
}
`;
}
