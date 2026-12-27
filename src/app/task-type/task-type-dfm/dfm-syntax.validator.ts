type TokenKind = 'word' | '{' | '}' | ';' | '-' | '=' | '->' | '(' | ')' | '[' | ']' | 'end' | 'invalid';

export interface Token {
  kind: TokenKind;
  value: string;
  offset: number;
}

export interface DfmSyntaxIssue {
  line: number | null;
  column: number | null;
  endLine?: number;
  endColumn?: number;
  code?: string;
  fact?: string;
  dimension?: string;
}

interface HierarchyReference {
  name: string;
  kind: 'shared' | 'cross';
  // the hierarchy declaration the reference occurs in, or null if it occurs in a dimension
  owner: string | null;
}

// Mirrors the tokenizer of the DFM parser: Java's Character.isWhitespace (no non-breaking spaces)
// and Character.isLetterOrDigit on UTF-16 characters (letters and decimal digits, no supplementary characters).
const WHITESPACE = '(?:[\\t\\n\\u000B\\f\\r\\u001C-\\u001F]|(?![\\u00A0\\u2007\\u202F])[\\p{Zs}\\p{Zl}\\p{Zp}])+';
const WORD = '[\\p{L}\\p{Nd}_]+';
const COMMENT = '\\/\\/[^\\n]*';
const TOKEN_PATTERN = new RegExp(`${WHITESPACE}|${COMMENT}|${WORD}|->|[{};=\\-()\\[\\]]`, 'uy');
const WORD_PATTERN = new RegExp(`^${WORD}$`, 'u');
const WHITESPACE_PATTERN = new RegExp(`^${WHITESPACE}$`, 'u');
const COMMENT_PATTERN = new RegExp(`^${COMMENT}$`, 'u');
const SUPPLEMENTARY_CHARACTER = /[\u{10000}-\u{10FFFF}]/u;
// cannot be the name of a fact, dimension or hierarchy
const DECLARATION_KEYWORDS = new Set(['fact', 'dimension', 'hierarchy', 'descriptive', 'shared', 'cross']);

/**
 * Mirrors DfmParser.parse. With `fragment`, it mirrors DfmParser.parseFragment, which is used for parts of a model
 * (evaluation criteria) and accepts a referenced hierarchy with fewer than two incoming connections. The rules for
 * unique names and convergences apply to fragments as well.
 */
export function isValidDfmSyntax(source: string, options: {fragment?: boolean} = {}): boolean {
  return getDfmSyntaxIssue(source, options) === null;
}

/** First local issue only. The task app supplies the authoritative, localized diagnostics. */
export function getDfmSyntaxIssue(source: string, options: {fragment?: boolean} = {}): DfmSyntaxIssue | null {
  const tokens = tokenize(source);
  const parser = new DfmSyntaxParser(tokens, source, !options.fragment);
  if (tokens.length > 1 && parser.parse())
    return null;
  if (!parser.issue)
    return {line: null, column: null};
  const {offset, length, ...details} = parser.issue;
  const before = source.slice(0, offset);
  const line = before.split('\n').length;
  const column = offset - before.lastIndexOf('\n');
  return {...details, line, column, endLine: line, endColumn: column + length};
}

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let position = 0;

  while (position < source.length) {
    TOKEN_PATTERN.lastIndex = position;
    const match = TOKEN_PATTERN.exec(source);
    if (!match) {
      tokens.push({kind: 'invalid', value: source[position], offset: position});
      break;
    }

    position = TOKEN_PATTERN.lastIndex;
    const value = match[0];
    if (WHITESPACE_PATTERN.test(value) || COMMENT_PATTERN.test(value))
      continue;

    let kind: TokenKind;
    if (WORD_PATTERN.test(value)) {
      kind = SUPPLEMENTARY_CHARACTER.test(value) ? 'invalid' : 'word';
    } else
      kind = value as TokenKind;
    tokens.push({kind, value, offset: match.index});
  }

  tokens.push({kind: 'end', value: '', offset: source.length});
  return tokens;
}

// Keep this grammar aligned with the DfmParser used by the DFM task app.
// A shared hierarchy or cross-dimensional attribute joins several branches: in a complete model every referenced
// hierarchy needs at least MIN_CONNECTIONS incoming connections. They are counted like the edges of the graph.
const MIN_CONNECTIONS = 2;

