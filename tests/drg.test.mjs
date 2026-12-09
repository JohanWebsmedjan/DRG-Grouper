import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { analyze, candidates, defaults, readBook, serialize, encode1252, parseSKV, compare } from '../lib/drg.mjs';

function book(sheets, name = 'syntetiskt.xlsx') {
  const wb = XLSX.utils.book_new();
  for (const [sheet, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheet);
  return readBook(XLSX.write(wb, {type:'buffer', bookType:'xlsx'}), name);
}
// Samma uppställning som Socialstyrelsens prospektiva klinikvikter
const sosHeader = ['Typ','DRG','MDC','DRG-korttexten','Vikt 2025','Kostnads-ytterfallsgräns','Vårdtids-ytterfallsgräns','Beräkningsgrund'];
function sos(rows, title = 'Somatik') {
  return book({'Blad1':[[`Prospektiva klinikvikter, ${title}, NordDRG 2025`],['Beräknad på klinikvårdtillfällen enligt den nationella KPP-databasen för år 2023'],['Beräknad kostnad för vikten 1 är 75 996kr'],sosHeader,...rows]}, `klinikvikter-${title}.xlsx`);
}
function inputs() {
  const header = ['DRG','Pris','Vikt'];
  return {
    main: book({'Full 2025':[header,['A01A',1000,1.2345],['A02A',200,0.2],['Z40N',0,null]],'35 2025':[header,['A01A',350,1.2345],['A02A',70,0.2]]}),
    eye: book({'Eye 2025':[header,['A01A',900,1.2345],['A02A',150,0.2]]}),
    weights: sos([
      ['SV','A01A','01','Ögonåtg\nK',1.2345,99999999,7,'KPP'],
      ['OV','A02A','01','Besök O',0.2,500,null,'KPP'],
      ['SV','Z40N','99','Ny huvuddiagnos',null,null,null,'Ges ingen vikt'],
    ]),
    text: book({'Text 2024':[['DRG','MDC','Text','Kort Text','Öppen/Sluten'],['A01A','01','Ögonåtgärd','Ögonåtg K','Slutenvård']]}),
    fullSheet:'Full 2025', reducedSheet:'35 2025', eyeSheet:'Eye 2025', weightsSheet:'Blad1', textSheet:'Text 2024'
  };
}

test('sheet detection separates price lists, clinic weights and DRG texts', () => {
  const data = inputs();
  assert.deepEqual(candidates(data.main,'price'), ['Full 2025','35 2025']);
  assert.deepEqual(candidates(data.weights,'weights'), ['Blad1']);
  assert.deepEqual(candidates(data.weights,'price'), []);
  assert.deepEqual(candidates(data.main,'weights'), []);
  assert.deepEqual(candidates(data.text,'text'), ['Text 2024']);
});

test('codes, weights and limits come from Socialstyrelsen; prices are read as-is from the price list', () => {
  const result = analyze(inputs(), defaults);
  assert.deepEqual(result.issues, []);
  const [a, b, z] = result.rows.full;
  assert.deepEqual(a.fields, ['A01A','Ögonåtgärd','1997-01-01','','2025-01-01','','1000','1,235','7','9999999','31311']);
  assert.equal(a.refs.price.sheet, 'Full 2025');
  assert.equal(a.refs.weight.file, 'klinikvikter-Somatik.xlsx');
  assert.equal(a.refs.days.cell, 'G5');
  // Fullständigt namn saknas → Socialstyrelsens korttext, utan radbrytning
  assert.equal(b.name, 'Besök O');
  assert.equal(b.refs.text.file, 'klinikvikter-Somatik.xlsx');
  assert.deepEqual(b.fields.slice(6), ['200','0,2','0','0','31111']);
  // Ingen vikt från Socialstyrelsen → nollor
  assert.deepEqual(z.fields.slice(6), ['0','0','0','0','31311']);
  assert.equal(result.rows.reduced[0].fields[6], '350');
  assert.deepEqual(result.rows.reduced[0].fields.slice(8), ['7','9999999','31311']);
  assert.ok(result.notes.some(n => n.includes('DRG-texterna gäller 2024')));
  for (const rows of Object.values(result.rows)) {
    const bytes = encode1252(serialize(rows, defaults));
    const parsed = parseSKV(bytes);
    assert.equal(parsed.get('A01A')[1], 'Ögonåtgärd');
    assert.deepEqual(compare(rows, parsed), {same:3,added:[],removed:[],changes:[]});
    assert.ok(new TextDecoder('windows-1252').decode(bytes).endsWith(';\r\n'));
  }
});

test('without a DRG text file every name is the Socialstyrelsen short text', () => {
  const data = inputs();
  delete data.text; delete data.textSheet;
  const result = analyze(data, defaults);
  assert.deepEqual(result.issues, []);
  assert.equal(result.rows.full[0].name, 'Ögonåtg K');
  assert.ok(result.notes.some(n => n.includes('Ingen fil med DRG-texter')));
});

test('price list weight must match Socialstyrelsen and every weighted code needs a price', () => {
  const data = inputs();
  data.main.book.Sheets['Full 2025'].C2.v = 1.3;
  assert.ok(analyze(data, defaults).issues.some(x => x.includes('stämmer inte med Socialstyrelsens vikt')));
  const missing = inputs();
  missing.eye = book({'Eye 2025':[['DRG','Pris'],['A01A',900]]});
  assert.ok(analyze(missing, defaults).issues.some(x => x.startsWith('Ögon · A02A') && x.includes('saknas i prislistan')));
  const extra = inputs();
  extra.main.book.Sheets['Full 2025'] = XLSX.utils.aoa_to_sheet([['DRG','Pris'],['A01A',1000],['A02A',200],['Q99Q',5]]);
  assert.ok(analyze(extra, defaults).notes.some(n => n.includes('Q99Q')));
});

test('invalid rules and wrong year block export', () => {
  assert.ok(analyze(inputs(), {...defaults,start:'2025-02-30'}).issues.length);
  const issues = analyze(inputs(), {...defaults,year:2026}).issues;
  assert.ok(issues.some(x => x.includes('viktkolumnen')));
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
    assert.deepEqual(result.counts.full,{read:3,valid:3,rejected:0,ended:0});
  }
});

