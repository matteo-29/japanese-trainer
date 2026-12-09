// TRAGEN SIE HIER IHRE GOOGLE APPS SCRIPT URL EIN
const SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxuRUhweiYah6225ru9sL8UU3WLhzfooa-71B5S7jZD_idOD3-c80BNtkj_HQb2DmqMwg/exec';

const KATEGORIEN = ['Business/Arbeit','Reise','Zu Hause','Doktor','Familie','Essen','Schule','Freizeit','Alltag','Sonstiges'];

let faelligeAufgaben = [];
let alleVokabeln = [];
let vokabelIndex = 0;
let aktuelleZeile = 0;
let richtung = 0;
let loesung = "";
let aktiveKategorie = null;

// ---------- JLPT-Level, Häufigkeit und Abfrage-Filter ----------
const ALLE_KATEGORIEN = 'Alle Kategorien';
const JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'];
const STUFEN = ['5', '4', '3', '2', '1'];
const FELD_JLPT = 'JLPT';
const FELD_PRUEFUNG = 'Haeufigkeit Pruefung';
const FELD_ALLTAG = 'Haeufigkeit Alltag';
const SETTINGS_KEY = 'japTrainerSettings';
const NEU_HEUTE_KEY = 'japTrainerNeuHeute';
const DEFAULT_SETTINGS = {
    jlpt: [...JLPT_LEVELS, 'ohne'],
    pruefung: [...STUFEN, 'ohne'],
    alltag: [...STUFEN, 'ohne'],
    neuProTag: 10
};
const VERZEICHNIS_SEITE = 50;
let verzeichnisLimit = VERZEICHNIS_SEITE;

function loadSettings() {
    try {
        const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
        return { ...DEFAULT_SETTINGS, ...saved };
    } catch (e) {
        return { ...DEFAULT_SETTINGS };
    }
}
let settings = loadSettings();

function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// Datum in der Zeitzone des Geräts. toISOString() liefert UTC und wäre in Japan
// bis 9 Uhr morgens noch der Vortag.
function lokalesDatum(date) {
    const pad = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function heuteIso() {
    return lokalesDatum(new Date());
}

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function getJlpt(vok) {
    const raw = String(vok[FELD_JLPT] ?? '').trim().toUpperCase();
    if (JLPT_LEVELS.includes(raw)) return raw;
    if (/^[1-5]$/.test(raw)) return 'N' + raw;
    return '';
}

function getStufe(vok, feld) {
    const n = parseInt(vok[feld], 10);
    return n >= 1 && n <= 5 ? String(n) : '';
}

function passtFilter(vok) {
    return settings.jlpt.includes(getJlpt(vok) || 'ohne')
        && settings.pruefung.includes(getStufe(vok, FELD_PRUEFUNG) || 'ohne')
        && settings.alltag.includes(getStufe(vok, FELD_ALLTAG) || 'ohne');
}

function inAktiverKategorie(vok) {
    return !aktiveKategorie || aktiveKategorie === ALLE_KATEGORIEN || normalizeKategorie(vok['Kategorie']) === aktiveKategorie;
}

// Ein Wort ohne "Naechste Abfrage" wurde noch nie gelernt
function istNeu(vok) {
    return !vok['Naechste Abfrage'];
}

function getNeuHeute() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(NEU_HEUTE_KEY)); } catch (e) { saved = null; }
    if (!saved || saved.date !== heuteIso() || !Array.isArray(saved.rows)) saved = { date: heuteIso(), rows: [] };
    return saved;
}

function postToScript(payload) {
    return fetch(SCRIPT_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
    });
}

// Holt bis zum Tageslimit neue Wörter (passend zu Filter und Kategorie) in die Abfrage
function neueWoerterEinfuehren() {
    const neuHeute = getNeuHeute();
    const limit = Math.max(0, parseInt(settings.neuProTag, 10) || 0);
    const frei = limit - neuHeute.rows.length;
    if (frei <= 0) return 0;

    const kandidaten = alleVokabeln
        .filter(v => istNeu(v) && inAktiverKategorie(v) && passtFilter(v))
        .sort((a, b) => (Number(getStufe(b, FELD_PRUEFUNG)) - Number(getStufe(a, FELD_PRUEFUNG)))
            || (Number(getStufe(b, FELD_ALLTAG)) - Number(getStufe(a, FELD_ALLTAG)))
            || (a.rowIndex - b.rowIndex))
        .slice(0, frei);

    const heute = heuteIso();
    kandidaten.forEach(vok => {
        vok['Naechste Abfrage'] = heute;
        vok['Fach'] = 1;
        neuHeute.rows.push(vok.rowIndex);
        postToScript({ rowIndex: vok.rowIndex, fach: 1, naechsteAbfrage: heute });
    });
    localStorage.setItem(NEU_HEUTE_KEY, JSON.stringify(neuHeute));
    return kandidaten.length;
}

function jlptOptions(selected = '') {
    return `<option value="">–</option>` + JLPT_LEVELS.map(l => `<option value="${l}" ${l === selected ? 'selected' : ''}>${l}</option>`).join('');
}

function stufeOptions(selected = '') {
    return `<option value="">–</option>` + STUFEN.map(s => `<option value="${s}" ${s === selected ? 'selected' : ''}>${s}</option>`).join('');
}

