import { Component, OnInit } from '@angular/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { NgClass } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { TranslocoDirective, TranslocoPipe, TranslocoService } from '@ngneat/transloco';

import { MonacoEditorModule } from 'ngx-monaco-editor-v2';
import { editor } from 'monaco-editor';

import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { InputTextModule } from 'primeng/inputtext';
import { DropdownModule } from 'primeng/dropdown';
import { ButtonModule } from 'primeng/button';

import { SubmissionDto, TaskService } from '../../../api';
import { TaskTypeRegistry } from '../../../task-type';
import { DkeEditorComponent } from '../../../layout';

/**
 * Form for submitting a task.
 */
@Component({
  selector: 'dke-task-submission',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    InputTextModule,
    TranslocoDirective,
    DropdownModule,
    ButtonModule,
    TranslocoPipe,
    MonacoEditorModule,
    FormsModule,
    NgClass,
    DkeEditorComponent
  ],
  templateUrl: './task-submission.component.html',
  styleUrl: './task-submission.component.scss'
})
export class TaskSubmissionComponent implements OnInit {
  /**
   * The form.
   */
  readonly form: FormGroup<SubmitForm>;

  readonly showEditorOptions = {
    language: 'html',
    scrollBeyondLastLine: false,
    minimap: {enabled: false},
    automaticLayout: true,
    readOnly: true,
    wordWrap: 'on'
  };
  /**
   * The editor options.
   */
  readonly editorOptions: editor.IStandaloneEditorConstructionOptions = {
    language: 'json'
  };

  /**
   * The result editor options.
   */
  readonly resultEditorOptions: editor.IStandaloneEditorConstructionOptions = {
    language: 'json',
    readOnly: true
  };

  /**
   * The supported languages.
   */
  languages: { label: string, value: string }[];

  /**
   * The supported feedback levels.
   */
  feedbackLevels: { label: string, value: number }[];

  /**
   * The supported modes.
   */
  modes: string[];

  /**
   * Whether the submission is currently loading.
   */
  loading: boolean;

  /**
   * The task description.
   */
  descriptionDe: string;
  descriptionEn: string;

  /**
   * Whether the task is a simple input task.
   */
  readonly isSimpleInput: boolean;

  /**
   * The grading result.
   */
  gradingResult?: SubmissionDto;
  syntaxOnly = false;
  showPoints = true;
  readonly isDfm: boolean;

  /**
   * The error result.
   */
  errorResult?: string;


  description: string;

  /**
   * Creates a new instance of class TaskSubmissionComponent.
   */
  constructor(private readonly dialogConf: DynamicDialogConfig,
              private readonly dialogRef: DynamicDialogRef,
              private readonly taskService: TaskService,
              private readonly translateService: TranslocoService,
              private readonly sanitizer: DomSanitizer) {
    this.form = new FormGroup({
      language: new FormControl<string | null>(this.translateService.getActiveLang(), [Validators.required]),
      mode: new FormControl<string | null>('DIAGNOSE', [Validators.required]),
      feedbackLevel: new FormControl<number | null>(3, [Validators.required]),
      submission: new FormControl<string | null>(TaskTypeRegistry.getSubmissionTemplate(this.dialogConf.data.taskType) ?? '{"submission": ""}', [Validators.required])
    });
    this.descriptionDe = this.dialogConf.data.descriptionDe;
    this.descriptionEn = this.dialogConf.data.descriptionEn;
    this.loading = false;
    this.languages = [];
    this.feedbackLevels = [];
    this.modes = ['RUN', 'DIAGNOSE', 'SUBMIT'];
    const inputLang = TaskTypeRegistry.getSubmissionInputLanguage(this.dialogConf.data.taskType);
    this.isSimpleInput = inputLang !== undefined;
    this.isDfm = this.dialogConf.data.taskType === 'dfm';

    console.log("Language: " + inputLang)
    if(inputLang == 'jdbc'){
      this.editorOptions.language = 'java'
    }
    else {
      this.editorOptions.language = inputLang ?? 'json';
    }
    if(this.form.get("language")?.value === 'de'){
      this.description = this.descriptionDe;
    }
    else if(this.form.get("language")?.value === 'en') {
      this.description = this.descriptionEn
    }
    else {
      this.description = this.descriptionEn;

    }
  }

  /**
   * Initializes the component.
   */
  ngOnInit(): void {
    this.languages = [
      {value: 'en', label: this.translateService.translate('language.english')},
      {value: 'de', label: this.translateService.translate('language.german')}
    ];
    this.feedbackLevels = [
      {value: 0, label: this.translateService.translate('feedbackLevel.0')},
      {value: 1, label: this.translateService.translate('feedbackLevel.1')},
      {value: 2, label: this.translateService.translate('feedbackLevel.2')},
      {value: 3, label: this.translateService.translate('feedbackLevel.3')},
    ];
  }

  /**
   * Closes the dialog.
   */
  cancel(): void {
    this.dialogRef.close();
  }

  /**
   * Submits the submission.
   */
  async submit(): Promise<void> {
    if (this.form.invalid)
      return;

    this.errorResult = undefined;
    this.gradingResult = undefined;

    try {
      this.loading = true;
      let submission: any;
      if (this.isSimpleInput) {
        submission = {
          input: this.form.value.submission
        };
      } else {
        submission = JSON.parse(this.form.value.submission ?? '{}');
      }

      const {mode, feedbackLevel} = this.form.getRawValue();
      this.syntaxOnly = this.isDfm && feedbackLevel === 0;
      this.showPoints = !this.syntaxOnly && !(this.isDfm && mode === 'RUN');
      this.gradingResult = await this.taskService.submit({
        taskId: this.dialogConf.data.taskId,
        language: this.form.value.language!,
        mode: mode!,
        feedbackLevel: feedbackLevel!,
        submission: submission
      });
    } catch (err) {
      console.error('[TaskSubmissionComponent] Could not send submission', err);
      this.errorResult = JSON.stringify(err, null, 2);
    } finally {
      this.loading = false;
    }
  }

  /**
   * Trusts the given HTML-code.
   *
   * @param html The HTML-code to trust.
   */
  trustHtml(html: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(html);
  }
}

interface SubmitForm {
  language: FormControl<string | null>;
  mode: FormControl<string | null>;
  feedbackLevel: FormControl<number | null>;
  submission: FormControl<string | null>;
}