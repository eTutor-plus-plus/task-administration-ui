import { Component, inject, Input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { TooltipModule } from 'primeng/tooltip';
import { editor } from 'monaco-editor';
import { MonacoEditorModule } from 'ngx-monaco-editor-v2';

import { getValidationErrorMessage } from '../../api';
import { DfmError, DfmGraph, DfmParseError } from './dfm-graph.model';
import { DfmGraphComponent } from './dfm-graph.component';
import { DfmService } from './dfm.service';

/**
 * The state of the graph preview of a DFM editor.
 */
export interface DfmPreview {
  loading: boolean;
  /** The model the preview was created for. */
  source: string | null;
  graph: DfmGraph | null;
  /** The errors of the model; empty if the model is valid or has not been checked. */
  errors: DfmError[];
}

export type DfmModelKind = 'solution' | 'submodel';

const TRANSLATION_KEYS: Record<DfmModelKind, { field: string; clear: string; copy: string }> = {
  solution: {
    field: 'taskTypes.dfm.fields.solution',
    clear: 'taskTypes.dfm.fields.clearSolution',
    copy: 'taskTypes.dfm.fields.copySolution'
  },
  submodel: {
    field: 'taskTypes.dfm.fields.subtree',
    clear: 'taskTypes.dfm.fields.clearSubmodel',
    copy: 'taskTypes.dfm.fields.copySubmodel'
  }
};

/**
 * Editor for a DFM model (solution or submodel) with actions to clear and copy it.
 * Solutions can also be checked and shown as a graph preview.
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
export class DfmModelEditorComponent {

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
  get keys(): { field: string; clear: string; copy: string } {
    return TRANSLATION_KEYS[this.kind];
  }

  getError(): string {
    return getValidationErrorMessage(this.translationService, this.control, this.keys.field);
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
    if (this.kind !== 'solution' || !source?.trim() || this.preview.loading)
      return;

    await this.loadPreview(source);
  }

  /**
   * Hides the preview.
   */
  dismiss(): void {
    Object.assign(this.preview, createPreview());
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
    this.preview.loading = true;
    this.preview.source = source;
    this.preview.errors = [];
    try {
      this.preview.graph = await this.dfmService.parse(source);
    } catch (error) {
      this.preview.graph = null;
      this.preview.errors = error instanceof DfmParseError
        ? error.errors
        : [{message: this.translationService.translate('taskTypes.dfm.errors.preview'), line: null, column: null}];
    } finally {
      this.preview.loading = false;
    }
  }
}

function createPreview(): DfmPreview {
  return {loading: false, source: null, graph: null, errors: []};
}