function fillLevelSelects() {
    const set = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
    set('addJlpt', jlptOptions());
    set('addPruefung', stufeOptions());
    set('addAlltag', stufeOptions());
    const filter = document.getElementById('verzeichnisJlpt');
    if (filter && !filter.options.length) {
        filter.innerHTML = '<option value="">Alle Level</option>' + JLPT_LEVELS.map(l => `<option value="${l}">${l}</option>`).join('') + '<option value="ohne">ohne Level</option>';
    }
}

function renderFilterChips(containerId, werte, labels, key) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = werte.map((w, i) => `
        <label class="chip ${settings[key].includes(w) ? 'chip-on' : ''}">
            <input type="checkbox" value="${w}" ${settings[key].includes(w) ? 'checked' : ''}>${labels[i]}
        </label>`).join('');
    container.querySelectorAll('input').forEach(input => {
        input.addEventListener('change', () => {
            settings[key] = [...container.querySelectorAll('input:checked')].map(i => i.value);
            input.parentElement.classList.toggle('chip-on', input.checked);
            saveSettings();
            updateFilterInfo();
        });
    });
}

function renderEinstellungen() {
    renderFilterChips('filterJlpt', [...JLPT_LEVELS, 'ohne'], [...JLPT_LEVELS, 'ohne Level'], 'jlpt');
    const stufenLabels = ['5 sehr häufig', '4', '3', '2', '1 selten', 'ohne Angabe'];
    renderFilterChips('filterPruefung', [...STUFEN, 'ohne'], stufenLabels, 'pruefung');
    renderFilterChips('filterAlltag', [...STUFEN, 'ohne'], stufenLabels, 'alltag');
    document.getElementById('neuProTag').value = settings.neuProTag;
    updateFilterInfo();
}

function updateFilterInfo() {
    const info = document.getElementById('filterInfo');
    if (!info) return;
    if (alleVokabeln.length === 0) {
        info.textContent = 'Vokabeln werden geladen...';
        return;
    }
    const passend = alleVokabeln.filter(passtFilter);
    const neu = passend.filter(istNeu).length;
    const heute = getNeuHeute().rows.length;
    info.innerHTML = `Passende Wörter: <b>${passend.length}</b> von ${alleVokabeln.length}<br>`
        + `Davon noch nie gelernt: ${neu}<br>`
        + `Heute neu eingeführt: ${heute} von ${settings.neuProTag}`;
}

function normalizeKategorie(value) {
    const raw = (value || '').toString().trim();
    if (!raw) return 'Sonstiges';
    const lower = raw.toLowerCase();
    const map = {
        'business': 'Business/Arbeit',
        'arbeit': 'Business/Arbeit',
        'business/arbeit': 'Business/Arbeit',
        'reise': 'Reise',
        'zu hause': 'Zu Hause',
        'doktor': 'Doktor',
        'familie': 'Familie',
        'essen': 'Essen',
        'schule': 'Schule',
        'freizeit': 'Freizeit',
        'alltag': 'Alltag',
        'sonstiges': 'Sonstiges'
    };
    return KATEGORIEN.includes(raw) ? raw : (map[lower] || 'Sonstiges');
}

function buildKategorieOptions(selected = 'Sonstiges') {
    return KATEGORIEN.map(k => `<option value="${k}" ${k === selected ? 'selected' : ''}>${k}</option>`).join('');
}

function fillKategorieSelects() {
    const addSelect = document.getElementById('addKategorie');
    const editSelect = document.getElementById('editKategorie');
    if (addSelect) addSelect.innerHTML = buildKategorieOptions('Sonstiges');
    if (editSelect) editSelect.innerHTML = buildKategorieOptions('Sonstiges');
}

// Zählt nur Wörter, die zum Abfrage-Filter passen
function getKategorieCounts() {
    const counts = Object.fromEntries([ALLE_KATEGORIEN, ...KATEGORIEN].map(k => [k, 0]));
    alleVokabeln.forEach(vok => {
        if (!passtFilter(vok)) return;
        const kat = normalizeKategorie(vok['Kategorie']);
        if (counts[kat] === undefined) counts[kat] = 0;
        counts[kat] += 1;
        counts[ALLE_KATEGORIEN] += 1;
    });
    return counts;
}

function renderKategorieGrid() {
    const grid = document.getElementById('categoryGrid');
    if (!grid) return;
    const counts = getKategorieCounts();
    grid.innerHTML = [ALLE_KATEGORIEN, ...KATEGORIEN].map(k => `
        <button class="category-tile" data-kategorie="${k}" type="button">
            <div class="category-title">${k}</div>
            <div class="category-count">${counts[k] || 0} Wörter im Filter</div>
        </button>
    `).join('');

    grid.querySelectorAll('[data-kategorie]').forEach(btn => {
        btn.addEventListener('click', () => {
            aktiveKategorie = btn.dataset.kategorie;
            vokabeltrainerStarten();
        });
    });
}

function updateActiveCategoryLabel() {
    const label = document.getElementById('activeCategoryLabel');
    if (!label) return;
    if (!aktiveKategorie) {
        label.style.display = 'none';
        label.textContent = '';
        return;
    }
    label.style.display = 'block';
    label.textContent = `Aktive Kategorie: ${aktiveKategorie}`;
}