// The levels of a dimension or hierarchy declaration. A level is reached from one level, or it is a convergence:
// it is reached from exactly two levels and all connections to it are written with '->'. Parallel connections of
// the same two levels count once; recursive connections and connections to references are not counted.
interface LevelContainer {
  kind: 'dimension' | 'hierarchy';
  name: string;
  // every chain of a dimension starts with the name of the dimension (a reference counts by its name)
  startsWithOwnName: boolean;
  levels: Set<string>;
  chainParts: Set<string>;
  // the hierarchies the container refers to with {shared} or {cross}
  references: string[];
  // target level -> source level -> whether each connection is a convergence
  incoming: Map<string, Map<string, boolean[]>>;
}

function levelContainer(kind: 'dimension' | 'hierarchy', name: string): LevelContainer {
  return {
    kind, name, startsWithOwnName: true, levels: new Set<string>(), references: [], chainParts: new Set<string>(),
    incoming: new Map<string, Map<string, boolean[]>>()
  };
}

interface DimensionDeclaration {
  name: string;
  // the hierarchy the first chain consists of, if that chain is a single reference; the fact connects to it
  firstChainReference: string | null;
  owner: string | null;
}

class DfmSyntaxParser {
  issue?: {offset: number; length: number; code?: string; fact?: string; dimension?: string};
  private position = 0;
  private factName: string | null = null;
  private readonly dimensions: DimensionDeclaration[] = [];
  private readonly hierarchyDeclarations = new Set<string>();
  private readonly containers: LevelContainer[] = [];
  private readonly hierarchyContainers = new Map<string, LevelContainer>();
  private readonly hierarchyReferences: HierarchyReference[] = [];
  // a connection from a level to a reference; identical connections yield one edge
  private readonly levelConnections: Array<{target: string; key: string}> = [];
  private readonly connections: Array<{fact: string; dimension: string; descriptor: string}> = [];

  constructor(private readonly tokens: Token[], private readonly source: string, private readonly complete: boolean) {
  }

  parse(): boolean {
    while (!this.is('end')) {
      const start = this.position;
      let connection = false;
      if (this.acceptWord('fact')) {
        if (!this.parseFact())
          return false;
      } else if (this.acceptWord('dimension')) {
        if (!this.parseDimension())
          return false;
      } else if (this.acceptWord('hierarchy')) {
        if (!this.parseHierarchyDeclaration())
          return false;
      } else {
        connection = true;
        if (!this.parseConnection())
          return false;
      }

      if (!this.semicolon(connection ? 'CONNECTION' : 'DECLARATION', start))
        return false;
    }

    if (!this.resolveHierarchyReferences())
      return false;

    const incoming = new Map<string, Set<string>>();
    const addIncoming = (hierarchy: string, key: string) =>
      incoming.set(hierarchy, (incoming.get(hierarchy) ?? new Set<string>()).add(key));
    this.levelConnections.forEach(({target, key}) => addIncoming(target, key));

    const connected = new Set<string>();
    const resolved = this.connections.every(connection => {
      if (connection.fact !== this.factName)
        return false;
      const dimension = this.dimensions.find(candidate => candidate.name === connection.dimension);
      const key = `${connection.dimension}|${connection.descriptor}`;
      if (!dimension || connected.has(key))
        return false;
      connected.add(key);
      dimension.owner = connection.fact;
      if (dimension.firstChainReference !== null)
        addIncoming(dimension.firstChainReference, `fact|${connection.fact}|${connection.descriptor}`);
      return true;
    });
    return resolved && this.hasEnoughConnections(incoming)
      && (!this.complete || this.factName === null || this.dimensions.every(dimension => dimension.owner !== null))
      && this.containers.every(container => this.hasValidLevelConnections(container) && this.isAcyclic(container)
        && this.hasUniqueLevelNames(container) && this.hasValidFactAndDimensionNames(container));
  }

