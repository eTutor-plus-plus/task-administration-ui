import { isValidDfmSyntax } from './dfm-syntax.validator';
import { distributePoints, DfmSolutionPartKind, splitDfmSolution } from './dfm-solution-splitter';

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

  it('omits referenced parts and the whole solution on request', () => {
    const solution = [sales, store, customer, product, city, vat, 'Sales -[buyer]- Store;', 'Sales - Customer;',
      'Sales - Product;'].join('\n');

    const parts = splitDfmSolution(solution, {withoutReferences: true, withoutSolution: true});

    expect(parts.map(part => [part.kind, part.subtree])).toEqual([
      ['fact', sales], ['dimension', store], ['dimension', customer], ['dimension', product],
      ['hierarchy', city], ['hierarchy', vat],
      ['connection', 'Sales -[buyer]- Store;'], ['connection', 'Sales - Customer;'],
      ['connection', 'Sales - Product;']
    ]);
    expect(parts.every(part => isValidDfmSyntax(part.subtree, {fragment: true}))).toBe(true);
  });

  it('does not split a solution with syntax errors', () => {
    expect(splitDfmSolution('fact F { a; }; dimension D { D; }; F - D')).toEqual([]);
  });
});

describe('distributePoints', () => {
  const kinds: DfmSolutionPartKind[] =
    ['fact', 'dimension', 'dimension', 'dimension', 'connection', 'connection', 'connection'];

  it.each([
    ['without', kinds, [10, 20, 20, 20, 10, 10, 10]],
    ['with', [...kinds, 'solution' as const], [15, 15, 15, 15, 10, 10, 10, 10]]
  ])('weights the kinds %s the whole solution', (_, parts, expected) => {
    expect(distributePoints(parts, 100)).toEqual(expected);
  });

  it.each([7, 8, 11, 33, 99])('distributes %i points completely and as whole points', maxPoints => {
    const points = distributePoints(kinds, maxPoints)!;

    expect(points.every(value => Number.isInteger(value) && value >= 1)).toBe(true);
    expect(points.reduce((sum, value) => sum + value, 0)).toBe(maxPoints);
  });

  it('rejects points that cannot be distributed', () => {
    expect(distributePoints(kinds, 6)).toBeNull();
    expect(distributePoints(kinds, 10.5)).toBeNull();
    expect(distributePoints([], 10)).toBeNull();
  });
});
