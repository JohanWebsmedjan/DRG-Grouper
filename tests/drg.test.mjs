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

test('fractional prices round to whole kronor and retain original source values', () => {
  for (const [price,expected] of [[334229.76,'334230'],[207498.24,'207498'],[100.5,'101'],[100,'100']]) {
    const data=inputs();
    data.main.book.Sheets['Full 2025'].B2.v=price;
    const result=analyze(data,defaults);
    assert.deepEqual(result.issues,[]);
    assert.equal(result.rows.full[0].fields[6],expected);
    assert.equal(result.rows.full[0].refs.price.value,price);
    assert.deepEqual(result.counts.full,{read:2,valid:2,rejected:0});
  }
});

test('invalid rows do not create false differences between source code sets', () => {
  const data=inputs();
  data.main.book.Sheets['Full 2025'].B2.v=-1;
  const result=analyze(data,defaults);
  assert.deepEqual(result.counts.full,{read:2,valid:1,rejected:1});
  assert.ok(!result.notes.some(n=>n.includes('annat kodurval')));
});

test('reads all 1468 source codes without a print-page or preview limit', () => {
  const codes=Array.from({length:1468},(_,i)=>`${String.fromCharCode(65+Math.floor(i/100))}${String(i%100).padStart(2,'0')}A`);
  const header=['DRG','Pris','Vikt','Vårdtidsgräns','Kostnadsgräns'];
  const prices=[header,...codes.map(code=>[code,334229.76,1,7,500])];
  const data={main:book({'Full 2025':prices,'35 2025':prices}),eye:book({'Eye 2025':prices}),text:book({'Text 2025':[['DRG','Text','Öppen/Sluten'],...codes.map(code=>[code,'Benämning','Slutenvård'])]}),fullSheet:'Full 2025',reducedSheet:'35 2025',eyeSheet:'Eye 2025',textSheet:'Text 2025'};
  const result=analyze(data,defaults);
  assert.deepEqual(result.issues,[]);
  for(const id of ['full','reduced','eye']) {
    assert.equal(result.rows[id].length,1468);
    assert.equal(parseSKV(encode1252(serialize(result.rows[id],defaults))).size,1468);
  }
});

test('only an existing code with empty text uses price text; care stays authoritative', () => {
  const data=inputs();
  const prices=name=>[['DRG','Pris','Vikt','Vårdtidsgräns','Kostnadsgräns','DRG-korttexten','Typ'],['C12O',123.5,1,7,500,name,'SV']];
  data.main=book({'Full 2025':prices('Ordinarie text'),'35 2025':prices('Reducerad text')});
  data.eye=book({'Eye 2025':prices('Ögontext')});
  assert.ok(analyze(data,defaults).issues.some(r=>r.includes('justeras manuellt')));
  for(const empty of [null,'','   ']) {
    data.text=book({'Text 2025':[['DRG','Text','Öppen/Sluten'],['C12O',empty,'Öppenvård']]});
    const result=analyze(data,defaults);
    assert.deepEqual(result.issues,[]);
    for(const [id,name] of [['full','Ordinarie text'],['reduced','Reducerad text'],['eye','Ögontext']]) {
      const row=result.rows[id][0];
      assert.equal(row.fields[1],name);
      assert.equal(row.fields[10],'31111');
      assert.equal(row.refs.text.cell,'F2');
      assert.equal(row.refs.care.sheet,'Text 2025');
      assert.ok(row.reasons.some(r=>r.includes('Benämningen är tom')));
    }
  }
  data.text.book.Sheets['Text 2025'].B2.v='Officiell text';
  assert.equal(analyze(data,defaults).rows.eye[0].name,'Officiell text');
  data.text.book.Sheets['Text 2025'].C2.v='okänd';
  assert.ok(analyze(data,defaults).issues.some(r=>r.includes('Öppen/Sluten')));
});

test('optional psychiatry export: weights and limits from clinic weights, price per weight point from the agreement', () => {
  const data=inputs();
  // Samma struktur som Socialstyrelsens prospektiva klinikvikter
  data.psych=book({'Blad1':[['Prospektiva klinikvikter, Psykiatri, NordDRG 2025'],['Beräknad kostnad för vikten 1 är 75 996kr'],[],['Typ','DRG','MDC','DRG-korttexten','Vikt 2025','Kostnads-ytterfallsgräns','Vårdtids-ytterfallsgräns','Beräkningsgrund'],['SV','A01A','19','Kort',2.469,400000,27,'KPP'],['OV','A02A','19','Kort O',0.05,10647,null,'KPP']]});
  data.psychSheet='Blad1';
  assert.deepEqual(analyze(inputs(),defaults).rows.psych,undefined);
  const result=analyze(data,defaults);
  assert.deepEqual(result.issues,[]);
  const [a,b]=result.rows.psych;
  // 1000 kr / vikt 1,2345 i 100 %-fliken × psykiatrivikt 2,469 = 2000 kr
  assert.deepEqual(a.fields.slice(6,11),['2000','2,469','27','400000','31311']);
  assert.deepEqual(b.fields.slice(6,11),['50','0,05','0','0','31111']);
  assert.equal(a.refs.price.sheet,'Full 2025');
  assert.equal(a.refs.weight.cell,'E5');
  assert.ok(a.reasons.some(r=>r.startsWith('Psykiatri: pris')));
  assert.ok(new TextDecoder('windows-1252').decode(encode1252(serialize(result.rows.psych,defaults))).startsWith('A01A;Ögonåtgärd;1997-01-01;;2025-01-01;;2000;2,469;27;400000;31311;\r\n'));
  // Kod som saknas i 100 %-fliken stoppar exporten
  data.psych.book.Sheets.Blad1.B6.v='Z99Z';
  assert.ok(analyze(data,defaults).issues.some(r=>r.includes('Z99Z')));
});