  // Peel off levels without successors, ignoring recursive connections (not in incoming).
  private isAcyclic(container: LevelContainer): boolean {
    const counts = new Map([...container.levels].map(level => [level, 0]));
    for (const sources of container.incoming.values())
      for (const source of sources.keys())
        counts.set(source, (counts.get(source) ?? 0) + 1);
    const leaves = [...container.levels].filter(level => counts.get(level) === 0);
    for (const leaf of leaves) {
      for (const source of container.incoming.get(leaf)?.keys() ?? []) {
        const count = (counts.get(source) ?? 0) - 1;
        counts.set(source, count);
        if (!count)
          leaves.push(source);
      }
    }
    return leaves.length === container.levels.size;
  }

  // no level is named like the fact; every chain of a dimension starts with the name of the dimension, which is used
  // for no other level, neither further down a chain nor in another dimension (hierarchy declarations are exempt)
  private hasValidFactAndDimensionNames(container: LevelContainer): boolean {
    if (this.factName !== null && container.levels.has(this.factName))
      return false;
    if (container.kind !== 'dimension')
      return true;
    // a recursive connection of the first level is not in `incoming`
    if (!container.startsWithOwnName || container.incoming.has(container.name))
      return false;
    return ![...container.levels].some(level => level !== container.name
      && this.dimensions.some(dimension => dimension.name === level));
  }

  private hasValidLevelConnections(container: LevelContainer): boolean {
    return [...container.incoming.values()].every(sources => {
      const connections = [...sources.values()].flat();
      const convergence = connections.some(isConvergence => isConvergence);
      if (sources.size === 1)
        return !convergence;
      return sources.size === 2 && connections.every(isConvergence => isConvergence);
    });
  }

  // level names are unique within a dimension or hierarchy declaration and the hierarchies it refers to,
  // directly or through other hierarchies
  private hasUniqueLevelNames(container: LevelContainer): boolean {
    const names = new Set<string>(container.levels);
    const pending = [...container.references];
    const visited = new Set<string>();
    for (let index = 0; index < pending.length; index++) {
      const hierarchy = this.hierarchyContainers.get(pending[index]);
      if (!hierarchy || visited.has(pending[index]))
        continue;
      visited.add(pending[index]);
      for (const level of hierarchy.levels) {
        if (names.has(level))
          return false;
        names.add(level);
      }
      pending.push(...hierarchy.references);
    }
    return true;
  }

  private hasEnoughConnections(incoming: Map<string, Set<string>>): boolean {
    if (!this.complete)
      return true;
    return [...this.hierarchyDeclarations].every(name => (incoming.get(name)?.size ?? 0) >= MIN_CONNECTIONS);
  }

  private parseFact(): boolean {
    const name = this.takeDeclarationName();
    if (name === null || !this.expect('{'))
      return false;

    // a model has at most one fact
    if (this.factName !== null)
      return false;
    this.factName = name;
    // measures and descriptives have unique names
    const fields = new Set<string>();
    while (!this.accept('}')) {
      if (this.accept('{') && (this.takeWord()?.toLowerCase() !== 'descriptive' || !this.expect('}')))
        return false;
      const field = this.takeName();
      if (!field || fields.has(field))
        return false;
      fields.add(field);
      if (!this.semicolon('FACT_FIELD'))
        return false;
    }
    return true;
  }

  private parseDimension(): boolean {
    const name = this.takeDeclarationName();
    if (name === null || !this.expect('{') || this.dimensions.some(dimension => dimension.name === name))
      return false;

    const dimension: DimensionDeclaration = {name, firstChainReference: null, owner: null};
    this.dimensions.push(dimension);
    const container = `dimension:${this.dimensions.length}`;
    const levels = levelContainer('dimension', name);
    this.containers.push(levels);
    let first = true;
    while (true) {
      const chain = this.parseHierarchy(null, container, levels);
      if (chain === null)
        return false;
      if (first && chain.headIsReference)
        dimension.firstChainReference = chain.head;
      if (chain.head !== name)
        levels.startsWithOwnName = false;
      first = false;
      if (!this.semicolon('CHAIN'))
        return false;
      if (this.accept('}'))
        return true;
      if (this.is('end'))
        return this.unexpected();
    }
  }