function prepareLearningStart() {
    const categorySelection = document.getElementById('categorySelection');
    const loadingMsg = document.getElementById('loadingMsg');
    const trainerApp = document.getElementById('trainerApp');
    if (trainerApp) trainerApp.style.display = 'none';
    if (loadingMsg) loadingMsg.style.display = 'none';
    if (alleVokabeln.length === 0) {
        if (loadingMsg) loadingMsg.style.display = 'block';
        loadVocabulary(true);
        return;
    }
    renderKategorieGrid();
    updateActiveCategoryLabel();
    if (categorySelection) categorySelection.style.display = 'block';
}

document.addEventListener('DOMContentLoaded', () => {
    let deferredPrompt;
    const installBtn = document.getElementById('btnInstall');

    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch((err) => console.log('ServiceWorker fehlgeschlagen:', err));
    }

    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;
        if (installBtn) installBtn.style.display = 'block';
    });

    if (installBtn) {
        installBtn.addEventListener('click', async () => {
            if (deferredPrompt) {
                deferredPrompt.prompt();
                await deferredPrompt.userChoice;
                deferredPrompt = null;
                installBtn.style.display = 'none';
            }
        });
    }

    window.addEventListener('appinstalled', () => {
        if (installBtn) installBtn.style.display = 'none';
        deferredPrompt = null;
    });

    const viewMenu = document.getElementById('viewMenu');
    const viewLernen = document.getElementById('viewLernen');
    const viewFortschritt = document.getElementById('viewFortschritt');
    const viewVerzeichnis = document.getElementById('viewVerzeichnis');
    const viewEinstellungen = document.getElementById('viewEinstellungen');
    const btnBackToMenu = document.getElementById('btnBackToMenu');

    function showView(view) {
        viewMenu.style.display = 'none';
        viewLernen.style.display = 'none';
        viewFortschritt.style.display = 'none';
        viewVerzeichnis.style.display = 'none';
        viewEinstellungen.style.display = 'none';
        view.style.display = 'block';
        btnBackToMenu.style.display = view === viewMenu ? 'none' : 'block';
    }

    btnBackToMenu.addEventListener('click', () => {
        aktiveKategorie = null;
        updateActiveCategoryLabel();
        showView(viewMenu);
    });

    document.getElementById('btnStartLernen').addEventListener('click', () => {
        showView(viewLernen);
        prepareLearningStart();
    });

    document.getElementById('btnLernfortschritt').addEventListener('click', () => {
        showView(viewFortschritt);
        if (alleVokabeln.length === 0) loadVocabulary().then(renderFortschrittChart);
        else renderFortschrittChart();
    });

    document.getElementById('btnWorterverzeichnis').addEventListener('click', () => {
        showView(viewVerzeichnis);
        if (alleVokabeln.length === 0) loadVocabulary().then(renderWorterverzeichnis);
        else renderWorterverzeichnis();
    });

    document.getElementById('btnEinstellungen').addEventListener('click', () => {
        showView(viewEinstellungen);
        renderEinstellungen();
        if (alleVokabeln.length === 0) loadVocabulary().then(updateFilterInfo);
    });

    document.getElementById('neuProTag').addEventListener('change', (e) => {
        const n = Math.min(50, Math.max(0, parseInt(e.target.value, 10) || 0));
        e.target.value = n;
        settings.neuProTag = n;
        saveSettings();
        updateFilterInfo();
    });

    document.getElementById('btnFilterReset').addEventListener('click', () => {
        settings = { ...DEFAULT_SETTINGS, neuProTag: settings.neuProTag };
        saveSettings();
        renderEinstellungen();
    });

    let sucheTimer = null;
    document.getElementById('verzeichnisSuche').addEventListener('input', () => {
        clearTimeout(sucheTimer);
        sucheTimer = setTimeout(() => renderWorterverzeichnis(), 250);
    });
    document.getElementById('verzeichnisJlpt').addEventListener('change', () => renderWorterverzeichnis());
    document.getElementById('btnMehrWoerter').addEventListener('click', () => {
        verzeichnisLimit += VERZEICHNIS_SEITE;
        renderWorterverzeichnis(false);
    });

    // JLPT-Level und Häufigkeit direkt in der Liste ändern
    document.getElementById('worterListe').addEventListener('change', (e) => {
        const select = e.target.closest('select[data-feld]');
        if (!select) return;
        const card = select.closest('[data-row]');
        const rowIndex = parseInt(card.dataset.row, 10);
        const vok = alleVokabeln.find(v => v.rowIndex === rowIndex);
        if (!vok) return;
        vok[select.dataset.feld] = select.value;
        const status = card.querySelector('.level-status');
        status.textContent = 'Speichere...';
        status.style.color = 'var(--text-muted)';
        postToScript({
            action: 'setLevels',
            rowIndex,
            jlpt: getJlpt(vok),
            haeufigkeitPruefung: getStufe(vok, FELD_PRUEFUNG),
            haeufigkeitAlltag: getStufe(vok, FELD_ALLTAG)
        }).then(() => {
            status.textContent = 'Gespeichert';
            status.style.color = 'var(--success)';
        }).catch(() => {
            status.textContent = 'Fehler beim Speichern';
            status.style.color = 'var(--danger)';
        });
    });

    let startY = 0;
    let ptrContainer = document.getElementById('ptr');
    let isPulling = false;

    window.addEventListener('touchstart', (e) => {
        if (window.scrollY === 0) {
            startY = e.touches[0].clientY;
            isPulling = true;
            ptrContainer.style.transition = 'none';
        }
    }, { passive: true });

    window.addEventListener('touchmove', (e) => {
        if (!isPulling) return;
        let y = e.touches[0].clientY;
        let deltaY = y - startY;

        if (deltaY > 0 && window.scrollY === 0) {
            if (e.cancelable) e.preventDefault();
            let height = Math.min(deltaY * 0.4, 80);
            ptrContainer.style.height = height + 'px';
            ptrContainer.innerHTML = height > 50 ? '🔄 Loslassen zum Aktualisieren' : '⬇️ Zum Aktualisieren ziehen...';
        }
    }, { passive: false });

    window.addEventListener('touchend', () => {
        if (!isPulling) return;
        isPulling = false;
        ptrContainer.style.transition = 'height 0.3s ease';
        let currentHeight = parseInt(ptrContainer.style.height || '0');

        if (currentHeight > 50) {
            ptrContainer.style.height = '50px';
            ptrContainer.innerHTML = '<div class="spinner" style="width:20px;height:20px;border-width:3px;margin:0 10px 0 0;"></div> Daten laden...';
            loadVocabulary().then(() => {
                if (document.getElementById('viewVerzeichnis').style.display === 'block') {
                    renderWorterverzeichnis();
                } else if (document.getElementById('viewFortschritt').style.display === 'block') {
                    renderFortschrittChart();
                } else if (document.getElementById('viewLernen').style.display === 'block') {
                    prepareLearningStart();
                } else if (document.getElementById('viewEinstellungen').style.display === 'block') {
                    updateFilterInfo();
                }
                setTimeout(() => { ptrContainer.style.height = '0px'; }, 500);
            });
        } else {
            ptrContainer.style.height = '0px';
        }
    });

    document.getElementById('btnCheck').addEventListener('click', function() {
        if (richtung === 0) {
            setzeUmbrechbarenText(document.getElementById('modalLoesung'), loesung);
            document.getElementById('modalAuswertung').style.display = 'block';
        } else {
            if (this.innerText === 'Weiter') {
                this.innerText = 'Prüfen';
                document.getElementById('translation').disabled = false;
                verarbeiteAntwort(false);
                return;
            }
            let eingabe = document.getElementById('translation').value.trim();
            if (eingabe === '') return;

            let vok = faelligeAufgaben[vokabelIndex].data;
            if (eingabe === loesung || eingabe === vok['Furigana']) {
                document.getElementById('feedback').innerText = 'Richtig!';
                document.getElementById('feedback').style.color = 'var(--success)';
                setTimeout(() => verarbeiteAntwort(true), 1000);
            } else {
                document.getElementById('feedback').innerText = `Falsch! Richtig ist:
${vok['Furigana'] ? vok['Furigana'] : ''}
${loesung}`;
                document.getElementById('feedback').style.color = 'var(--danger)';
                document.getElementById('translation').disabled = true;
                this.innerText = 'Weiter';
            }
        }
    });

    document.getElementById('btnModalGewusst').addEventListener('click', () => {
        document.getElementById('modalAuswertung').style.display = 'none';
        verarbeiteAntwort(true);
    });

    document.getElementById('btnModalFalsch').addEventListener('click', () => {
        document.getElementById('modalAuswertung').style.display = 'none';
        verarbeiteAntwort(false);
    });

    document.getElementById('btnFurigana').addEventListener('click', () => {
        document.getElementById('furigana').innerText = faelligeAufgaben[vokabelIndex].data['Furigana'];
    });

    document.getElementById('btnCancel').addEventListener('click', () => {
        vokabelIndex++;
        naechsteVokabel();
    });

    document.getElementById('translation').addEventListener('keypress', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            document.getElementById('btnCheck').click();
        }
    });

    document.getElementById('btnSubmitWord').addEventListener('click', () => {
        let kanji = document.getElementById('addKanji').value.trim();
        let furigana = document.getElementById('addFurigana').value.trim();
        let deutsch = document.getElementById('addDeutsch').value.trim();
        let kategorie = normalizeKategorie(document.getElementById('addKategorie').value);
        let jlpt = document.getElementById('addJlpt').value;
        let haeufigkeitPruefung = document.getElementById('addPruefung').value;
        let haeufigkeitAlltag = document.getElementById('addAlltag').value;

        if (!deutsch || (!kanji && !furigana)) {
            document.getElementById('addFeedback').innerText = 'Bitte füllen Sie die Bedeutung und mindestens Kanji/Kana aus!';
            document.getElementById('addFeedback').style.color = 'var(--danger)';
            return;
        }

        let btn = document.getElementById('btnSubmitWord');
        btn.innerText = 'Speichere...';
        btn.disabled = true;

        postToScript({ action: 'addWord', kanji, furigana, deutsch, kategorie, jlpt, haeufigkeitPruefung, haeufigkeitAlltag }).then(() => {
            document.getElementById('addFeedback').innerText = 'Erfolgreich hinzugefügt!';
            document.getElementById('addFeedback').style.color = 'var(--success)';
            document.getElementById('addKanji').value = '';
            document.getElementById('addFurigana').value = '';
            document.getElementById('addDeutsch').value = '';
            document.getElementById('addKategorie').value = 'Sonstiges';
            fillLevelSelects();
            setTimeout(() => {
                document.getElementById('addFeedback').innerText = '';
                loadVocabulary().then(renderWorterverzeichnis);
            }, 1500);
        }).finally(() => {
            btn.innerText = 'Zur Liste hinzufügen';
            btn.disabled = false;
        });
    });

    document.getElementById('btnCancelEdit').addEventListener('click', () => {
        document.getElementById('modalEdit').style.display = 'none';
    });

    document.getElementById('btnSaveEdit').addEventListener('click', () => {
        let rowIndex = document.getElementById('editRowIndex').value;
        let payload = {
            action: 'editWord',
            rowIndex: rowIndex,
            kanji: document.getElementById('editKanji').value.trim(),
            furigana: document.getElementById('editFurigana').value.trim(),
            deutsch: document.getElementById('editDeutsch').value.trim(),
            kategorie: normalizeKategorie(document.getElementById('editKategorie').value),
            jlpt: document.getElementById('editJlpt').value,
            haeufigkeitPruefung: document.getElementById('editPruefung').value,
            haeufigkeitAlltag: document.getElementById('editAlltag').value
        };

        document.getElementById('btnSaveEdit').innerText = 'Speichere...';

        postToScript(payload).then(() => {
            document.getElementById('modalEdit').style.display = 'none';
            document.getElementById('btnSaveEdit').innerText = 'Speichern';
            loadVocabulary().then(renderWorterverzeichnis);
        });
    });

    window.deleteWord = function(rowIndex) {
        if (!confirm('Wort wirklich dauerhaft löschen?')) return;
        fetch(SCRIPT_URL, {
            method: 'POST',
            mode: 'no-cors',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action: 'deleteWord', rowIndex: rowIndex })
        }).then(() => loadVocabulary().then(renderWorterverzeichnis));
    };

    window.openEditModal = function(rowIndex) {
        let vok = alleVokabeln.find(v => v.rowIndex === rowIndex);
        if (!vok) return;
        document.getElementById('editRowIndex').value = rowIndex;
        document.getElementById('editKanji').value = vok['Kanji'] || '';
        document.getElementById('editFurigana').value = vok['Furigana'] || '';
        document.getElementById('editDeutsch').value = vok['Deutsch'] || '';
        document.getElementById('editKategorie').innerHTML = buildKategorieOptions(normalizeKategorie(vok['Kategorie']));
        document.getElementById('editJlpt').innerHTML = jlptOptions(getJlpt(vok));
        document.getElementById('editPruefung').innerHTML = stufeOptions(getStufe(vok, FELD_PRUEFUNG));
        document.getElementById('editAlltag').innerHTML = stufeOptions(getStufe(vok, FELD_ALLTAG));
        document.getElementById('modalEdit').style.display = 'block';
    };

    fillKategorieSelects();
    fillLevelSelects();
    loadVocabulary();
});