test('reads all 1471 clinic-weight codes without a print-page or preview limit', () => {
  const codes=Array.from({length:1471},(_,i)=>`${String.fromCharCode(65+Math.floor(i/100))}${String(i%100).padStart(2,'0')}A`);
  const prices=[['DRG','Pris'],...codes.map(code=>[code,334229.76])];
  const data={main:book({'Full 2025':prices,'35 2025':prices}),eye:book({'Eye 2025':prices}),weights:sos(codes.map(code=>['SV',code,'01','Kort',1,500,7,'KPP'])),fullSheet:'Full 2025',reducedSheet:'35 2025',eyeSheet:'Eye 2025',weightsSheet:'Blad1'};
  const result=analyze(data,defaults);
  assert.deepEqual(result.issues,[]);
  for(const id of ['full','reduced','eye']) {
    assert.equal(result.rows[id].length,1471);
    assert.equal(parseSKV(encode1252(serialize(result.rows[id],defaults))).size,1471);
  }
});

test('optional psychiatry export uses psychiatry clinic weights and its own price sheet without calculation', () => {
  const data=inputs();
  data.main.book.Sheets['Psyk 2025']=XLSX.utils.aoa_to_sheet([['DRG','Pris','Vikt'],['A01A',187636,2.469],['A02A',3800,0.05]]);
  data.main.book.SheetNames.push('Psyk 2025');
  data.psych=sos([['SV','A01A','19','Kort',2.469,400000,27,'KPP'],['OV','A02A','19','Kort O',0.05,10647,null,'KPP']],'Psykiatri');
  data.psychSheet='Blad1';
  assert.equal(analyze(inputs(),defaults).rows.psych,undefined);
  assert.equal(analyze(data,defaults).rows.psych,undefined);
  data.psychPriceSheet='Psyk 2025';
  const result=analyze(data,defaults);
  assert.deepEqual(result.issues,[]);
  const [a,b]=result.rows.psych;
  assert.deepEqual(a.fields.slice(6),['187636','2,469','27','400000','31311']);
  assert.deepEqual(b.fields.slice(6),['3800','0,05','0','0','31111']);
  assert.equal(a.refs.price.sheet,'Psyk 2025');
  assert.equal(a.refs.weight.file,'klinikvikter-Psykiatri.xlsx');
  // Fel prisflik (somatikvikter) upptäcks via viktkontrollen
  data.psychPriceSheet='Full 2025';
  assert.ok(analyze(data,defaults).issues.some(x=>x.startsWith('Psykiatri · A01A')&&x.includes('stämmer inte')));
});