  // hierarchy Name { chain; chain; }: at least one chain, every chain starts with the level of the first chain
  // and that level is no reference
  private parseHierarchyDeclaration(): boolean {
    const name = this.takeDeclarationName();
    if (name === null || !this.expect('{') || this.is('}'))
      return false;

    let entry: string | null = null;
    const levels = levelContainer('hierarchy', name);
    while (!this.accept('}')) {
      const chain = this.parseHierarchy(name, `hierarchy:${name}`, levels);
      if (chain === null || chain.head === null || chain.headIsReference)
        return false;
      if (entry !== null && entry !== chain.head)
        return false;
      entry = chain.head;
      if (!this.semicolon('CHAIN'))
        return false;
    }

    if (this.hierarchyDeclarations.has(name))
      return false;
    this.hierarchyDeclarations.add(name);
    this.containers.push(levels);
    this.hierarchyContainers.set(name, levels);
    return true;
  }

  // returns null for invalid syntax; a {shared} or {cross} reference must end its chain and cannot be optional
  private parseHierarchy(owner: string | null, container: string,
                         levels: LevelContainer): {head: string | null; headIsReference: boolean} | null {
    let head: string | null = null;
    let headIsReference = false;
    let previousName: string | null = null;
    let previousConnection = '';
    const before = levels.chainParts.size;
    if (this.is(';') || this.is('}')) {
      this.unexpected();
      return null;
    }
    while (!this.is(';') && !this.is('}')) {
      const optionalLevel = this.accept('(');
      let marker: string | null = null;
      if (this.accept('{')) {
        marker = this.takeWord();
        if (!marker || !this.expect('}'))
          return null;
        if (!['descriptive', 'shared', 'cross'].includes(marker.toLowerCase()))
          return null;
      }
      const nameToken = this.tokens[this.position];
      const name = this.takeName();
      if (!name)
        return null;
      if (optionalLevel && !this.expect(')'))
        return null;

      const kind = marker?.toLowerCase();
      const levelKey = `${name}|${kind ?? 'level'}|${optionalLevel}`;
      levels.chainParts.add(levelKey);
      if (previousName !== null)
        levels.chainParts.add(`${previousName}|${previousConnection}|${levelKey}`);
      const reference = kind === 'shared' || kind === 'cross';
      if (!reference && previousName === name && !previousConnection.startsWith('CONVERGENCE|'))
        return null;
      if (kind === 'shared' || kind === 'cross') {
        if (optionalLevel || (!this.is(';') && !this.is('}')))
          return null;
        this.hierarchyReferences.push({name, kind, owner});
        levels.references.push(name);
        if (previousName !== null)
          this.levelConnections.push({target: name, key: `${container}|${previousName}|${previousConnection}`});
      } else {
        levels.levels.add(name);
        if (previousName !== null && previousName !== name) {
          const sources = levels.incoming.get(name) ?? new Map<string, boolean[]>();
          levels.incoming.set(name, sources);
          sources.set(previousName, [...(sources.get(previousName) ?? []), previousConnection.startsWith('CONVERGENCE|')]);
        }
      }
      if (head === null) {
        head = name;
        headIsReference = reference;
      }

      if (this.is(';') || this.is('}'))
        break;

      const next = this.tokens[this.position];
      if (next.kind === 'word' && next.value.toLowerCase() === head
        && this.source.slice(nameToken.offset, next.offset).includes('\n')) {
        this.semicolon('CHAIN');
        return null;
      }
      if (kind === 'descriptive') {
        this.unexpected();
        return null;
      }
      const optionalConnection = this.accept('(');
      previousName = name;
      const connector = this.parseConnector();
      if (connector === null)
        return null;
      if (optionalConnection && !this.expect(')'))
        return null;
      previousConnection = `${connector}|${optionalConnection}`;
      if (this.is(';') || this.is('}')) {
        this.unexpected();
        return null;
      }
    }
    return levels.chainParts.size === before ? null : {head, headIsReference};
  }

  // every reference needs a declaration, a hierarchy is either shared or cross-dimensional, and declarations
  // must not refer to themselves, neither directly nor through other declarations
  private resolveHierarchyReferences(): boolean {
    const usedAs = new Map<string, string>();
    for (const reference of this.hierarchyReferences) {
      if (!this.hierarchyDeclarations.has(reference.name))
        return false;
      const firstUse = usedAs.get(reference.name);
      if (firstUse !== undefined && firstUse !== reference.kind)
        return false;
      usedAs.set(reference.name, reference.kind);
    }

    // true while a declaration is being visited, false once it is done
    const state = new Map<string, boolean>();
    const hasCycle = (name: string): boolean => {
      if (state.has(name))
        return false;
      state.set(name, true);
      for (const reference of this.hierarchyReferences.filter(candidate => candidate.owner === name)) {
        if (state.get(reference.name) === true || hasCycle(reference.name))
          return true;
      }
      state.set(name, false);
      return false;
    };
    return ![...this.hierarchyDeclarations].some(hasCycle);
  }

