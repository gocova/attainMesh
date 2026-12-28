import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseClipboardRange, importCsv, exportCsv, applyTableCommand, replaceTable } from '../../src/model/table.ts';
const map = [{ label: 'ID', type: 'text' }, { label: 'Quota', type: 'money' }, { label: 'Note', type: 'text' }];
const parse = text => importCsv(parseCsv(text), map, 0, 'table', ['id', 'quota', 'note']);

test('CSV round trip retains text keys, zero, null, empty text and quoted fields', () => {
  const input = parse('ID,Quota,Note\r\n001,0,"hello, ""world"""\r\n002,,""\r\n');
  assert.deepEqual(input.rows.map(r => r.cells), [{ id: '001', quota: 0, note: 'hello, "world"' }, { id: '002', quota: null, note: '' }]);
  assert.deepEqual(parse(exportCsv(input)), input);
  assert.throws(() => parseCsv('ID,Quota\na,"oops'), /Unclosed/);
  assert.throws(() => parseCsv('ID,Quota\na,1,2'), /same number/);
});

test('transactions reject invalid ranges, duplicates and conversions without mutating input', () => {
  const table = parse('ID,Quota,Note\n001,5,a\n002,6,b\n');
  const original = structuredClone(table);
  assert.throws(() => applyTableCommand(table, { kind: 'range', row: 0, column: 1, values: [['10'], ['bad']] }), /finite/);
  assert.throws(() => applyTableCommand(table, { kind: 'range', row: 1, column: 0, values: [['001']] }), /Duplicate/);
  assert.throws(() => applyTableCommand(table, { kind: 'range', row: 1, column: 1, values: [['1'], ['2']] }), /beyond/);
  assert.throws(() => applyTableCommand(table, { kind: 'range', row: 0.5, column: 1, values: [['1']] }), /beyond/);
  assert.throws(() => applyTableCommand(table, { kind: 'range', row: 0, column: 1, values: [['1'], ['2', 'b']] }), /rectangular/);
  assert.deepEqual(table, original);
  const edited = applyTableCommand(table, { kind: 'range', row: 0, column: 1, values: [['0'], [null]] });
  assert.deepEqual(edited.rows.map(r => r.cells.quota), [0, null]);
  assert.equal(edited.rows[0].key, table.rows[0].key);
});

test('clipboard ranges preserve cells with embedded tabs, newlines and quoted empties', () => {
  assert.deepEqual(parseClipboardRange('001\t"a\tb\r\nc"\t""\r\n002\t"say ""hi"""\t\r\n'), [
    ['001', 'a\tb\r\nc', ''], ['002', 'say "hi"', null],
  ]);
  assert.throws(() => parseClipboardRange('001\t"broken'), /Unclosed/);
});

test('mapping preserves explicit currency metadata and rejects invalid key positions', () => {
  const input = parseCsv('ID,Quota,Note\n001,12,z\n');
  const ids = ['id', 'quota', 'note'];
  const euro = [map[0], { ...map[1], currency: ' eur ' }, map[2]];
  const table = importCsv(input, euro, 0, 'table', ids);
  assert.equal(table.columns[1].currency, 'EUR');
  assert.equal(applyTableCommand(table, { kind: 'change-type', id: 'quota', type: 'money' }), table);
  assert.throws(() => importCsv(input, euro, 0.5, 'table', ids), /select a key/);
  assert.throws(() => importCsv(input, euro, 0, 'table', ['id', 'id', 'note']), /select a key/);
  assert.throws(() => importCsv(input, [map[0], { ...map[1], currency: 'EURO' }, map[2]], 0, 'table', ids), /currency code/);
});

test('row and column operations validate atomically and preserve identities', () => {
  let table = parse('ID,Quota,Note\n001,5,12\n');
  table = applyTableCommand(table, { kind: 'add-row', key: '002', rowId: 'new-id' });
  table = applyTableCommand(table, { kind: 'add-column', id: 'extra', label: 'Extra', type: 'text' });
  table = applyTableCommand(table, { kind: 'rename-column', id: 'extra', label: 'Other' });
  table = applyTableCommand(table, { kind: 'change-type', id: 'note', type: 'ratio' });
  assert.equal(table.rows[0].cells.note, 12); assert.equal(table.rows[1].key, 'new-id');
  assert.throws(() => applyTableCommand(table, { kind: 'remove-column', id: 'id' }), /key column/);
  assert.throws(() => applyTableCommand(table, { kind: 'add-row', key: '001', rowId: 'other' }), /Duplicate/);
  table = applyTableCommand(table, { kind: 'remove-column', id: 'extra' });
  table = applyTableCommand(table, { kind: 'remove-row', rowId: 'new-id' });
  assert.equal(table.rows.length, 1); assert.equal(table.columns.length, 3);
  const draft = { revision: 1, diagnostics: [], project: { id: 'p', label: 'P', tables: [table], programs: [], scenarios: [], policies: [] } };
  assert.equal(replaceTable(draft, table).revision, 2);
});

test('automatic row identities survive edits to duplicate or blank CSV IDs', () => {
  const csv = parseCsv('ID,Quota,Note\n001,5,a\n001,6,b\n,7,c\n');
  const identities = ['row-a', 'row-b', 'row-c'];
  const table = importCsv(csv, map, () => identities.shift(), 'table', ['id', 'quota', 'note']);
  assert.equal(table.keyColumn, undefined);
  const edited = applyTableCommand(table, { kind: 'range', row: 0, column: 0, values: [[null], ['003']] });
  const added = applyTableCommand(edited, { kind: 'add-row', rowId: 'row-d' });
  const result = applyTableCommand(added, { kind: 'remove-row', rowId: 'row-b' });
  assert.deepEqual(result.rows.map(row => row.key), ['row-a', 'row-c', 'row-d']);
  assert.equal(exportCsv(result), '"ID","Quota","Note"\r\n,5,"a"\r\n,7,"c"\r\n,,\r\n');
});
