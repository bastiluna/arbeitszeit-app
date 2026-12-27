// Liest das LOGA3-Zeitprotokoll. '@' = Homeoffice, sonst Büro. Dienstgang (DA bis DE) = Büro.
// Rüstzeit, Urlaub, Krankheit und Feiertage zählen nicht. Name und Adresse werden nicht übernommen.
const TAG = /^(\d{2})\s*(Mo|Di|Mi|Do|Fr|Sa|So)\s*(\*?)(?=\s|$)/;
const BUCHUNG = /(?:^|\s)(KO|GE|PA|PE|DA|DE)\s*([@+]*)\s*(\d{2}):(\d{2})(?=\s|$)/g;
const ABWESEND = /^[A-ZÄÖÜ]{3,}\d*\s+(.+?)\s+\d+,\d{2}/;

const minuten = s => {
  const [h, m] = s.replace('-', '').split(',').map(Number);
  return (s.startsWith('-') ? -1 : 1) * (h * 60 + m);
};

function zeilen(items) {
  const z = [];
  for (const i of items.filter(i => i.text.trim()).sort((a, b) => b.y - a.y)) {
    const l = z[z.length - 1];
    if (l && Math.abs(l.y - i.y) < 3) l.items.push(i); else z.push({ y: i.y, items: [i] });
  }
  for (const l of z) {
    l.items.sort((a, b) => a.x - b.x);
    l.text = l.items.map(i => i.text.trim()).join(' ');
  }
  return z;
}

function berechne(t, stand) {
  const b = t.buchungen;
  if (!b.length) return;
  const offen = b[0].c !== 'KO' || b[b.length - 1].c !== 'GE';
  if (offen && t.datum >= stand) { t.offen = true; return; }   // Tag läuft noch
  if (offen) t.warnungen.push('Kommen oder Gehen fehlt');
  let luecken = 0;
  for (let i = 1; i < b.length; i++) {
    const v = b[i - 1], n = b[i], d = n.t - v.t, folge = v.c + n.c;
    if (d < 0) t.warnungen.push('Buchungen nicht in zeitlicher Reihenfolge');
    else if (folge === 'DADE') { t.buero += d; t.dienstgang += d; }
    else if (folge === 'PAPE') luecken += d;
    else if (/^(KO|PE|DE)(PA|GE|DA)$/.test(folge)) {
      if (v.ho) t.ho += d; else t.buero += d;
      if (v.ho !== n.ho) t.warnungen.push('Ortswechsel ohne Pause');
    } else t.warnungen.push(`Unerwartete Buchungsfolge ${v.c} → ${n.c}`);
  }
  // Pause, die LOGA3 zusätzlich zu den gebuchten Pausen abzieht
  const rest = t.pause - luecken, summe = t.buero + t.ho;
  if (rest > 0 && summe) {
    const h = Math.round(rest * t.ho / summe);
    t.ho -= h; t.buero -= rest - h;
  }
  const ruest = t.ist - t.buero - t.ho;
  if (ruest < 0 || ruest > 15) t.warnungen.push(`${Math.abs(ruest)} min Abweichung zu LOGA3`);
}

export function parse(seiten) {
  const alle = seiten.flatMap(zeilen);
  const text = alle.map(z => z.text).join('\n');
  const m = text.match(/Abrechnungsmonat\s+(\d{2})\/(\d{4})/);
  const s = text.match(/(\d{2})\.(\d{2})\.(\d{4})\s+\d{2}:\d{2}:\d{2}/);
  if (!m) throw new Error('Das ist kein LOGA3-Zeitprotokoll (Abrechnungsmonat fehlt).');
  const monat = `${m[2]}-${m[1]}`;
  const stand = s ? `${s[3]}-${s[2]}-${s[1]}` : `${monat}-99`;
  const tage = [];
  let spalten = {}, t = null;

  for (const z of alle) {
    if (/Fehlzeit/.test(z.text) && /Sollzeit/.test(z.text)) {
      spalten = {};
      for (const i of z.items) spalten[i.text.trim()] = i.r;
      continue;
    }
    const wert = name => {
      const i = z.items.find(i => /^-?\d+,\d{2}$/.test(i.text.trim()) && Math.abs(i.r - spalten[name]) < 5);
      return i ? minuten(i.text.trim()) : 0;
    };
    const k = z.text.match(TAG);
    if (k) {
      const rest = z.text.slice(k[0].length).trim();
      const a = rest.match(ABWESEND);
      t = {
        datum: `${monat}-${k[1]}`, wt: k[2], frei: /arbeitsfrei/.test(rest), feiertag: !!k[3],
        abwesend: a ? a[1].replace(/\s*\(.*?\)/, '') : '', ist: wert('Ist-Zeit'), pause: wert('Pause'),
        buero: 0, ho: 0, dienstgang: 0, offen: false, buchungen: [], warnungen: [],
      };
      tage.push(t);
    } else if (!/^(KO|GE|PA|PE|DA|DE)\s*[@+]*\s*\d{2}:/.test(z.text)) t = null;
    if (t) for (const b of z.text.matchAll(BUCHUNG))
      t.buchungen.push({ c: b[1], ho: b[2].includes('@'), korr: b[2].includes('+'), t: +b[3] * 60 + +b[4] });
  }
  if (!tage.length) throw new Error('Im Zeitprotokoll wurden keine Tage gefunden.');
  for (const t of tage) {
    berechne(t, stand);
    if (!t.buchungen.length && !t.abwesend && !t.frei && !t.feiertag && !/Sa|So/.test(t.wt)) {
      if (t.datum >= stand) t.offen = true; else t.warnungen.push('Keine Buchung vorhanden');
    }
  }
  return { monat, stand, tage };
}

