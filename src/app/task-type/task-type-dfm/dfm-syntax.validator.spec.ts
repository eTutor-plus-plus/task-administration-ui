import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { getDfmSyntaxIssue, isValidDfmSyntax } from './dfm-syntax.validator';
import cases from './testdata/parser-cases.json';

// The sources belong to the graph fixtures that were produced by the real DFM parser, so they are all valid.
const FIXTURE_DIRECTORY = join(__dirname, 'testdata', 'graph-fixtures');
const validModels = readdirSync(FIXTURE_DIRECTORY)
  .filter(file => file.endsWith('.dfm'))
  .map(file => [file.replace(/\.dfm$/, ''), readFileSync(join(FIXTURE_DIRECTORY, file), 'utf8')]);

describe('isValidDfmSyntax', () => {
  it.each(['fact Hierarchy { x; };', 'dimension Fact { Fact; };', 'hierarchy Dimension { a; };',
    'fact Shared { x; };', 'dimension cross { cross; };', 'hierarchy DESCRIPTIVE { a; };'])(
    'marks a keyword used as declaration name (%s)', source => {
      const name = source.split(' ')[1];

      expect(getDfmSyntaxIssue(source)).toEqual(expect.objectContaining({
        code: 'DECLARATION_NAME_KEYWORD', column: source.indexOf(name) + 1, endColumn: source.indexOf(name) + 1 + name.length
      }));
    });

  it.each([
    ['DECLARATION', 'fact F { a; }', 'dimension D { D; };'],
    ['CONNECTION', 'Sales - Time', 'Sales - Place;'],
    ['FACT_FIELD', 'fact F { amount', '};'],
    ['CHAIN', 'dimension D { D - (day)', '};'],
    ['CHAIN', 'dimension D { D - day', 'D - week; };']
  ])('places a missing semicolon (%s) before trailing whitespace and comments', (context, first, rest) => {
    const source = `// model\r\n\r\n${first}   // comment\r\n\r\n${rest}`;
    expect(getDfmSyntaxIssue(source)).toMatchObject({
      code: `EXPECTED_SEMICOLON_${context}`,
      line: 3, column: first.length + 1, endLine: 3, endColumn: first.length + 1
    });
  });

  it('reports the actual token for a missing connector rather than assuming a new chain', () => {
    expect(getDfmSyntaxIssue('dimension D { D // comment\n\n  month; };')).toEqual({
      line: 3, column: 3, endLine: 3, endColumn: 8
    });
  });

  it.each([
    'dimension D { D - a -> b -> a; D -> b; };',
    'dimension D { D - x - y; D - x; };',
    'dimension D { D (-) ; };',
    'dimension D { D - {descriptive} label = category; };',
    'dimension D { D; }; dimension D { d; };'
  ])('rejects invalid chains or declarations even in fragments: %s', source => {
    expect(isValidDfmSyntax(source, {fragment: true})).toBe(false);
  });

  it.each(validModels)('should accept the valid model "%s"', (_, source) => {
    expect(isValidDfmSyntax(source)).toBe(true);
  });

  it.each([
    ['a shared hierarchy referenced only once', 'hierarchy h { a; };\ndimension d { d - {shared} h; };\n'],
    ['a cross attribute referenced only once', 'hierarchy h { a; };\ndimension d { d - {cross} h; };\n'],
  ])('should reject %s, but accept it as a fragment', (_, source) => {
    expect(isValidDfmSyntax(source)).toBe(false);
    expect(isValidDfmSyntax(source, {fragment: true})).toBe(true);
  });

  it('should accept an undeclared hierarchy in a fragment only', () => {
    const source = 'dimension d { d - {shared} h; };';

    expect(isValidDfmSyntax(source)).toBe(false);
    expect(isValidDfmSyntax(source, {fragment: true})).toBe(true);
    expect(isValidDfmSyntax('dimension d { d - x - {shared} h; d - y - {cross} h; };', {fragment: true})).toBe(false);
  });

  it('should accept a fragment of connections only', () => {
    const source = 'Sales - Time; Sales -[role]- Time; Sales - Shop;';

    expect(isValidDfmSyntax(source, {fragment: true})).toBe(true);
    expect(isValidDfmSyntax(source)).toBe(false);
    for (const invalid of ['Sales - Time; Other - Shop;', 'Sales - Time; Sales - Time;',
      'dimension Time { Time; }; Sales - Time;'])
      expect(isValidDfmSyntax(invalid, {fragment: true})).toBe(false);
  });

  it('should reject a second fact in a fragment', () => {
    expect(isValidDfmSyntax('fact A { x; }; fact B { y; };', {fragment: true})).toBe(false);
  });

  it.each([
    ['a missing semicolon after a fact', 'fact A { x; }\n'],
    ['an unclosed fact', 'fact A { x;\n'],
    ['a connection to an unknown dimension', 'fact A { x; };\nA - B;\n'],
    ['a connection from an unknown fact', 'dimension B { B - c; };\nA - B;\n'],
    ['a connection without declarations', 'A - B;\n'],
    ['an unexpected character', 'fact A { x; };\ndimension T { t # u; };\nA - T;\n'],
    ['a second fact', 'fact A { x; };\nfact B { y; };\n'],
    ['a second fact with the same name', 'fact A { x; };\nfact A { y; };\n'],
    ['empty input', ''],
    ['whitespace only', '  \n '],
  ])('should reject %s', (_, source) => {
    expect(isValidDfmSyntax(source)).toBe(false);
  });
});

// Each case was run against the current development build of DFM Core 1.17.0; `valid` is the verdict of
// DfmParser.parse. `fragmentValid` is the verdict of DfmParser.parseFragment (parts of a model, e.g. evaluation
// criteria) and defaults to `valid`. The validator must agree, otherwise users get no early feedback or a false error.
describe('isValidDfmSyntax parity with the DFM parser', () => {
  const entries = cases.map(({name, dfm, valid, ...rest}) => ({
    name, dfm, valid, fragmentValid: (rest as {fragmentValid?: boolean}).fragmentValid ?? valid
  }));

  it.each(entries.map(({name, dfm, valid}) => [name, dfm, valid] as [string, string, boolean]))(
    '%s',
    (_, source, valid) => {
      expect(isValidDfmSyntax(source)).toBe(valid);
    });

  it.each(entries.map(({name, dfm, fragmentValid}) => [name, dfm, fragmentValid] as [string, string, boolean]))(
    'as fragment: %s',
    (_, source, valid) => {
      expect(isValidDfmSyntax(source, {fragment: true})).toBe(valid);
    });
});