async function loadVocabulary(forLearning = false) {
    const loadingMsg = document.getElementById('loadingMsg');
    const trainerApp = document.getElementById('trainerApp');
    const categorySelection = document.getElementById('categorySelection');
    try {
        if (loadingMsg) {
            loadingMsg.style.display = 'block';
            loadingMsg.innerHTML = '<div class="spinner"></div><div style="font-size: 16px; color: var(--text-muted);">Lade Vokabeln aus der Cloud...</div>';
        }
        if (trainerApp) trainerApp.style.display = 'none';
        if (categorySelection) categorySelection.style.display = 'none';

        let response = await fetch(SCRIPT_URL, { method: 'GET', cache: 'no-store' });
        if (!response.ok) throw new Error('HTTP Fehler ' + response.status);

        const data = await response.json();
        if (!Array.isArray(data)) throw new Error('Antwort ist kein JSON-Array');

        alleVokabeln = data.map(vok => ({
            ...vok,
            Kategorie: normalizeKategorie(vok['Kategorie'] || vok['kategorie'] || '')
        }));
        fillKategorieSelects();

        if (forLearning || document.getElementById('viewLernen').style.display === 'block') {
            renderKategorieGrid();
            updateActiveCategoryLabel();
            if (categorySelection) categorySelection.style.display = 'block';
            if (loadingMsg) loadingMsg.style.display = 'none';
        }

        return alleVokabeln;
    } catch (error) {
        console.error('Fehler beim Laden der Daten:', error);
        if (loadingMsg) {
            loadingMsg.style.display = 'block';
            loadingMsg.innerHTML = 'Fehler beim Laden der Daten.<br>Prüfe Apps-Script-Deployment, JSON-Antwort und Konsole.';
        }
        throw error;
    }
}

