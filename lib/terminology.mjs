import * as XLSX from 'xlsx';

// ICD-10-SE och KVÅ: eHälsomyndighetens ändringsfiler (Excel) → COSMIC-terminologi (XML, ISO-8859-1).
// Reglerna följer 2025-filerna ICD10_Terminology.xml och KVÅ_Terminology.xml samt det gamla makrot:
//  - Med: nya koder, inaktiverade koder och koder med ny titel (egenskapen Titel/Name), i den ordningen,
//    varje grupp sorterad på kod. Kod skrivs utan punkt.
//  - Kapitel, avsnitt, kategorier och kodgrupper (03, G00-G09, P93, ZKD, KX …) är inte registrerbara koder.
//  - Nya koder gäller från årsskiftet (ÅÅÅÅ-01-01), aldrig tidigare. Övriga behåller 1997-01-01.
//  - Inaktiverade koder gäller till dagen före årsskiftet; övriga till 2099-12-31.
//  - < och > skrivs som ”mindre än” / ”mer än”, & som &amp;.
export const terminologies = {
  ICD10: {id: 'ICD10', label: 'ICD-10-SE', description: 'Diagnoskoder.', file: 'ICD10_Terminology.xml'},
  KVA: {id: 'KVÅ', label: 'KVÅ', description: 'Åtgärdskoder.', file: 'KVÅ_Terminology.xml'},
};
export const groups = ['Ny', 'Inaktiverad', 'Ändrad titel'];
const EXISTING_FROM = '1997-01-01';
const OPEN_TO = '2099-12-31';
// Typografiska tecken som saknas i ISO-8859-1 ersätts spårbart; övriga okända tecken stoppar exporten.
const replacements = {'–': '-', '—': '-', '−': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...', '≤': 'mindre än eller lika med', '≥': 'mer än eller lika med'};

const clean = v => String(v ?? '').replace(/[   \t\r\n]/g, ' ').trim();
const normCode = v => clean(v).replace(/[\s.]/g, '').toUpperCase();
const isTitle = v => ['titel', 'name'].includes(clean(v).toLowerCase());
const byCode = (a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
function findSheet(book, prefix) {
  const name = book.SheetNames.find(n => n.toLowerCase().trim().startsWith(prefix));
  return name ? {name, sheet: book.Sheets[name]} : null;
}
const rowsOf = sheet => XLSX.utils.sheet_to_json(sheet, {header: 1, defval: null, blankrows: true});

/** Årsskiftet då en ändring börjar gälla: datumet om det är 1 januari, annars nästa 1 januari. */
export function yearStart(iso) {
  const year = Number(String(iso).slice(0, 4));
  return String(iso).slice(5, 10) === '01-01' ? year : year + 1;
}

/** Registrerbar kod? ICD-10: med decimal (G12.2A). KVÅ: fem tecken med siffra (AA110, DCD05). */
export function isRegistrable(type, rawCode) {
  const k = clean(rawCode).replace(/\s/g, '').toUpperCase();
  if (type === 'ICD10') return /^[A-Z][0-9]{2}\.[0-9A-Z]+$/.test(k);
  if (type === 'KVA') return /^[A-Z0-9]{5}$/.test(k) && /[0-9]/.test(k);
  return false;
}

/** Läser en ändringsfil. Returnerar typ, ikraftträdande, nya/inaktiverade/ändrade titlar med källceller. */
export function readChangeFile(buffer, name) {
  const book = XLSX.read(buffer, {type: 'array'});
  const issues = [];
  const out = {name, type: null, date: null, added: [], inactivated: [], retitled: [], issues};
  const readme = findSheet(book, 'läs mig') || findSheet(book, 'las mig');
  const intro = readme ? rowsOf(readme.sheet).slice(0, 5).flat().map(clean).join(' ') : '';
  const date = intro.match(/fr(?:ån|\.)\s*o(?:ch)?\.?\s*m(?:ed)?\.?\s*(\d{4}-\d{2}-\d{2})/i) || intro.match(/(\d{4}-\d{2}-\d{2})/) || String(name).match(/(\d{4}-\d{2}-\d{2})/);
  if (date) out.date = date[1];
  if (/ICD-10/i.test(intro)) out.type = 'ICD10';
  else if (/KVÅ|vårdåtgärder/i.test(intro)) out.type = 'KVA';
  const ref = (sheet, r, c, value) => ({file: name, sheet, cell: XLSX.utils.encode_cell({r, c}), value});

  const added = findSheet(book, 'nya');
  const updated = findSheet(book, 'uppdaterade');
  const inactive = findSheet(book, 'inaktiverade');
  if (!added && !updated && !inactive) {
    issues.push(`${name}: flikarna ”Nya koder”, ”Uppdaterade koder” och ”Inaktiverade koder” saknas.`);
    return out;
  }
  // Koden står bara på första raden för varje kod och gäller tills nästa kod.
  if (added) {
    let raw = null;
    rowsOf(added.sheet).forEach((row, r) => {
      if (r === 0) return;
      if (normCode(row[0])) raw = clean(row[0]);
      if (raw && isTitle(row[1])) out.added.push({code: normCode(raw), raw, title: clean(row[2]), ref: ref(added.name, r, 2, row[2])});
    });
  }
  if (updated) {
    let raw = null;
    rowsOf(updated.sheet).forEach((row, r) => {
      if (r === 0) return;
      if (normCode(row[0])) raw = clean(row[0]);
      if (raw && clean(row[1]).toLowerCase() === 'ny text' && isTitle(row[2])) out.retitled.push({code: normCode(raw), raw, title: clean(row[3]), ref: ref(updated.name, r, 3, row[3])});
    });
  }
  if (inactive) {
    rowsOf(inactive.sheet).forEach((row, r) => {
      if (r === 0 || !normCode(row[0])) return;
      out.inactivated.push({code: normCode(row[0]), raw: clean(row[0]), title: clean(row[1]), ref: ref(inactive.name, r, 1, row[1])});
    });
  }
  if (!out.type) {
    const raws = [...out.added, ...out.inactivated].map(t => t.raw);
    if (raws.some(k => /^[A-Z][0-9]{2}\./.test(k))) out.type = 'ICD10';
    else if (raws.some(k => /^[A-Z]{2,3}[0-9]{2,3}$/.test(k))) out.type = 'KVA';
    else issues.push(`${name}: kunde inte avgöra om filen gäller ICD-10 eller KVÅ.`);
  }
  return out;
}

/** Text till XML i ISO-8859-1. Returnerar {text, reasons} eller kastar vid okänt tecken. */
function xmlText(title) {
  const reasons = [];
  let text = title.replace(/&/g, '&amp;');
  if (/[<>]/.test(text)) reasons.push('< och > skrivs som ”mindre än” / ”mer än”.');
  text = text.replace(/>/g, 'mer än').replace(/</g, 'mindre än');
  let out = '';
  for (const ch of text) {
    if (replacements[ch] !== undefined) { out += replacements[ch]; reasons.push(`Tecknet ”${ch}” skrivs som ”${replacements[ch]}”.`); }
    else if (ch.codePointAt(0) > 255) throw Error(`tecknet ”${ch}” kan inte skrivas i ISO-8859-1.`);
    else out += ch;
  }
  return {text: out, reasons: [...new Set(reasons)]};
}

/**
 * Sammanställer en terminologi från en eller flera ändringsfiler (t.ex. KM + KK).
 * year: året då ändringarna börjar gälla. extra: koder som ändå ska med trots att de ser ut som kategori.
 */
export function buildTerms(files, type, year, extra = []) {
  const issues = [];
  const notes = [];
  const omitted = [];
  if (!terminologies[type]) return {issues: ['Okänd terminologi.'], notes, omitted, terms: []};
  if (!Number.isInteger(year) || year < 2000 || year > 2100) issues.push('Året måste vara ett heltal mellan 2000 och 2100.');
  const forced = new Set(extra);
  const seen = new Map();
  const terms = [];
  const latest = new Map();
  for (const f of files) for (const t of f.retitled) latest.set(t.code, t); // senaste titeln gäller
  const sources = {
    Ny: files.flatMap(f => f.added),
    Inaktiverad: files.flatMap(f => f.inactivated),
    'Ändrad titel': [...latest.values()],
  };
  const from = {Ny: `${year}-01-01`, Inaktiverad: EXISTING_FROM, 'Ändrad titel': EXISTING_FROM};
  const to = {Ny: OPEN_TO, Inaktiverad: `${year - 1}-12-31`, 'Ändrad titel': OPEN_TO};
  for (const group of groups) {
    for (const t of [...sources[group]].sort(byCode)) {
      if (!isRegistrable(type, t.raw) && !forced.has(t.code)) { omitted.push({...t, group}); continue; }
      if (seen.has(t.code)) {
        if (seen.get(t.code) !== group) notes.push(`${t.raw} finns både som ”${seen.get(t.code)}” och ”${group}” och tas bara med som ”${seen.get(t.code)}”.`);
        continue;
      }
      seen.set(t.code, group);
      if (!t.title) { issues.push(`${t.raw} (${group}): titel saknas i ${t.ref.sheet} ${t.ref.cell}.`); continue; }
      let xml;
      try { xml = xmlText(t.title); } catch (e) { issues.push(`${t.raw}: ${e.message}`); continue; }
      terms.push({code: t.code, raw: t.raw, title: t.title, group, from: from[group], to: to[group], xml: xml.text, reasons: xml.reasons, ref: t.ref});
    }
  }
  const dates = [...new Set(files.map(f => f.date).filter(Boolean))];
  if (dates.length > 1) issues.push(`Filerna gäller från olika datum (${dates.join(', ')}). Välj filer från samma årgång.`);
  if (dates.length && yearStart(dates[0]) !== year) notes.push(`Filerna anger ${dates[0]}; valt år ${year}. Kontrollera årgången.`);
  if (type === 'KVA') {
    const names = files.map(f => f.name).join(' ');
    if (!/(^|[^A-Z])KM/i.test(names) || !/(^|[^A-Z])KK/i.test(names)) notes.push('KVÅ brukar bestå av både KM (medicinska) och KK (kirurgiska) åtgärder. Kontrollera att båda filerna är med.');
  }
  if (!terms.length && !issues.length) issues.push('Inga koder att exportera.');
  return {issues, notes, omitted, terms};
}

export function serializeXml(terms, type) {
  const t = terminologies[type];
  const lines = [`<?xml version='1.0' encoding='ISO-8859-1' ?><Terminologies><Terminology><Basic><Description>${t.description}</Description></Basic><ID>${t.id}</ID>`];
  for (const x of terms) lines.push(`<Term><Name>${x.code}</Name><ValidFrom>${x.from} 00:00:00</ValidFrom><ValidTo>${x.to} 00:00:00</ValidTo><Concept>${x.xml}</Concept></Term>`);
  lines.push('</Terminology></Terminologies>');
  return lines.join('\r\n') + '\r\n';
}

export function encodeLatin1(text) {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c > 255) throw Error(`Tecknet ”${text[i]}” kan inte skrivas i ISO-8859-1.`);
    bytes[i] = c;
  }
  return bytes;
}
