import { isValidDfmSyntax } from './dfm-syntax.validator';
import { splitDfmSolution } from './dfm-solution-splitter';

describe('splitDfmSolution', () => {
  const sales = 'fact Sales { amount; {descriptive} clerk; };';
  const store = 'dimension Store { Store - {shared} city; };';
  const customer = 'dimension Customer { Customer - {shared} city; };';
  const city = 'hierarchy city { city - country - {cross} vat; city - zip; };';
  const vat = 'hierarchy vat { vat - class; };';
  const product = 'dimension Product { Product - {cross} vat; };';

  it('splits a solution into fact, dimensions, hierarchies and connections', () => {
    const solution = [sales, '// comment', store, customer, product, city, vat,
      'Sales - Store;', 'Sales (=[buyer]=) Customer;', 'Sales - Product;'].join('\n');

    const parts = splitDfmSolution(solution);

    expect(parts.map(part => [part.kind, part.name])).toEqual([
      ['fact', 'Sales'],
      ['dimension', 'Store'], ['dimension', 'Customer'], ['dimension', 'Product'],
      ['hierarchy', 'city'], ['hierarchy', 'vat'],
      ['connection', 'Sales-Store'], ['connection', 'Sales-Customer (buyer)'], ['connection', 'Sales-Product'],
      ['solution', '']
    ]);
    expect(parts.map(part => part.subtree)).toEqual([
      sales,
      '',
      '',
      '',
      '',
      vat,
      '',
      '',
      '',
      solution
    ]);
    expect(parts.filter(part => part.subtree).every(part => isValidDfmSyntax(part.subtree, {fragment: true}))).toBe(true);
  });

  it('creates one part for every connection of the same dimension', () => {
    const parts = splitDfmSolution('fact F { a; }; dimension D { D; }; F -[x]- D; F -[y]- D;');

    expect(parts.filter(part => part.kind === 'connection').map(part => [part.name, part.subtree])).toEqual([
      ['F-D (x)', 'fact F { a; };\ndimension D { D; };\nF -[x]- D;'],
      ['F-D (y)', 'fact F { a; };\ndimension D { D; };\nF -[y]- D;']
    ]);
  });

  it('uses the referenced dimension when deciding whether to leave a connection empty', () => {
    const source = 'fact F { a; }; dimension D { d - {shared} H; d - p - {shared} H; };'
      + ' dimension d { d - e; };'
      + ' hierarchy H { x; }; F - D; F - d;';
    const parts = splitDfmSolution(source);

    expect(parts.find(part => part.kind === 'connection' && part.name === 'F-D')?.subtree).toBe('');
    expect(parts.find(part => part.kind === 'connection' && part.name === 'F-d')?.subtree)
      .toBe('fact F { a; };\ndimension d { d - e; };\nF - d;');
  });

  it('ignores references in comments', () => {
    const source = [
      'fact F { a; };',
      'dimension D { D - {shared} H; };',
      'dimension E { E - {shared} H; };',
      'dimension G { G - {cross} C; };',
      'dimension Plain { Plain - value; // {cross} ignored',
      '};',
      'hierarchy H { level - {cross} C; };',
      'hierarchy C { value; };',
      'F - D;', 'F - E;', 'F - G;', 'F - Plain;'
    ].join('\n');

    const parts = splitDfmSolution(source);

    expect(parts.map(part => [part.kind, part.name, part.subtree === ''])).toEqual([
      ['fact', 'F', false],
      ['dimension', 'D', true], ['dimension', 'E', true], ['dimension', 'G', true],
      ['dimension', 'Plain', false],
      ['hierarchy', 'H', true], ['hierarchy', 'C', false],
      ['connection', 'F-D', true], ['connection', 'F-E', true], ['connection', 'F-G', true],
      ['connection', 'F-Plain', false],
      ['solution', '', false]
    ]);
    expect(parts.find(part => part.name === 'F-Plain')?.subtree).toContain('F - Plain;');
  });

  it('does not split a solution with syntax errors', () => {
    expect(splitDfmSolution('fact F { a; }; dimension D { D; }; F - D')).toEqual([]);
  });
});
