import { parse, auswertung, SOLL, heute, leererMonat, leererTag, bloecke, ausBloecken, zusammenfuehren } from './parser.js';
import * as pdfjs from './vendor/pdf.js';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.js', import.meta.url).href;

const $ = id => document.getElementById(id);
const KEY = 'arbeitszeit.v1';
const NAMEN = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const CODES = { KO: 'Kommen', GE: 'Gehen', PA: 'Pause Anfang', PE: 'Pause Ende', DA: 'Dienstgang Anfang', DE: 'Dienstgang Ende' };
const name = m => `${NAMEN[+m.slice(5) - 1]} ${m.slice(0, 4)}`;
const std = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`;
const uhr = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const pct = (a, b) => (b ? 100 * a / b : 0).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %';
const deDatum = d => d.split('-').reverse().join('.');

let daten = {};
try { daten = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* leer starten */ }
let aktuell = Object.keys(daten).sort().pop();

function speichern() { localStorage.setItem(KEY, JSON.stringify(daten)); }

function el(tag, klasse, text) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text !== undefined) e.textContent = text;
  return e;
}

function balken(b, h) {
  const e = el('div', 'balken');
  if (b + h) {
    const x = el('i', 'b'), y = el('i', 'h');
    x.style.flexGrow = b; y.style.flexGrow = h;
    if (b) e.append(x);
    if (h) e.append(y);
  }
  return e;
}

function hinweis(a) {
  if (!a.gesamt && !a.offen) return ['', 'Keine Arbeitszeit in diesem Monat.'];
  if (a.offen) {
    if (a.bueroNoetig > a.offen * SOLL) return ['warn', `50/50 ist nicht mehr erreichbar: Es fehlen ${std(a.bueroNoetig)} Büro, geplant sind noch ${a.offen} Arbeitstage.`];
    if (!a.bueroNoetig) return ['gut', `Ziel erreicht: Die restlichen ${a.offen} Arbeitstage kannst du komplett im Homeoffice arbeiten.`];
    const tage = (a.bueroNoetig / SOLL).toLocaleString('de-DE', { maximumFractionDigits: 1 });
    return ['info', `Noch ${std(a.bueroNoetig)} Büro (etwa ${tage} von ${a.offen} Arbeitstagen). Homeoffice frei: ${std(a.hoFrei)}.`];
  }
  const d = a.ho - a.buero;
  if (d <= 0) return ['gut', d ? `Ziel erreicht: ${std(-d)} mehr Büro als Homeoffice.` : 'Genau 50/50.'];
  return ['warn', `${std(d)} mehr Homeoffice als Büro. Keine offenen Arbeitstage mehr in diesem Monat.`];
}

const istLeer = t => !t.buchungen.length && !t.abwesend && !t.frei && !t.feiertag;
// In Monaten ohne Protokoll ist jeder Arbeitstag ab heute ohne Eintrag noch offen.
const tageVon = m => daten[m].stand ? daten[m].tage : daten[m].tage.map(t => ({ ...t, offen: istLeer(t) && t.datum >= heute() }));

function zeige() {
  const monate = Object.keys(daten).sort();
  $('leer').hidden = !!monate.length;
  $('inhalt').hidden = !monate.length;
  $('sichern').hidden = $('loeschen').hidden = !monate.length;
  if (!monate.length) { $('titel').textContent = 'Arbeitszeit'; $('vor').disabled = $('zurueck').disabled = true; return; }
  if (!daten[aktuell]) aktuell = monate[monate.length - 1];
  const i = monate.indexOf(aktuell), { stand } = daten[aktuell], tage = tageVon(aktuell), a = auswertung(tage);
  $('titel').textContent = name(aktuell);
  $('zurueck').disabled = i === 0;
  $('vor').disabled = i === monate.length - 1;

  const anteil = a.gesamt ? a.buero / a.gesamt : 0;
  $('ring').classList.toggle('leer', !a.gesamt);
  requestAnimationFrame(() => requestAnimationFrame(() => { $('bogen').style.strokeDasharray = `${anteil * 100} 100`; }));
  $('ringzahl').textContent = pct(a.buero, a.gesamt);
  $('b-pct').textContent = pct(a.buero, a.gesamt); $('b-std').textContent = std(a.buero);
  $('h-pct').textContent = pct(a.ho, a.gesamt); $('h-std').textContent = std(a.ho);
  const [art, text] = hinweis(a);
  const fehlt = stand ? 0 : tage.filter(t => istLeer(t) && !t.offen).length;
  $('hinweis').className = `hinweis ${art}`;
  $('hinweis').textContent = text + (fehlt ? ` Ohne Eintrag: ${fehlt} ${fehlt === 1 ? 'Arbeitstag' : 'Arbeitstage'}.` : '');
  $('stand').textContent = !stand ? 'Von Hand eingetragen' : /-99$/.test(stand) ? '' : `Protokoll vom ${deDatum(stand)}`;

  $('tage').replaceChildren(...tage.filter(t => t.buchungen.length || t.abwesend || t.offen || t.feiertag || t.warnungen.length || istLeer(t)).map(t => {
    const d = el('details', 'tag'), s = el('summary');
    s.append(el('b', '', `${t.wt} ${t.datum.slice(8)}.`));
    if (t.offen) s.append(el('span', 'grau', t.buchungen.length ? 'läuft noch' : 'offen'));
    else if (t.buchungen.length) {
      s.append(balken(t.buero, t.ho), el('span', 'dauer', std(t.buero + t.ho)));
    } else s.append(el('span', 'grau', t.abwesend || (istLeer(t) ? 'kein Eintrag' : 'Feiertag / arbeitsfrei')));
    if (t.warnungen.length) s.append(el('span', 'achtung', '⚠︎'));
    d.append(s);
    const k = el('div', 'detail');
    if (t.buchungen.length && !t.offen) k.append(el('p', '', `Büro ${std(t.buero)}${t.dienstgang ? ` (davon Dienstgang ${std(t.dienstgang)})` : ''} · Homeoffice ${std(t.ho)}`));
    for (const b of t.buchungen) k.append(el('p', 'grau', `${uhr(b.t)}  ${CODES[b.c]}${b.c[0] === 'D' ? '' : b.ho ? ' · Homeoffice' : ' · Büro'}${b.korr ? ' · korrigiert' : ''}`));
    for (const w of t.warnungen) k.append(el('p', 'achtung', w));
    if (t.manuell) k.append(el('p', 'grau', t.nurHand ? 'Von Hand eingetragen, in LOGA3 noch nicht vollständig gebucht' : 'Von Hand eingetragen'));
    const x = el('button', 'klein-knopf', istLeer(t) ? 'Eintragen' : 'Bearbeiten');
    x.onclick = () => bearbeiten(t.datum);
    k.append(x); d.append(k);
    return d;
  }));

  $('verlauf-karte').hidden = monate.length < 2;
  $('verlauf').replaceChildren(...monate.slice().reverse().map(m => {
    const x = auswertung(tageVon(m)), b = el('button', 'monat');
    b.append(el('b', '', name(m)), balken(x.buero, x.ho), el('span', 'dauer', pct(x.buero, x.gesamt)));
    b.onclick = () => { aktuell = m; zeige(); scrollTo({ top: 0, behavior: 'smooth' }); };
    return b;
  }));
}

function meldung(text, fehler, dauer = fehler ? 7000 : 3500) {
  const m = $('meldung');
  m.textContent = text; m.className = fehler ? 'an fehler' : 'an';
  clearTimeout(meldung.t); meldung.t = setTimeout(() => { m.className = ''; }, dauer);
}

async function lesen(datei) {
  const aufgabe = pdfjs.getDocument({ data: new Uint8Array(await datei.arrayBuffer()), isEvalSupported: false, useSystemFonts: false, verbosity: 0 });
  try {
    const pdf = await aufgabe.promise, seiten = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      // Reader statt getTextContent(): Safari kann nicht in allen Versionen über Streams iterieren.
      const leser = (await pdf.getPage(n)).streamTextContent().getReader(), items = [];
      for (let r; !(r = await leser.read()).done;)
        for (const i of r.value.items) if (i.str) items.push({ text: i.str, x: i.transform[4], r: i.transform[4] + i.width, y: i.transform[5] });
      seiten.push(items);
    }
    return parse(seiten);
  } finally { aufgabe.destroy(); }
}

$('datei').addEventListener('change', async e => {
  const dateien = [...e.target.files], ok = [], fehler = [], ersetzt = [], behalten = [];
  e.target.value = '';
  if (!dateien.length) return;
  document.body.classList.add('laedt');
  for (const f of dateien) {
    try {
      const p = await lesen(f);
      // Ein älteres Protokoll überschreibt kein neueres.
      if (daten[p.monat] && daten[p.monat].stand > p.stand) throw new Error(`Für ${name(p.monat)} ist schon ein neueres Protokoll gespeichert.`);
      const z = zusammenfuehren(daten[p.monat]?.tage || [], p.tage);
      daten[p.monat] = { stand: p.stand, tage: z.tage };
      ersetzt.push(...z.ersetzt); behalten.push(...z.behalten);
      speichern(); ok.push(p.monat);
    } catch (x) { fehler.push(x.name === 'InvalidPDFException' ? 'Die Datei ist kein lesbares PDF.' : x.message); }
  }
  document.body.classList.remove('laedt');
  if (ok.length) { aktuell = ok.slice().sort().pop(); navigator.storage?.persist?.(); }
  zeige();
  const kurz = l => l.sort().map(d => `${d.slice(8)}.${d.slice(5, 7)}.`).join(', ');
  const text = [...fehler];
  if (ok.length) text.push(ok.length === 1 ? `${name(ok[0])} übernommen.` : `${ok.length} Monate übernommen.`);
  if (ersetzt.length) text.push(`Durch LOGA3 ersetzt: ${kurz(ersetzt)}`);
  if (behalten.length) text.push(`Deine Einträge behalten: ${kurz(behalten)}`);
  meldung(text.join('\n'), !!fehler.length, ersetzt.length + behalten.length ? 10000 : undefined);
});

// ---- Eintragen ----
const zuMin = s => { const m = /^(\d{2}):(\d{2})/.exec(s); return m ? +m[1] * 60 + +m[2] : NaN; };
const findeTag = d => daten[d.slice(0, 7)]?.tage.find(t => t.datum === d);

function zeileHinzu(b) {
  const z = el('div', 'block'), ort = el('select'), von = el('input'), bis = el('input'), weg = el('button', '', '×');
  ort.append(new Option('Büro', 'b'), new Option('Homeoffice', 'h')); ort.value = b.ho ? 'h' : 'b';
  von.type = bis.type = 'time'; von.value = b.von == null ? '' : uhr(b.von); bis.value = b.bis == null ? '' : uhr(b.bis);
  ort.setAttribute('aria-label', 'Ort'); von.setAttribute('aria-label', 'Von'); bis.setAttribute('aria-label', 'Bis');
  weg.type = 'button'; weg.setAttribute('aria-label', 'Zeitraum entfernen'); weg.onclick = () => z.remove();
  z.append(ort, weg, von, el('span', '', '–'), bis);
  $('bloecke').append(z);
}
function fuelle(datum) {
  const t = findeTag(datum), b = t ? bloecke(t) : [];
  $('art').value = !t || istLeer(t) || t.buchungen.length ? 'arbeit' : /urlaub/i.test(t.abwesend) ? 'Urlaub' : /krank/i.test(t.abwesend) ? 'Krank' : t.abwesend ? 'Sonstige Abwesenheit' : t.manuell ? 'frei' : 'arbeit';
  $('bloecke').replaceChildren();
  (b.length ? b : [{ ho: false }]).forEach(zeileHinzu);
  $('weg').hidden = !t?.manuell;
  $('fehler').textContent = '';
  artWechsel();
}
const artWechsel = () => { $('zeiten').hidden = $('art').value !== 'arbeit'; };
function bearbeiten(datum) { $('datum').value = datum; fuelle(datum); $('dialog').showModal(); }

function setzeTag(tag) {
  const m = tag.datum.slice(0, 7);
  daten[m] ||= leererMonat(m);
  daten[m].tage = daten[m].tage.map(t => t.datum === tag.datum ? tag : t);
  if (!daten[m].stand && !daten[m].tage.some(t => t.manuell)) delete daten[m];
  speichern(); aktuell = m; $('dialog').close(); zeige();
}

$('eintragen').onclick = () => bearbeiten(heute());
$('datum').onchange = () => { if ($('datum').value) fuelle($('datum').value); };
$('art').onchange = artWechsel;
$('mehr').onclick = () => {
  const z = $('bloecke').lastElementChild;
  zeileHinzu({ ho: z ? z.querySelector('select').value === 'b' : false });
};
$('abbrechen').onclick = () => $('dialog').close();
$('weg').onclick = () => {
  const t = leererTag($('datum').value), m = daten[t.datum.slice(0, 7)];
  t.offen = !!m?.stand && istLeer(t) && t.datum >= m.stand;
  setzeTag(t);
};
$('uebernehmen').onclick = () => {
  const datum = $('datum').value, art = $('art').value;
  try {
    if (!datum) throw new Error('Bitte ein Datum wählen.');
    let t;
    if (art === 'arbeit') t = ausBloecken(datum, [...$('bloecke').children].map(z => {
      const [v, b] = z.querySelectorAll('input');
      return { ho: z.querySelector('select').value === 'h', von: zuMin(v.value), bis: zuMin(b.value) };
    }));
    else t = { ...leererTag(datum), manuell: true, ...(art === 'frei' ? { frei: true } : { abwesend: art }) };
    setzeTag(t);
  } catch (x) { $('fehler').textContent = x.message; }
};

function blaettern(n) {
  const m = Object.keys(daten).sort(), i = m.indexOf(aktuell) + n;
  if (m[i]) { aktuell = m[i]; zeige(); }
}
$('zurueck').onclick = () => blaettern(-1);
$('vor').onclick = () => blaettern(1);

$('sichern').onclick = async () => {
  const f = new File([JSON.stringify({ format: KEY, daten })], `arbeitszeit-sicherung-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch { /* abgebrochen */ } return; }
  const a = el('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
$('laden').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (j.format !== KEY || !j.daten || Object.entries(j.daten).some(([m, v]) => !/^\d{4}-\d{2}$/.test(m) || !Array.isArray(v?.tage))) throw 0;
    if (!confirm('Sicherung laden? Gleiche Monate werden ersetzt.')) return;
    daten = { ...daten, ...j.daten }; speichern(); zeige(); meldung('Sicherung geladen');
  } catch { meldung('Das ist keine gültige Sicherung.', true); }
});
$('loeschen').onclick = () => {
  if (!confirm(`${name(aktuell)} löschen?`)) return;
  delete daten[aktuell]; speichern(); zeige();
};

zeige();
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('./sw.js');
