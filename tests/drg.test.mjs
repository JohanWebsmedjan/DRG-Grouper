import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { analyze, defaults, readBook, serialize, encode1252, parseSKV, compare } from '../lib/drg.mjs';

function book(sheets) {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  return readBook(XLSX.write(wb, {type:'buffer', bookType:'xlsx'}), 'syntetiskt.xlsx');
}
function inputs() {
  const header = ['DRG','Pris','Vikt','Vårdtidsgräns','Kostnadsgräns'];
  return {
    main: book({'Full 2025':[header,['A01A',1000,1.2345,7,99999999],['A02A',200,0.2,4,500]],'35 2025':[header,['A01A',350,1.2345,1,10],['A02A',70,0.2,1,10]]}),
    eye: book({'Eye 2025':[header,['A01A',900,1.2345,7,99999999],['A02A',150,0.2,4,500]]}),
    text: book({'Text 2025':[['DRG','Text','Öppen/Sluten'],['A01A','Ögonåtgärd','Slutenvård'],['A02A','Besök','Öppenvård']]}),
    fullSheet:'Full 2025', reducedSheet:'35 2025', eyeSheet:'Eye 2025', textSheet:'Text 2025'
  };
}
test('three exports preserve prices, Swedish characters, rounding and inherited limits', () => {
  const result = analyze(inputs(), defaults);
  assert.deepEqual(result.issues, []);
  assert.equal(result.rows.full[0].fields[7], '1,235');
  assert.equal(result.rows.reduced[0].fields[6], '350');
  assert.deepEqual(result.rows.reduced[0].fields.slice(8,11), ['7','9999999','31311']);
  assert.deepEqual(result.rows.eye[1].fields.slice(8,11), ['0','0','31111']);
  for (const rows of Object.values(result.rows)) {
    const bytes = encode1252(serialize(rows, defaults));
    const parsed = parseSKV(bytes);
    assert.equal(parsed.get('A01A')[1], 'Ögonåtgärd');
    assert.deepEqual(compare(rows, parsed), {same:2,added:[],removed:[],changes:[]});
    assert.ok(new TextDecoder('windows-1252').decode(bytes).endsWith(';\r\n'));
  }
});
test('invalid rules and missing terminology block export', () => {
  assert.ok(analyze(inputs(), {...defaults,start:'2025-02-30'}).issues.length);
  const data = inputs();
  data.text = book({'Text 2025':[['DRG','Text','Öppen/Sluten'],['A02A','Besök','Öppenvård']]});
  assert.ok(analyze(data,defaults).issues.some(x=>x.includes('saknas i DRG-textlistan')));
});
test('unsupported characters and duplicate reference codes are rejected', () => {
  assert.throws(()=>encode1252('😀'), /Windows-1252/);
  const rows = analyze(inputs(), defaults).rows.full;
  assert.throws(()=>parseSKV(encode1252(serialize([rows[0],rows[0]], defaults))), /dubbel kod/);
});