// Datum als "JJJJ-MM-TT" aus Sheet-Werten (auch falls noch eine Uhrzeit dranhängt)
function datumTeil(value) {
    return String(value ?? '').slice(0, 10);
}

function istErledigtStatus(status) {
    const n = Number(status);
    return n === 1 || n === 3;
}

// Wie viele der zwei Richtungen eines Wortes heute erledigt bzw. noch offen sind.
// Wird direkt aus den Wortdaten berechnet, damit der Balken nach Neuladen,
// Kategoriewechsel und auf anderen Geräten denselben Stand zeigt.
function tagesAufgaben(vok, heute) {
    const trainiertHeute = datumTeil(vok['Datum des letzten Trainings']) === heute;
    const naechste = datumTeil(vok['Naechste Abfrage']);
    const faellig = naechste !== '' && naechste <= heute;
    if (!trainiertHeute) return { erledigt: 0, offen: faellig ? 2 : 0 };
    const s0 = vok['Status JA-->DE'];
    const s1 = vok['Status DE-->JA'];
    // Beide Richtungen heute abgeschlossen: Status geleert, nächste Abfrage in der Zukunft
    if (!s0 && !s1 && naechste > heute) return { erledigt: 2, offen: 0 };
    const erledigt = (istErledigtStatus(s0) ? 1 : 0) + (istErledigtStatus(s1) ? 1 : 0);
    return { erledigt, offen: faellig ? 2 - erledigt : 0 };
}

