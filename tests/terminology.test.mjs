import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { buildTerms, encodeLatin1, isRegistrable, readChangeFile, serializeXml, yearStart } from '../lib/terminology.mjs';

// Syntetiska ändringsfiler med samma struktur som eHälsomyndighetens Excel-filer.
function file(name, intro, sheets) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([[intro], [], ['Publicerad 2024-10-29']]), 'Läs mig');
  for (const [sheet, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  return readChangeFile(XLSX.write(wb, {type: 'array', bookType: 'xlsx'}), name);
}
const icd = () => file('ICD-10 - Ändringar 2025-01-01.xlsx', 'Denna Excel-fil innehåller ändringar i ICD-10-SE som gäller från och med 2025-01-01', {
  'Nya koder': [['Ny kod', 'Ny egenskap', 'Nytt värde', 'Kommentar'], ['G12.2A', 'Titel', 'Amyotrofisk lateralskleros (ALS)', 'Ny'], ['G12.2A', 'Överordnad kod', 'G12.2', ''], [null, '', ''], ['G12.2B', 'Titel', 'Primär lateralskleros (PLS)', 'Ny']],
  'Uppdaterade koder': [['Uppdaterad kod', 'Typ av ändring ', 'Ändrad egenskap', 'Ändrat värde', 'Kommentar'], ['03', 'Ny text', 'Innehåll', 'Kapiteltext', ''], ['P93', 'Inaktiverad text', 'Name', 'Gammal', ''], [null, 'Ny text', 'Name', 'Ny kategoritext', ''], ['P93.9', 'Inaktiverad text', 'Name', 'Gammal titel', ''], [null, 'Ny text', 'Name', 'Ny titel > 2 år', ''], [null, 'Ny text', 'Exempel', 'Ignoreras', ''], ['U09.9', 'Ny text', 'Beskrivning', 'Ingen titeländring', '']],
  'Inaktiverade koder': [['Inaktiverad kod', 'Titel', 'Kommentar'], ['Z91.5W', ' Annan självdestruktivitet i den egna sjukhistorien', 'Utgår']],
});
const kva = (prefix, sheets) => file(`${prefix} - Ändringar i KVÅ 2025-01-01.xlsx`, 'Denna Excel-fil innehåller ändringar av åtgärder i Klassifikation av vårdåtgärder (KVÅ) som gäller från och med 2025-01-01', sheets);

test('ICD-10: new, inactivated and retitled codes in COSMIC order and format', () => {
  const f = icd();
  assert.equal(f.type, 'ICD10');
  assert.equal(f.date, '2025-01-01');
  const r = buildTerms([f], 'ICD10', yearStart(f.date));
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.terms.map(t => [t.code, t.group, t.from, t.to]), [
    ['G122A', 'Ny', '2025-01-01', '2099-12-31'],
    ['G122B', 'Ny', '2025-01-01', '2099-12-31'],
    ['Z915W', 'Inaktiverad', '1997-01-01', '2024-12-31'],
    ['P939', 'Ändrad titel', '1997-01-01', '2099-12-31'],
  ]);
  assert.deepEqual(r.omitted.map(o => o.raw), ['P93']);
  assert.equal(r.terms[3].ref.cell, 'D6');
  const xml = serializeXml(r.terms, 'ICD10');
  assert.ok(xml.startsWith("<?xml version='1.0' encoding='ISO-8859-1' ?><Terminologies><Terminology><Basic><Description>Diagnoskoder.</Description></Basic><ID>ICD10</ID>\r\n<Term><Name>G122A</Name><ValidFrom>2025-01-01 00:00:00</ValidFrom><ValidTo>2099-12-31 00:00:00</ValidTo><Concept>Amyotrofisk lateralskleros (ALS)</Concept></Term>\r\n"));
  assert.ok(xml.includes('<Concept>Annan självdestruktivitet i den egna sjukhistorien</Concept>'));
  assert.ok(xml.includes('<Concept>Ny titel mer än 2 år</Concept>'));
  assert.ok(xml.endsWith('</Term>\r\n</Terminology></Terminologies>\r\n'));
  const bytes = encodeLatin1(xml);
  assert.equal(bytes[xml.indexOf('ä')], 0xe4);
});

