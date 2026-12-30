import { getDfmSyntaxIssue, Token, tokenize } from './dfm-syntax.validator';

type DeclarationKind = 'fact' | 'dimension' | 'hierarchy' | 'connection';

export type DfmSolutionPartKind = DeclarationKind | 'solution';

export interface DfmSplitOptions {
  /** Dimensions and hierarchies without the hierarchies they refer to, connections without fact and dimension. */
  withoutReferences?: boolean;
  /** No part for the whole solution. */
  withoutSolution?: boolean;
}

// the shares of the points per kind, without and with a criterion for the whole solution
const POINT_WEIGHTS: Record<DfmSolutionPartKind, number> =
  {fact: 1, dimension: 2, hierarchy: 2, connection: 1, solution: 0};
const POINT_WEIGHTS_WITH_SOLUTION: Record<DfmSolutionPartKind, number> =
  {fact: 3, dimension: 3, hierarchy: 3, connection: 2, solution: 2};

/**
 * A part of a DFM solution that is evaluated by its own criterion.
 */
export interface DfmSolutionPart {
  kind: DfmSolutionPartKind;
  /**
   * The declared name, or the names of the fact and the dimension of a connection, followed by its description in
   * parentheses if it has one; empty for the whole solution.
   */
  name: string;
  /**
   * A model fragment. Without the option to omit references, it is empty for a dimension or hierarchy with references
   * and for a connection to such a dimension.
   */
  subtree: string;
}

interface Declaration {
  kind: DeclarationKind;
  /** The declared name, or the fact of a connection. */
  name: string;
  /** The dimension of a connection. */
  dimension: string;
  /** The description of a connection. */
  label: string;
  /** The hierarchies referred to with {shared} or {cross}. */
  references: string[];
  text: string;
}

/**
 * Splits a solution into its fact, dimensions, hierarchies and fact-dimension connections, followed by the whole
 * solution unless it is omitted.
 *
 * @returns The parts, or an empty list if the solution has syntax errors.
 */
export function splitDfmSolution(source: string, options: DfmSplitOptions = {}): DfmSolutionPart[] {
  if (getDfmSyntaxIssue(source))
    return [];

  const declarations = readDeclarations(source);
  const find = (kind: DeclarationKind, name: string): Declaration => declarations.find(
    declaration => declaration.kind === kind && declaration.name === name)!;

  const toSubtree = (...included: Declaration[]): string =>
    declarations.filter(declaration => included.includes(declaration)).map(declaration => declaration.text).join('\n');
  // without references, a submodel would not be valid if it needs them
  const isComplete = (declaration: Declaration): boolean =>
    !!options.withoutReferences || !declaration.references.length;

  const parts = (['fact', 'dimension', 'hierarchy', 'connection'] as const).flatMap(kind =>
    declarations.filter(declaration => declaration.kind === kind).map((declaration): DfmSolutionPart => {
      if (kind !== 'connection')
        return {kind, name: declaration.name, subtree: isComplete(declaration) ? declaration.text : ''};

      const fact = find('fact', declaration.name);
      const dimension = find('dimension', declaration.dimension);
      let subtree = '';
      if (options.withoutReferences)
        subtree = declaration.text;
      else if (isComplete(dimension))
        subtree = toSubtree(fact, dimension, declaration);
      return {
        kind,
        name: `${fact.name}-${dimension.name}${declaration.label ? ` (${declaration.label})` : ''}`,
        subtree
      };
    }));
  return options.withoutSolution ? parts : [...parts, {kind: 'solution', name: '', subtree: source.trim()}];
}

/**
 * Distributes the points over the criteria of the parts, according to the weight of their kinds.
 *
 * @returns Whole points that add up to the maximum points, at least one per part; null if the maximum points are not a
 * whole number or less than the number of parts.
 */
export function distributePoints(kinds: DfmSolutionPartKind[], maxPoints: number): number[] | null {
  if (!kinds.length || !Number.isInteger(maxPoints) || maxPoints < kinds.length)
    return null;

  const weights = kinds.includes('solution') ? POINT_WEIGHTS_WITH_SOLUTION : POINT_WEIGHTS;
  const total = kinds.reduce((sum, kind) => sum + weights[kind], 0);
  const shares = kinds.map(kind => maxPoints * weights[kind] / total);
  const points = shares.map(Math.floor);
  // the points lost by rounding down go to the largest remainders
  shares.map((share, index) => ({index, remainder: share - points[index]}))
    .sort((a, b) => b.remainder - a.remainder)
    .slice(0, maxPoints - points.reduce((sum, value) => sum + value, 0))
    .forEach(({index}) => points[index]++);
  for (let empty = points.indexOf(0); empty >= 0; empty = points.indexOf(0)) {
    points[points.indexOf(Math.max(...points))]--;
    points[empty]++;
  }
  return points;
}

// a declaration ends with a ';' outside of braces
function readDeclarations(source: string): Declaration[] {
  const declarations: Declaration[] = [];
  let tokens: Token[] = [];
  let depth = 0;
  for (const token of tokenize(source)) {
    tokens.push(token);
    if (token.kind === '{')
      depth++;
    else if (token.kind === '}')
      depth--;
    else if (token.kind === ';' && depth === 0) {
      declarations.push(toDeclaration(source, tokens));
      tokens = [];
    }
  }
  return declarations;
}

function toDeclaration(source: string, tokens: Token[]): Declaration {
  const keyword = tokens[0].value;
  const kind = keyword === 'fact' || keyword === 'dimension' || keyword === 'hierarchy' ? keyword : 'connection';
  const bracket = tokens.findIndex(token => token.kind === '[');
  return {
    kind,
    name: tokens[kind === 'connection' ? 0 : 1].value,
    dimension: kind === 'connection' ? tokens[tokens.length - 2].value : '',
    label: kind === 'connection' && bracket >= 0 ? tokens[bracket + 1].value : '',
    references: tokens.filter((_, index) => index >= 3
      && ['shared', 'cross'].includes(tokens[index - 2].value)
      && tokens[index - 3].kind === '{' && tokens[index - 1].kind === '}').map(token => token.value),
    text: source.slice(tokens[0].offset, tokens[tokens.length - 1].offset + 1)
  };
}