function berechneTagesfortschritt() {
    const heute = heuteIso();
    let erledigt = 0;
    let offen = 0;
    alleVokabeln.forEach(vok => {
        if (!inAktiverKategorie(vok) || !passtFilter(vok)) return;
        const a = tagesAufgaben(vok, heute);
        erledigt += a.erledigt;
        offen += a.offen;
    });
    return { erledigt, offen, gesamt: erledigt + offen };
}

function updateDailyProgress() {
    const { erledigt, gesamt } = berechneTagesfortschritt();
    const percent = gesamt > 0 ? Math.round((erledigt / gesamt) * 100) : 0;
    document.getElementById('dailyProgressContainer').style.display = 'block';
    document.getElementById('dailyProgressText').innerText = `${percent}% (${erledigt}/${gesamt})`;
    document.getElementById('dailyProgressFill').style.width = percent + '%';
}

function vokabeltrainerStarten() {
    const heute = heuteIso();
    faelligeAufgaben = [];

    neueWoerterEinfuehren();

    alleVokabeln.forEach(vok => {
        if (!inAktiverKategorie(vok) || !passtFilter(vok)) return;

        // Halb gelernte Wörter von einem früheren Tag beginnen wieder von vorn
        const letztesTraining = datumTeil(vok['Datum des letzten Trainings'] || vok['Letztes Training']);
        if (letztesTraining && letztesTraining < heute) {
            vok['Status JA-->DE'] = '';
            vok['Status DE-->JA'] = '';
            vok['Datum des letzten Trainings'] = '';
        }
        const naechste = datumTeil(vok['Naechste Abfrage']);
        if (naechste && naechste <= heute) {
            if (!istErledigtStatus(vok['Status JA-->DE'])) faelligeAufgaben.push({ row: vok.rowIndex, dir: 0, data: vok });
            if (!istErledigtStatus(vok['Status DE-->JA'])) faelligeAufgaben.push({ row: vok.rowIndex, dir: 1, data: vok });
        }
    });

    updateDailyProgress();

    document.getElementById('categorySelection').style.display = 'none';
    updateActiveCategoryLabel();

    if (faelligeAufgaben.length === 0) {
        document.getElementById('trainerApp').style.display = 'none';
        document.getElementById('loadingMsg').style.display = 'block';
        document.getElementById('loadingMsg').innerHTML = `<b>Keine fälligen Wörter</b><br>In ${aktiveKategorie} ist mit dem aktuellen Filter heute nichts offen.<br><span style="font-size: 14px; color: var(--text-muted);">Filter und neue Wörter pro Tag lassen sich unter ⚙️ Einstellungen ändern.</span>`;
        return;
    }

    for (let i = faelligeAufgaben.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [faelligeAufgaben[i], faelligeAufgaben[j]] = [faelligeAufgaben[j], faelligeAufgaben[i]];
    }

    document.getElementById('loadingMsg').style.display = 'none';
    document.getElementById('trainerApp').style.display = 'block';
    vokabelIndex = 0;
    naechsteVokabel();
}

// Schreibt Text so in ein Element, dass nach jedem "/" ein Zeilenumbruch möglich ist
function setzeUmbrechbarenText(el, text) {
    el.textContent = '';
    String(text ?? '').split('/').forEach((teil, i, teile) => {
        el.appendChild(document.createTextNode(i < teile.length - 1 ? teil + '/' : teil));
        if (i < teile.length - 1) el.appendChild(document.createElement('wbr'));
    });
}

let messCanvas = null;

// Zeigt das abgefragte Wort. Die Schrift wird so weit verkleinert (48 bis 22 px), dass das
// längste Wort in eine Zeile passt. Ist es selbst dann zu lang, trennt das CSS es.
function zeigeFrage(text) {
    const el = document.getElementById('kanji');
    setzeUmbrechbarenText(el, text);
    el.style.fontSize = '';
    const breite = el.clientWidth;
    if (!breite) return;
    const stil = getComputedStyle(el);
    messCanvas = messCanvas || document.createElement('canvas');
    const ctx = messCanvas.getContext('2d');
    const woerter = String(text ?? '').split(/\s+/).flatMap(w => w.split(/(?<=[\/\-、,])/)).filter(Boolean);
    let groesse = parseInt(stil.fontSize, 10) || 48;
    const breitestes = () => {
        ctx.font = `${stil.fontWeight} ${groesse}px ${stil.fontFamily}`;
        return Math.max(0, ...woerter.map(w => ctx.measureText(w).width));
    };
    while (groesse > 22 && breitestes() > breite) groesse -= 2;
    el.style.fontSize = groesse + 'px';
}

