import { Inject, Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { API_URL } from '../../app.config';
import { DfmError, DfmGraph, DfmParseError } from './dfm-graph.model';

/**
 * Service for accessing the DFM specific API.
 */
@Injectable({providedIn: 'root'})
export class DfmService {

  /**
   * Creates a new instance of class DfmService.
   */
  constructor(private readonly http: HttpClient,
              @Inject(API_URL) private readonly apiUrl: string) {
  }

  /**
   * Parses the DFM model using the task app and returns its graph.
   *
   * @param source The DFM model.
   * @returns The graph.
   * @throws DfmParseError If the model is invalid; it contains all errors of the model.
   */
  async parse(source: string): Promise<DfmGraph> {
    console.info('[DfmService] Parsing DFM model');
    return this.request<DfmGraph>('parse', source, graph => {
      if (graph.edges.some(edge => edge.source === edge.target && edge.connectionType === 'MULTIPLE'))
        throw new Error('Backend returned a multiple recursive connection.');
    });
  }

  /**
   * Validates a fragment as an evaluation criterion without creating a graph.
   *
   * @throws DfmParseError If the fragment is invalid; it contains all errors of the fragment.
   */
  async validateFragment(source: string): Promise<void> {
    console.info('[DfmService] Validating DFM fragment');
    await this.request<void>('parse-fragment', source);
  }

  private async request<T>(path: string, source: string, validate?: (response: T) => void): Promise<T> {
    try {
      const response = await firstValueFrom(this.http.post<T>(
        `${this.apiUrl}/api/forward/dfm/api/dfm/${path}`,
        source,
        {headers: {'Content-Type': 'text/plain'}}
      ));
      validate?.(response);
      return response;
    } catch (err) {
      console.error('[DfmService] Failed parsing DFM model', err);
      const errors = err instanceof HttpErrorResponse && (err.status === 400 || err.status === 413)
        ? DfmService.readErrors(err.error)
        : null;
      if (errors)
        throw new DfmParseError(errors);
      throw err;
    }
  }

  private static readErrors(body: unknown): DfmError[] | null {
    if (typeof body !== 'object' || body === null || !Array.isArray((body as { errors?: unknown }).errors))
      return null;
    const items: unknown[] = (body as { errors: unknown[] }).errors;
    if (items.length === 0 || !items.every(item => typeof item === 'object' && item !== null &&
      typeof (item as { message?: unknown }).message === 'string'))
      return null;
    return items.map(item => {
      const {message, line, column, endLine, endColumn, code, sourceFragment, suggestedCorrection} = item as DfmError;
      const coordinate = (value: unknown): value is number =>
        typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
      const error: DfmError = {message, line: coordinate(line) ? line : null, column: coordinate(column) ? column : null};
      if (coordinate(line) && coordinate(column) && coordinate(endLine) && coordinate(endColumn)
        && (endLine > line || (endLine === line && endColumn >= column))) {
        error.endLine = endLine;
        error.endColumn = endColumn;
      }
      if (typeof code === 'string')
        error.code = code;
      if (typeof sourceFragment === 'string')
        error.sourceFragment = sourceFragment;
      if (typeof suggestedCorrection === 'string')
        error.suggestedCorrection = suggestedCorrection;
      return error;
    });
  }
}
