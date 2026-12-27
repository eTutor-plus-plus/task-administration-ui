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
      ['connection', 'Sales-Store'], ['connection', 'Sales-Customer'], ['connection', 'Sales-Product'],
      ['solution', '']
    ]);
    expect(parts.map(part => part.subtree)).toEqual([
      sales,
      [store, city, vat].join('\n'),
      [customer, city, vat].join('\n'),
      [product, vat].join('\n'),
      [city, vat].join('\n'),
      vat,
      [sales, store, city, vat, 'Sales - Store;'].join('\n'),
      [sales, customer, city, vat, 'Sales (=[buyer]=) Customer;'].join('\n'),
      [sales, product, vat, 'Sales - Product;'].join('\n'),
      solution
    ]);
    expect(parts.every(part => isValidDfmSyntax(part.subtree, {fragment: true}))).toBe(true);
  });

  it('creates one part for every connection of the same dimension', () => {
    const parts = splitDfmSolution('fact F { a; }; dimension D { D; }; F -[x]- D; F -[y]- D;');

    expect(parts.filter(part => part.kind === 'connection').map(part => [part.name, part.subtree])).toEqual([
      ['F-D', 'fact F { a; };\ndimension D { D; };\nF -[x]- D;'],
      ['F-D', 'fact F { a; };\ndimension D { D; };\nF -[y]- D;']
    ]);
  });

  it('resolves differently cased dimension and hierarchy names separately', () => {
    const source = 'fact F { a; }; dimension D { d - {shared} H; d - p - {shared} H; };'
      + ' dimension d { e - {shared} h; e - q - {shared} h; };'
      + ' hierarchy H { x; }; hierarchy h { y; }; F - D; F - d;';
    const parts = splitDfmSolution(source);

    expect(parts.find(part => part.kind === 'dimension' && part.name === 'D')?.subtree)
      .toBe('dimension D { d - {shared} H; d - p - {shared} H; };\nhierarchy H { x; };');
    expect(parts.find(part => part.kind === 'dimension' && part.name === 'd')?.subtree)
      .toBe('dimension d { e - {shared} h; e - q - {shared} h; };\nhierarchy h { y; };');
  });

  it('does not split a solution with syntax errors', () => {
    expect(splitDfmSolution('fact F { a; }; dimension D { D; }; F - D')).toEqual([]);
  });
});