// Balkensymbol (wie Empfangsanzeige): 5 Balken, davon "stufe" gefüllt
function zeigeHaeufigkeit(id, name, stufe) {
    const box = document.getElementById(id);
    const n = Number(stufe) || 0;
    box.querySelector('.bars').innerHTML = [1, 2, 3, 4, 5]
        .map(i => `<i class="${i <= n ? 'on' : ''}" style="height: ${i * 20}%;"></i>`).join('');
    box.title = n ? `Häufigkeit ${name}: ${n} von 5` : `Häufigkeit ${name}: keine Angabe`;
}

function zeigeWortInfo(vok) {
    document.getElementById('frageJlpt').textContent = getJlpt(vok) || '–';
    zeigeHaeufigkeit('frageFreqPruefung', 'in JLPT-Prüfungen', getStufe(vok, FELD_PRUEFUNG));
    zeigeHaeufigkeit('frageFreqAlltag', 'im Alltag', getStufe(vok, FELD_ALLTAG));
}

function naechsteVokabel() {
    if (vokabelIndex >= faelligeAufgaben.length) {
        document.getElementById('trainerApp').style.display = 'none';
        document.getElementById('loadingMsg').style.display = 'block';
        const { offen } = berechneTagesfortschritt();
        document.getElementById('loadingMsg').innerHTML = offen > 0
            ? `<b>Runde beendet</b><br>${offen} übersprungene Aufgaben in ${aktiveKategorie} sind noch offen.<br><span style="font-size: 14px; color: var(--text-muted);">Kategorie erneut wählen, um sie zu lernen.</span>`
            : `<b>Fertig!</b><br>Alle fälligen Aufgaben in ${aktiveKategorie} gelernt!`;
        return;
    }

    let aufgabe = faelligeAufgaben[vokabelIndex];
    aktuelleZeile = aufgabe.row;
    richtung = aufgabe.dir;
    let vok = aufgabe.data;

    zeigeWortInfo(vok);
    document.getElementById('feedback').innerText = '';
    document.getElementById('translation').value = '';
    document.getElementById('furigana').innerText = '';
    document.getElementById('translation').style.display = 'none';
    document.getElementById('translation').disabled = false;
    document.getElementById('btnFurigana').style.display = 'none';
    document.getElementById('btnCheck').innerText = 'Prüfen';

    if (richtung === 0) {
        zeigeFrage(vok['Kanji'] || vok['Furigana']);
        loesung = vok['Deutsch'];
        document.getElementById('btnCheck').innerText = 'Antwort aufdecken';
        document.getElementById('btnFurigana').style.display = vok['Kanji'] && vok['Furigana'] ? 'inline-block' : 'none';
    } else {
        zeigeFrage(vok['Deutsch']);
        loesung = vok['Kanji'] || vok['Furigana'];
        document.getElementById('translation').style.display = 'block';
        document.getElementById('translation').placeholder = 'Japanisch eingeben...';
    }
}

function verarbeiteAntwort(warRichtig) {
    let aufgabe = faelligeAufgaben[vokabelIndex];
    let vok = aufgabe.data;
    let statusFeld = richtung === 0 ? 'Status JA-->DE' : 'Status DE-->JA';
    let aktuellerStatus = vok[statusFeld];

    if (warRichtig) {
        if (!aktuellerStatus) vok[statusFeld] = 1;
        else if (Number(aktuellerStatus) === 2) vok[statusFeld] = 3;
    } else {
        if (!aktuellerStatus) vok[statusFeld] = 2;
        faelligeAufgaben.push({ row: aktuelleZeile, dir: richtung, data: vok });
    }

    vok['Datum des letzten Trainings'] = heuteIso();
    let stat0 = Number(vok['Status JA-->DE']) || '';
    let stat1 = Number(vok['Status DE-->JA']) || '';
    let updates = { rowIndex: aktuelleZeile, statusJA: stat0, statusDE: stat1, letztesTraining: vok['Datum des letzten Trainings'] };

    if (istErledigtStatus(stat0) && istErledigtStatus(stat1)) {
        let fach = parseInt(vok['Fach']) || 1;
        if (stat0 === 1 && stat1 === 1) { if (fach < 5) fach++; }
        else { if (fach > 1) fach--; }

        let tage = [0, 1, 3, 7, 14, 30][fach];
        let neuesDatum = new Date();
        neuesDatum.setDate(neuesDatum.getDate() + tage);

        updates.fach = fach;
        updates.naechsteAbfrage = lokalesDatum(neuesDatum);
        updates.statusJA = '';
        updates.statusDE = '';
        // Das Trainingsdatum bleibt stehen, damit der Tagesfortschritt das Wort als heute erledigt erkennt

        // Auch lokal übernehmen, sonst stimmt der Stand bis zum nächsten Laden nicht
        vok['Fach'] = fach;
        vok['Naechste Abfrage'] = updates.naechsteAbfrage;
        vok['Status JA-->DE'] = '';
        vok['Status DE-->JA'] = '';
    }

    postToScript(updates);
    updateDailyProgress();

    vokabelIndex++;
    naechsteVokabel();
}