  // a connector is '-', '=' or '->', or a described connection: '-[text]-', '=[text]=' or '-[text]->';
  // returns its type and description, or null for invalid syntax
  private parseConnector(): string | null {
    if (this.accept('->'))
      return 'CONVERGENCE|';
    const opening = this.is('-') ? '-' : this.is('=') ? '=' : null;
    if (opening === null) {
      this.unexpected();
      return null;
    }
    this.position++;
    if (!this.accept('['))
      return `${opening === '=' ? 'MULTIPLE' : 'SIMPLE'}|`;
    const label = this.takeName();
    if (!label || !this.expect(']'))
      return null;
    if (opening === '=')
      return this.accept('=') ? `MULTIPLE|${label}` : null;
    if (this.accept('-'))
      return `SIMPLE|${label}`;
    return this.accept('->') ? `CONVERGENCE|${label}` : null;
  }

  private parseConnection(): boolean {
    const fact = this.takeName();
    if (fact === null)
      return false;
    const optional = this.accept('(');
    const opening = this.accept('-') ? '-' : this.accept('=') ? '=' : null;
    if (opening === null)
      return this.unexpected();
    let label = '';
    if (this.accept('[')) {
      const text = this.takeName();
      if (!text || !this.expect(']') || !this.expect(opening))
        return false;
      label = text;
    }
    if (optional && !this.expect(')'))
      return false;
    const dimension = this.takeName();
    if (dimension === null)
      return false;
    this.connections.push({fact, dimension, descriptor: `${opening}|${label}|${optional}`});
    return true;
  }

  // names are compared without regard to case, so they are kept in lower case
  private takeName(): string | null {
    return this.takeWord()?.toLowerCase() ?? null;
  }

  private takeDeclarationName(): string | null {
    const name = this.takeName();
    if (name === null || !DECLARATION_KEYWORDS.has(name))
      return name;
    const token = this.tokens[this.position - 1];
    this.issue = {offset: token.offset, length: token.value.length, code: 'DECLARATION_NAME_KEYWORD'};
    return null;
  }

  private takeWord(): string | null {
    if (!this.is('word')) {
      this.unexpected();
      return null;
    }
    return this.tokens[this.position++].value;
  }

  private acceptWord(value: string): boolean {
    if (!this.is('word') || this.tokens[this.position].value.toLowerCase() !== value)
      return false;
    this.position++;
    return true;
  }

  private expect(kind: TokenKind): boolean {
    if (this.accept(kind))
      return true;
    const previous = this.tokens[this.position - 1];
    if (!this.is('invalid') && previous && (kind === '}' || kind === ')' || kind === ']')) {
      this.issue = {offset: previous.offset + previous.value.length, length: 0};
      return false;
    }
    return this.unexpected();
  }

  private unexpected(): false {
    const token = this.tokens[this.position];
    const previous = this.tokens[this.position - 1];
    this.issue = token.kind === 'end' && previous
      ? {offset: previous.offset + previous.value.length, length: 0}
      : {offset: token.offset, length: token.value.length};
    return false;
  }

  private semicolon(context: 'DECLARATION' | 'CONNECTION' | 'FACT_FIELD' | 'CHAIN', start = 0): boolean {
    if (this.accept(';'))
      return true;
    if (this.is('invalid'))
      return this.unexpected();
    const previous = this.tokens[this.position - 1];
    this.issue = {offset: previous.offset + previous.value.length, length: 0, code: `EXPECTED_SEMICOLON_${context}`};
    if (context === 'CONNECTION') {
      this.issue.fact = this.tokens[start].value;
      this.issue.dimension = previous.value;
    }
    return false;
  }

  private accept(kind: TokenKind): boolean {
    if (!this.is(kind))
      return false;
    this.position++;
    return true;
  }

  private is(kind: TokenKind): boolean {
    return this.tokens[this.position].kind === kind;
  }
}
