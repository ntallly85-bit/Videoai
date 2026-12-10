export function voiceLogic(): string {
    return `
// ─── Voice Management ───────────────────────────────────────────────────────────

const studioVoiceLabels = {
    arabic: 'العربية',
    english: 'الإنجليزية',
    french: 'الفرنسية',
    german: 'الألمانية',
    spanish: 'الإسبانية',
    italian: 'الإيطالية',
    turkish: 'التركية',
    hindi: 'الهندية',
    urdu: 'الأردية',
    chinese: 'الصينية',
    japanese: 'اليابانية',
    korean: 'الكورية',
    russian: 'الروسية',
    portuguese: 'البرتغالية',
    dutch: 'الهولندية',
    polish: 'البولندية',
    swedish: 'السويدية',
    danish: 'الدنماركية',
    norwegian: 'النرويجية',
    finnish: 'الفنلندية',
    greek: 'اليونانية',
    czech: 'التشيكية',
    romanian: 'الرومانية',
    hungarian: 'المجرية',
    ukrainian: 'الأوكرانية',
    indonesian: 'الإندونيسية',
    malay: 'الماليزية',
    thai: 'التايلاندية',
    vietnamese: 'الفيتنامية',
    hebrew: 'العبرية',
    persian: 'الفارسية'
};

function studioVoiceLanguage(code) {
    return studioVoiceLabels[String(code || '').toLowerCase()] || (localeNames && localeNames[code]) || code || 'لغة أخرى';
}

function studioVoiceGender(gender) {
    return String(gender || '').toLowerCase() === 'female' ? 'أنثى' : 'ذكر';
}

function renderVoices() {
    const select = document.getElementById('voice');
    const hint = document.getElementById('voice-hint');
    const language = document.getElementById('language');
    if (!select) return;
    select.innerHTML = '<option value="">اختر صوتًا</option>';
    const selectedLang = language ? (language.value || '').toLowerCase() : '';
    let results = 0;

    if (!allVoices || !Object.keys(allVoices).length) {
        if (hint) hint.textContent = 'سيتم استخدام قائمة الأصوات المدمجة حتى يتم تحميل الأصوات الديناميكية.';
        return;
    }

    Object.entries(allVoices)
        .sort(function (a, b) {
            return studioVoiceLanguage(a[0]).localeCompare(studioVoiceLanguage(b[0]), 'ar');
        })
        .forEach(function (entry) {
            const lang = entry[0];
            const voices = entry[1];
            const friendlyLang = studioVoiceLanguage(lang);
            if (selectedLang) {
                const code = String(lang).toLowerCase();
                const isMatch = code === selectedLang ||
                    code.startsWith(selectedLang.slice(0, 2)) ||
                    friendlyLang.toLowerCase().includes(selectedLang);
                if (!isMatch) return;
            }
            if (!Array.isArray(voices) || !voices.length) return;
            const group = document.createElement('optgroup');
            group.label = friendlyLang;
            voices.forEach(function (voice) {
                const option = document.createElement('option');
                option.value = voice.name;
                option.textContent = voice.name + ' (' + studioVoiceGender(voice.gender) + ')';
                group.appendChild(option);
            });
            select.appendChild(group);
            results += voices.length;
        });

    if (hint) {
        if (!results) {
            hint.textContent = 'لا توجد أصوات متاحة لهذه اللغة. جرّب لغة أخرى أو اتركها تلقائية.';
        } else {
            const selectedText = language && language.selectedIndex >= 0
                ? language.options[language.selectedIndex].textContent
                : 'كل اللغات';
            hint.textContent = results + ' صوتًا متاحًا لـ' + selectedText + '.';
        }
    }
}

async function loadAllVoices() {
    const hint = document.getElementById('voice-hint');
    const language = document.getElementById('language');
    try {
        const response = await fetch('/api/voices');
        const json = await response.json();
        if (json.success) {
            allVoices = json.data;
            Object.keys(allVoices)
                .map(function (lang) { return { code: lang, name: studioVoiceLanguage(lang) }; })
                .sort(function (a, b) { return a.name.localeCompare(b.name, 'ar'); })
                .forEach(function (lang) {
                    if (!language) return;
                    const exists = Array.prototype.some.call(language.options, function (option) {
                        return option.value === lang.code;
                    });
                    if (!exists) {
                        const option = document.createElement('option');
                        option.value = lang.code;
                        option.textContent = lang.name;
                        language.appendChild(option);
                    }
                });
            renderVoices();
            const total = Object.values(allVoices).reduce(function (count, list) {
                return count + (Array.isArray(list) ? list.length : 0);
            }, 0);
            if (hint) hint.textContent = 'تم تحميل ' + total + ' صوتًا ديناميكيًا.';
        }
    } catch (error) {
        console.error('Failed to load voices', error);
        if (hint) hint.textContent = 'تعذّر تحميل الأصوات الديناميكية الآن. يمكنك استخدام القائمة المدمجة والمتابعة.';
    }
}
`;
}