function renderFortschrittChart() {
    const chartContainer = document.getElementById('chartContainer');
    chartContainer.innerHTML = '';
    let levelCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    let nochNichtGelernt = 0;

    alleVokabeln.forEach(vok => {
        if (istNeu(vok)) { nochNichtGelernt++; return; }
        let fach = parseInt(vok['Fach']) || 1;
        if (levelCounts[fach] !== undefined) levelCounts[fach]++;
    });

    const maxCount = Math.max(...Object.values(levelCounts), 1);

    for (let i = 1; i <= 5; i++) {
        let count = levelCounts[i];
        let heightPercent = (count / maxCount) * 100;
        chartContainer.innerHTML += `
            <div style="display: flex; align-items: center; margin-bottom: 15px;">
                <div style="width: 60px; font-weight: bold;">Level ${i}</div>
                <div style="flex-grow: 1; background: #E5E7EB; height: 25px; border-radius: 5px; overflow: hidden; margin: 0 10px;">
                    <div style="width: ${heightPercent}%; background: var(--primary); height: 100%; transition: width 0.5s;"></div>
                </div>
                <div style="width: 40px; text-align: right; font-size: 14px; color: var(--text-muted);">${count}</div>
            </div>`;
    }
    chartContainer.innerHTML += `<div style="font-size: 14px; color: var(--text-muted); margin-top: 10px;">Noch nicht gelernt: ${nochNichtGelernt} Wörter</div>`;
}

function getVerzeichnisTreffer() {
    const suche = (document.getElementById('verzeichnisSuche').value || '').trim().toLowerCase();
    const jlptFilter = document.getElementById('verzeichnisJlpt').value;
    return [...alleVokabeln].reverse().filter(vok => {
        if (jlptFilter && (getJlpt(vok) || 'ohne') !== jlptFilter) return false;
        if (!suche) return true;
        return [vok['Kanji'], vok['Furigana'], vok['Deutsch']].some(f => String(f ?? '').toLowerCase().includes(suche));
    });
}

// Zeigt die Liste seitenweise an, damit auch mehrere tausend Wörter flüssig bleiben
function renderWorterverzeichnis(reset = true) {
    const container = document.getElementById('worterListe');
    const loadingSpinner = document.getElementById('loadingVerzeichnis');
    const btnMehr = document.getElementById('btnMehrWoerter');
    if (reset) verzeichnisLimit = VERZEICHNIS_SEITE;

    const treffer = getVerzeichnisTreffer();
    document.getElementById('verzeichnisAnzahl').textContent = `(${treffer.length})`;

    container.innerHTML = treffer.slice(0, verzeichnisLimit).map(vok => {
        const row = Number(vok.rowIndex);
        return `
            <div class="card" style="margin: 10px 0;" data-row="${row}">
                <div style="font-size: 18px; font-weight: bold; margin-bottom: 5px;">${escapeHtml(vok['Deutsch'] || '-')}${istNeu(vok) ? '<span class="badge-neu">noch nicht gelernt</span>' : ''}</div>
                <div style="color: var(--text-muted); margin-bottom: 8px; font-size: 14px;">
                    Kanji: ${escapeHtml(vok['Kanji'] || '-')} | Kana: ${escapeHtml(vok['Furigana'] || '-')}
                </div>
                <div style="color: var(--text-muted); margin-bottom: 10px; font-size: 14px;">Kategorie: ${escapeHtml(normalizeKategorie(vok['Kategorie']))}</div>
                <div class="level-row">
                    <label>JLPT<select data-feld="${FELD_JLPT}">${jlptOptions(getJlpt(vok))}</select></label>
                    <label>Prüfung<select data-feld="${FELD_PRUEFUNG}">${stufeOptions(getStufe(vok, FELD_PRUEFUNG))}</select></label>
                    <label>Alltag<select data-feld="${FELD_ALLTAG}">${stufeOptions(getStufe(vok, FELD_ALLTAG))}</select></label>
                </div>
                <div class="level-status" style="font-size: 12px; min-height: 16px; margin: -6px 0 8px;"></div>
                <div style="display: flex; gap: 10px;">
                    <button onclick="openEditModal(${row})" class="btn-secondary" style="margin: 0; padding: 10px;">✏️ Ändern</button>
                    <button onclick="deleteWord(${row})" class="btn-secondary" style="margin: 0; padding: 10px; background: #FEE2E2; color: var(--danger);">🗑️ Löschen</button>
                </div>
            </div>`;
    }).join('');

    btnMehr.style.display = treffer.length > verzeichnisLimit ? 'block' : 'none';
    btnMehr.textContent = `Weitere anzeigen (${Math.max(0, treffer.length - verzeichnisLimit)} übrig)`;
    if (loadingSpinner) loadingSpinner.style.display = 'none';
    container.style.display = 'block';
}
