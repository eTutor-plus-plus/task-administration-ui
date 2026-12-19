export type DfmNodeType = 'FACT' | 'LEVEL' | 'DESCRIPTIVE' | 'SHARED' | 'CROSS';

export interface DfmNode {
  id: string;
  label: string;
  type: DfmNodeType;
  optional: boolean;
  details: string[];
}

export interface DfmEdge {
  source: string;
  target: string;
  connectionType: string;
  optional: boolean;
  label?: string | null;
}

export interface DfmGraph {
  nodes: DfmNode[];
  edges: DfmEdge[];
}

/**
 * An error of a DFM model reported by the task app.
 */
export interface DfmError {
  message: string;
  code?: string;
  line: number | null;
  column: number | null;
  /** One-based, exclusive end; equal to the start for an insertion. */
  endLine?: number;
  endColumn?: number;
  sourceFragment?: string;
  suggestedCorrection?: string;
}

/**
 * Error that is thrown if the DFM model could not be parsed by the task app. It contains all errors of the model.
 */
export class DfmParseError extends Error {
  constructor(readonly errors: DfmError[]) {
    super(errors.map(error => error.message).join('\n'));
    this.name = 'DfmParseError';
  }
}
