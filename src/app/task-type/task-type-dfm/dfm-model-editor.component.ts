import { Component, EventEmitter, inject, Input, OnDestroy, Output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { TooltipModule } from 'primeng/tooltip';
import type { editor, IDisposable, IRange } from 'monaco-editor';
import { MonacoEditorModule } from 'ngx-monaco-editor-v2';

import { getValidationErrorMessage } from '../../api';
import { DfmError, DfmGraph, DfmParseError } from './dfm-graph.model';
import { DfmGraphComponent } from './dfm-graph.component';
import { DfmService } from './dfm.service';
import type { DfmSyntaxIssue } from './dfm-syntax.validator';

/**
 * The state of the graph preview of a DFM editor.
 */
export interface DfmPreview {
  loading: boolean;
  /** The model the preview was created for. */
  source: string | null;
  graph: DfmGraph | null;
  /** Whether a submodel has been validated successfully. */
  valid: boolean;
  /** The errors of the model; empty if the model is valid or has not been checked. */
  errors: DfmError[];
}

export type DfmModelKind = 'solution' | 'submodel';

const TRANSLATION_KEYS: Record<DfmModelKind, { field: string; clear: string; copy: string; check: string }> = {
  solution: {
    field: 'taskTypes.dfm.fields.solution',
    clear: 'taskTypes.dfm.fields.clearSolution',
    copy: 'taskTypes.dfm.fields.copySolution',
    check: 'taskTypes.dfm.fields.checkSolution'
  },
  submodel: {
    field: 'taskTypes.dfm.fields.subtree',
    clear: 'taskTypes.dfm.fields.clearSubmodel',
    copy: 'taskTypes.dfm.fields.copySubmodel',
    check: 'taskTypes.dfm.fields.checkSubmodel'
  }
};

/**
 * Editor for checking, clearing and copying DFM models. Solutions also have a graph preview and can be split.
 */
@Component({
  selector: 'dke-dfm-model-editor',
  standalone: true,
  imports: [
    ButtonModule,
    DfmGraphComponent,
    MonacoEditorModule,
    ReactiveFormsModule,
    TooltipModule,
    TranslocoDirective,
    TranslocoPipe
  ],
  templateUrl: './dfm-model-editor.component.html',
  styleUrl: './dfm-model-editor.component.scss'
})
export class DfmModelEditorComponent implements OnDestroy {

  /** The control containing the DFM model. */
  @Input({required: true}) control!: FormControl<string | null>;

  /** The id of the editor. */
  @Input({required: true}) inputId!: string;

  /** Determines the labels of the editor. */
  @Input() kind: DfmModelKind = 'solution';

  /** The initial height of the editor in pixels. The user can resize the editor. */
  @Input() height = 300;

  /** Whether the surrounding form is currently loading data. */
  @Input() loading = false;

  /** Why the model cannot be split, shown as tooltip of the disabled split button. */
  @Input() splitBlockedReason: string | null = null;

  /** Emits the model to split into evaluation criteria after it passed the syntax check. */
  @Output() readonly split = new EventEmitter<string>();

  readonly editorOptions: editor.IStandaloneEditorConstructionOptions = {
    language: 'plaintext',
    minimap: {enabled: false},
    automaticLayout: true,
    scrollBeyondLastLine: false,
    wordWrap: 'on'
  };

  readonly preview: DfmPreview = createPreview();

  private readonly translationService = inject(TranslocoService);
  private readonly messageService = inject(MessageService);
  private readonly dfmService = inject(DfmService);
  private requestId = 0;
  private modelEditor?: editor.IStandaloneCodeEditor;
  private highlights?: editor.IEditorDecorationsCollection;
  private contentListener?: IDisposable;
  private checked = false;

  constructor() {
    // the errors come from the task app in the language of the request, so they are requested again for the model
    // they were reported for when the language changes
    let language = this.translationService.getActiveLang();
    this.translationService.langChanges$.pipe(takeUntilDestroyed()).subscribe(activeLanguage => {
      if (activeLanguage === language)
        return;
      language = activeLanguage;
      if (this.preview.errors.length && this.preview.source && !this.preview.loading)
        void this.loadPreview(this.preview.source);
    });
  }
  get keys(): { field: string; clear: string; copy: string; check: string } {
    return TRANSLATION_KEYS[this.kind];
  }

  get splitDisabled(): boolean {
    return this.loading || this.control.disabled || this.preview.loading || !this.control.value?.trim()
      || !!this.splitBlockedReason;
  }

  /** Describes the split button, or why it is disabled. */
  get splitTooltip(): string {
    let key = 'taskTypes.dfm.fields.splitSolution';
    if (this.loading || this.preview.loading)
      key = 'taskTypes.dfm.split.unavailable.loading';
    else if (this.control.disabled)
      key = 'taskTypes.dfm.split.unavailable.readOnly';
    else if (!this.control.value?.trim())
      key = 'taskTypes.dfm.split.unavailable.emptySolution';
    else if (this.splitBlockedReason)
      return this.splitBlockedReason;
    return this.translationService.translate(key);
  }

  getError(): string {
    return getValidationErrorMessage(this.translationService, this.control, this.keys.field);
  }

  /**
   * The local syntax issue of the checked model. It is only reported after the check was requested and the task app
   * accepted the model, so that nothing is validated while typing.
   */
  get localIssue(): DfmSyntaxIssue | null {
    if (!this.checked || this.preview.loading || this.preview.errors.length || this.preview.source !== this.control.value)
      return null;
    return this.control.getError('dfmSyntax');
  }

  initEditor(instance: editor.IStandaloneCodeEditor): void {
    this.contentListener?.dispose();
    this.modelEditor = instance;
    this.highlights = instance.createDecorationsCollection();
    this.contentListener = instance.onDidChangeModelContent(() => this.updateHighlights());
    this.updateHighlights();
  }

  ngOnDestroy(): void {
    this.requestId++;
    this.contentListener?.dispose();
  }

  selectIssue(issue: DfmSyntaxIssue): void {
    const range = this.issueRange(issue);
    if (!range || !this.modelEditor)
      return;
    this.modelEditor.focus();
    this.modelEditor.setSelection(range);
    this.modelEditor.revealRangeInCenterIfOutsideViewport(range);
  }

  private issueRange(issue: DfmSyntaxIssue): IRange | null {
    const model = this.modelEditor?.getModel();
    if (!model || (issue !== this.localIssue && this.preview.source !== this.control.value))
      return null;
    const {line, column, endLine = line, endColumn = column} = issue;
    if (!line || !column || !endLine || !endColumn || line > model.getLineCount() || endLine > model.getLineCount()
        || column > model.getLineMaxColumn(line) || endColumn > model.getLineMaxColumn(endLine))
      return null;
    return {startLineNumber: line, startColumn: column, endLineNumber: endLine, endColumn};
  }

  private updateHighlights(): void {
    if (!this.highlights)
      return;
    const issues = this.localIssue ? [this.localIssue] : this.preview.errors;
    this.highlights.set(issues.flatMap(issue => {
      const range = this.issueRange(issue);
      if (!range)
        return [];
      const insertion = range.startLineNumber === range.endLineNumber && range.startColumn === range.endColumn;
      return [{range, options: insertion ? {beforeContentClassName: 'dfm-insertion'} : {className: 'dfm-invalid'}}];
    }));
  }

  clear(): void {
    this.control.setValue('');
    this.control.markAsDirty();
    this.dismiss();
  }

  async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.control.value ?? '');
    } catch (error) {
      console.error('[DfmModelEditorComponent] Could not copy text to clipboard', error);
      this.showError('taskTypes.dfm.errors.copyToClipboard');
    }
  }

  async check(): Promise<void> {
    const source = this.control.value;
    if (!source?.trim() || this.preview.loading)
      return;

    await this.loadPreview(source);
  }

  /**
   * Checks the model and requests to split it if it has no syntax errors.
   */
  async requestSplit(): Promise<void> {
    const source = this.control.value;
    if (!source?.trim() || this.splitDisabled)
      return;

    await this.loadPreview(source);
    if (!this.checked || this.preview.errors.length || this.preview.source !== source || this.control.value !== source)
      return;
    if (this.control.hasError('dfmSyntax')) {
      this.control.markAsTouched();
      return;
    }
    this.split.emit(source);
  }

  /**
   * Hides the preview.
   */
  dismiss(): void {
    this.requestId++;
    Object.assign(this.preview, createPreview());
    this.checked = false;
    this.updateHighlights();
  }

  async download(graphComponent: DfmGraphComponent): Promise<void> {
    try {
      await graphComponent.downloadPng();
    } catch (error) {
      console.error('[DfmModelEditorComponent] Could not download DFM preview as PNG', error);
      this.showError('taskTypes.dfm.errors.downloadPng');
    }
  }

  private showError(translationKey: string): void {
    this.messageService.add({
      severity: 'error',
      detail: this.translationService.translate(translationKey),
      key: 'global'
    });
  }

  private async loadPreview(source: string): Promise<void> {
    const requestId = ++this.requestId;
    const language = this.translationService.getActiveLang();
    this.preview.loading = true;
    this.checked = false;
    this.preview.source = source;
    this.preview.errors = [];
    this.preview.valid = false;
    this.updateHighlights();
    try {
      if (this.kind === 'solution') {
        const graph = await this.dfmService.parse(source);
        if (requestId === this.requestId)
          this.preview.graph = graph;
      } else {
        await this.dfmService.validateFragment(source);
        if (requestId === this.requestId)
          this.preview.valid = true;
      }
      if (requestId === this.requestId)
        this.checked = true;
    } catch (error) {
      if (requestId !== this.requestId)
        return;
      this.preview.graph = null;
      this.checked = error instanceof DfmParseError;
      this.preview.errors = error instanceof DfmParseError
        ? error.errors
        : [{message: this.translationService.translate('taskTypes.dfm.errors.preview'), line: null, column: null}];
    } finally {
      if (requestId === this.requestId) {
        this.preview.loading = false;
        this.updateHighlights();
        if (this.preview.errors.length && language !== this.translationService.getActiveLang())
          void this.loadPreview(source);
      }
    }
  }
}

function createPreview(): DfmPreview {
  return {loading: false, source: null, graph: null, valid: false, errors: []};
}