export const SOLL = 468; // 7:48 h

export function auswertung(tage) {
  const buero = tage.reduce((s, t) => s + t.buero, 0), ho = tage.reduce((s, t) => s + t.ho, 0);
  const offen = tage.filter(t => t.offen).length;
  const ziel = (buero + ho + offen * SOLL) / 2;
  return { buero, ho, gesamt: buero + ho, offen, bueroNoetig: Math.max(0, Math.ceil(ziel - buero)), hoFrei: Math.max(0, Math.floor(ziel - ho)) };
}

// ---- Eintragen von Hand ----
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const heute = () => iso(new Date());

/** Gesetzliche Feiertage in Hessen, dazu Heiligabend und Silvester (nach TVöD frei). */
function feiertage(jahr) {
  const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100, d = Math.floor(b / 4), e = b % 4;
  const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const s = h + l - 7 * m + 114, monat = Math.floor(s / 31), tag = s % 31 + 1;   // Ostersonntag
  const rel = n => iso(new Date(jahr, monat - 1, tag + n));
  return new Set([rel(-2), rel(1), rel(39), rel(50), rel(60),
    ...['01-01', '05-01', '10-03', '12-24', '12-25', '12-26', '12-31'].map(x => `${jahr}-${x}`)]);
}

export function leererTag(datum) {
  const [j, m, t] = datum.split('-').map(Number), d = new Date(j, m - 1, t), we = d.getDay() % 6 === 0;
  const feiertag = feiertage(j).has(datum);
  return { datum, wt: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()], frei: we || feiertag, feiertag, abwesend: '', ist: 0, pause: 0, buero: 0, ho: 0, dienstgang: 0, offen: false, buchungen: [], warnungen: [] };
}

export function leererMonat(monat) {
  const [j, m] = monat.split('-').map(Number), tage = [];
  for (let t = 1; t <= new Date(j, m, 0).getDate(); t++) tage.push(leererTag(`${monat}-${String(t).padStart(2, '0')}`));
  return { stand: '', tage };
}

/** Arbeitsblöcke eines Tages, Dienstgang als Büro. */
export function bloecke(t) {
  const r = [];
  for (let i = 1; i < t.buchungen.length; i++) {
    const v = t.buchungen[i - 1], n = t.buchungen[i], l = r[r.length - 1];
    if (v.c === 'PA' || n.t <= v.t) continue;
    const ho = v.c === 'DA' ? false : v.ho;
    if (l && l.bis === v.t && l.ho === ho) l.bis = n.t; else r.push({ von: v.t, bis: n.t, ho });
  }
  return r;
}

export function ausBloecken(datum, liste) {
  const b = [...liste].sort((x, y) => x.von - y.von), t = leererTag(datum);
  if (!b.length) throw new Error('Bitte mindestens einen Zeitraum eintragen.');
  if (b.some(x => !Number.isFinite(x.von) || !Number.isFinite(x.bis))) throw new Error('Bitte alle Uhrzeiten ausfüllen.');
  if (b.some(x => x.bis <= x.von)) throw new Error('„Bis“ muss nach „Von“ liegen.');
  if (b.some((x, i) => i && x.von < b[i - 1].bis)) throw new Error('Die Zeiträume überschneiden sich.');
  let luecken = 0;
  b.forEach((x, i) => {
    if (i) luecken += x.von - b[i - 1].bis;
    t[x.ho ? 'ho' : 'buero'] += x.bis - x.von;
    t.buchungen.push({ c: i ? 'PE' : 'KO', ho: x.ho, korr: false, t: x.von }, { c: i === b.length - 1 ? 'GE' : 'PA', ho: x.ho, korr: false, t: x.bis });
  });
  // Pausenabzug wie LOGA3: über 6 h 30 min, über 9 h 45 min, gemessen inkl. Rüstzeit und nie unter 6 h.
  const summe = t.buero + t.ho, mit = summe + (b[0].ho ? 10 : 4);
  const abzug = Math.max(0, Math.min((mit > 540 ? 45 : mit > 360 ? 30 : 0) - luecken, mit - 360));
  const h = Math.round(abzug * t.ho / summe);
  t.ho -= h; t.buero -= abzug - h;
  t.pause = luecken + abzug; t.manuell = true;
  return t;
}

/**
 * Protokoll und Handeinträge eines Monats zusammenführen. Das Protokoll gewinnt,
 * außer LOGA3 kennt für den Tag (noch) keine vollständige Buchung oder Abwesenheit.
 */
export function zusammenfuehren(alt, neu) {
  const hand = new Map(alt.filter(t => t.manuell).map(t => [t.datum, t]));
  const ersetzt = [], behalten = [];
  const tage = neu.map(t => {
    const h = hand.get(t.datum), b = t.buchungen;
    if (!h) return t;
    const vollstaendig = b.length > 0 && b[0].c === 'KO' && b[b.length - 1].c === 'GE';
    const frei = (t.frei || t.feiertag) && !h.buchungen.length;
    if (vollstaendig || t.abwesend || frei) { ersetzt.push(t.datum); return t; }
    behalten.push(t.datum);
    return { ...h, nurHand: !t.offen };
  });
  return { tage, ersetzt, behalten };
}