test('KVÅ: KM and KK are merged and sorted, groups and short codes are omitted', () => {
  const km = kva('KM', {
    'Nya koder': [['Ny kod', 'Ny egenskap', 'Nytt värde', 'Kommentar'], ['AV144 ', 'Titel', 'Strukturerad bedömning', 'Ny kod'], [null, 'Överordnad kod', 'AV'], ['AA110', 'Titel', 'Gammakameraundersökning', 'Ny kod']],
    'Uppdaterade koder': [['Uppdaterad kod', 'Typ av ändring', 'Ändrad egenskap', 'Ändrat värde', 'Kommentar'], ['AK', 'Inaktiverad text', 'Titel', 'Gammal'], [null, 'Ny text', 'Titel', 'Ny grupptitel'], ['AA010', 'Inaktiverad text', 'Titel', 'Gammal'], [null, 'Ny text', 'Titel', 'Angiografisk undersökning  med dubbelt mellanslag']],
    'Inaktiverade koder': [['Inaktiverad kod', 'Titel', 'Kommentar'], ['DK001', 'Anläggning av kateter', 'Utgår'], [], ['AK024', 'Röntgenundersökning', 'Utgår']],
  });
  const kk = kva('KK', {
    'Nya koder': [['Ny kod', 'Ny egenskap', 'Nytt värde', 'Kommentar'], ['ZKD', 'Titel', 'Tilläggskoder för ingrepp på urinrör', 'Ny kategori'], ['DCD05', 'Titel', 'Pluggning av trumhinneperforation – hål', 'Ny kod']],
    'Inaktiverade koder': [['Inaktiverad kod', 'Titel', 'Kommentar'], ['ABC01', 'Perkutan diskektomi', 'Utgår']],
  });
  assert.equal(km.type, 'KVA');
  const r = buildTerms([km, kk], 'KVA', 2025);
  assert.deepEqual(r.issues, []);
  assert.deepEqual(r.terms.map(t => t.code), ['AA110', 'AV144', 'DCD05', 'ABC01', 'AK024', 'DK001', 'AA010']);
  assert.deepEqual(r.omitted.map(o => o.raw).sort((a, b) => a.localeCompare(b)), ['AK', 'ZKD']);
  const xml = serializeXml(r.terms, 'KVA');
  assert.ok(xml.includes('<Description>Åtgärdskoder.</Description></Basic><ID>KVÅ</ID>'));
  assert.ok(xml.includes('<Concept>Angiografisk undersökning  med dubbelt mellanslag</Concept>'));
  assert.ok(xml.includes('<Concept>Pluggning av trumhinneperforation - hål</Concept>'));
  assert.ok(r.terms.find(t => t.code === 'DCD05').reasons.some(x => x.includes('–')));
  // Kategorin kan tas med manuellt
  assert.ok(buildTerms([km, kk], 'KVA', 2025, ['ZKD']).terms.some(t => t.code === 'ZKD'));
});

test('year start, registrable codes and blocking errors', () => {
  assert.equal(yearStart('2025-01-01'), 2025);
  assert.equal(yearStart('2024-10-22'), 2025);
  assert.equal(yearStart('2025-07-01'), 2026);
  assert.ok(isRegistrable('ICD10', 'G12.2A') && !isRegistrable('ICD10', 'G12') && !isRegistrable('ICD10', 'G00-G09'));
  assert.ok(isRegistrable('KVA', 'DCD05') && !isRegistrable('KVA', 'ZKD') && !isRegistrable('KVA', 'KX'));
  const bad = kva('KM', {'Nya koder': [['Ny kod', 'Ny egenskap', 'Nytt värde'], ['AA111', 'Titel', 'Mätning 😀'], ['AA112', 'Titel', '']]});
  const r = buildTerms([bad], 'KVA', 2025);
  assert.equal(r.terms.length, 0);
  assert.ok(r.issues.some(x => x.includes('ISO-8859-1')));
  assert.ok(r.issues.some(x => x.includes('titel saknas')));
  assert.throws(() => encodeLatin1('€'), /ISO-8859-1/);
  const other = file('fel.xlsx', 'Något annat', {Blad1: [['a']]});
  assert.ok(other.issues.some(x => x.includes('saknas')));
});
