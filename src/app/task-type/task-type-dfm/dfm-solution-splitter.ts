import { getDfmSyntaxIssue, Token, tokenize } from './dfm-syntax.validator';

type DeclarationKind = 'fact' | 'dimension' | 'hierarchy' | 'connection';

export type DfmSolutionPartKind = DeclarationKind | 'solution';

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
  /** A model fragment, or empty for a dimension or hierarchy with references or a connection to such a dimension. */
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
 * solution.
 *
 * @returns The parts, or an empty list if the solution has syntax errors.
 */
export function splitDfmSolution(source: string): DfmSolutionPart[] {
  if (getDfmSyntaxIssue(source))
    return [];

  const declarations = readDeclarations(source);
  const find = (kind: DeclarationKind, name: string): Declaration => declarations.find(
    declaration => declaration.kind === kind && declaration.name === name)!;

  const toSubtree = (...roots: Declaration[]): string => {
    const needed = new Set(roots);
    // a set also visits the entries added while iterating, so indirect references are included
    for (const declaration of needed)
      declaration.references.forEach(name => needed.add(find('hierarchy', name)));
    return declarations.filter(declaration => needed.has(declaration)).map(declaration => declaration.text).join('\n');
  };

  const parts = (['fact', 'dimension', 'hierarchy', 'connection'] as const).flatMap(kind =>
    declarations.filter(declaration => declaration.kind === kind).map((declaration): DfmSolutionPart => {
      if (kind !== 'connection')
        return {
          kind,
          name: declaration.name,
          subtree: (kind === 'dimension' || kind === 'hierarchy') && declaration.references.length
            ? '' : toSubtree(declaration)
        };

      const fact = find('fact', declaration.name);
      const dimension = find('dimension', declaration.dimension);
      return {
        kind,
        name: `${fact.name}-${dimension.name}${declaration.label ? ` (${declaration.label})` : ''}`,
        subtree: dimension.references.length ? '' : toSubtree(fact, dimension, declaration)
      };
    }));
  return [...parts, {kind: 'solution', name: '', subtree: source.trim()}];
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