test('a code the price list takes from the psychiatry weight list (T30N) uses psychiatry weight and limits', () => {
  const data=inputs();
  data.main.book.Sheets['Full 2025'].C2.v=2.469;
  assert.ok(analyze(data,defaults).issues.some(x=>x.startsWith('100 % · A01A')&&x.includes('läs in psykiatrins klinikvikter')));
  data.psych=sos([['SV','A01A','19','Kort',2.469,400000,27,'KPP']],'Psykiatri');
  data.psychSheet='Blad1';
  const result=analyze(data,defaults);
  assert.deepEqual(result.issues.filter(x=>x.startsWith('100 %')),[]);
  const a=result.rows.full[0];
  assert.deepEqual(a.fields.slice(6),['1000','2,469','27','400000','31311']);
  assert.equal(a.refs.weight.file,'klinikvikter-Psykiatri.xlsx');
  assert.ok(result.notes.some(n=>n.includes('100 % · A01A')));
  // 35 % har kvar somatikvikten och påverkas inte
  assert.equal(result.rows.reduced[0].fields[7],'1,235');
});

test('codes without weight get price 0 even when the price cell is empty', () => {
  const data=inputs();
  data.main.book.Sheets['Full 2025'].B4={t:'s',v:''};
  const result=analyze(data,defaults);
  assert.deepEqual(result.issues,[]);
  assert.deepEqual(result.rows.full[2].fields.slice(6),['0','0','0','0','31311']);
});

test('codes in last year\'s SKV that are missing from the new clinic weights end on 31 December', () => {
  const prevText = [
    'A01A;Ögonåtgärd;1997-01-01;;2024-01-01;;900;1,200;7;9999999;31311;',
    'Y14O;Ssk på distans;1997-01-01;;2024-01-01;;500;0,010;0;0;31111;',
    'B02N;Gammal kod;1997-01-01;2010-12-31;2010-01-01;2010-12-31;1;0,001;0;0;31311;',
  ].join('\r\n') + '\r\n';
  const map = parseSKV(encode1252(prevText));
  const result = analyze({...inputs(), previous:{full:{name:'DRGversion_2024.skv', map}}}, defaults);
  assert.deepEqual(result.issues, []);
  const y = result.rows.full.find(r => r.code === 'Y14O');
  assert.deepEqual(y.fields, ['Y14O','Ssk på distans','1997-01-01','2024-12-31','2024-01-01','2024-12-31','500','0,010','0','0','31111']);
  assert.equal(y.ended, true);
  assert.equal(y.care, 'Öppenvård');
  assert.equal(y.refs.prev.cell, 'rad 2');
  // Redan avslutade koder skrivs inte igen och andra varianter påverkas inte
  assert.ok(!result.rows.full.some(r => r.code === 'B02N'));
  assert.ok(!result.rows.reduced.some(r => r.code === 'Y14O'));
  assert.equal(result.counts.full.ended, 1);
  assert.equal(result.counts.full.rejected, 0);
  assert.ok(result.notes.some(n => n.includes('avslutas 2024-12-31: Y14O')));
  const line = serialize(result.rows.full, defaults).split('\r\n').find(l => l.startsWith('Y14O'));
  assert.equal(line, 'Y14O;Ssk på distans;1997-01-01;2024-12-31;2024-01-01;2024-12-31;500;0,010;0;0;31111;');
});
