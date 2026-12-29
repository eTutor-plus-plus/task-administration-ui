/**
 * @jest-environment jsdom
 */
// happy-dom breaks Angular's HTML sanitizer, which the [innerHTML] bindings need
import { Component, forwardRef, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { provideHttpClient } from '@angular/common/http';
import { provideTransloco } from '@ngneat/transloco';
import { MessageService } from 'primeng/api';
import { DynamicDialogConfig, DynamicDialogRef } from 'primeng/dynamicdialog';
import { MonacoEditorModule } from 'ngx-monaco-editor-v2';

import { TaskSubmissionComponent } from './task-submission.component';
import { translocoTestConfig } from '../../../translation-loader.service.spec';
import { API_URL } from '../../../app.config';
import { TaskService } from '../../../api';
import { DkeEditorComponent } from '../../../layout';

@Component({
  selector: 'dke-editor, ngx-monaco-editor',
  standalone: true,
  template: '',
  providers: [{provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => TestEditorComponent), multi: true}]
})
class TestEditorComponent implements ControlValueAccessor {
  @Input() options: unknown;
  @Input() disabled = false;
  writeValue(): void {}
  registerOnChange(): void {}
  registerOnTouched(): void {}
}

describe('TaskSubmissionComponent', () => {
  let component: TaskSubmissionComponent;
  let fixture: ComponentFixture<TaskSubmissionComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TaskSubmissionComponent],
      providers: [
        provideHttpClient(),
        provideTransloco(translocoTestConfig),
        MessageService,
        {provide: API_URL, useValue: 'http://localhost'},
        {provide: DynamicDialogRef, useValue: {close: jest.fn()}},
        {provide: DynamicDialogConfig, useValue: {data: {taskType: 'dfm', taskId: 1}}}
      ]
    }).overrideComponent(TaskSubmissionComponent, {
      remove: {imports: [DkeEditorComponent, MonacoEditorModule]},
      add: {imports: [TestEditorComponent]}
    }).compileComponents();

    fixture = TestBed.createComponent(TaskSubmissionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it.each(['RUN', 'DIAGNOSE', 'SUBMIT'])('shows only syntax and diagram for %s level zero even after editing the form', async mode => {
    jest.spyOn(TestBed.inject(TaskService), 'submit').mockResolvedValue({
      submissionId: null,
      grading: {
        maxPoints: 10, points: 7, generalFeedback: 'Verdict',
        criteria: [
          {name: 'Syntax', points: null, passed: true, feedback: 'Valid'},
          {name: 'Diagram', points: null, passed: true, feedback: '<img alt="DFM" src="data:image/png;base64,AA==">'}
        ]
      }
    });
    component.form.patchValue({mode, feedbackLevel: 0, submission: 'fact F { m; };'});
    await component.submit();
    component.form.patchValue({feedbackLevel: 3});
    fixture.detectChanges();
    const table = fixture.nativeElement.querySelector('.result-table');
    expect(table.textContent).toContain('Valid');
    expect(table.querySelector('img').alt).toBe('DFM');
    expect(table.textContent).not.toMatch(/Verdict|10|7/);
  });

  it.each([['RUN', 1], ['DIAGNOSE', 2], ['SUBMIT', 3]] as const)('keeps the summary and code for %s level %i', async (mode, feedbackLevel) => {
    jest.spyOn(TestBed.inject(TaskService), 'submit').mockResolvedValue({
      submissionId: null,
      grading: {
        maxPoints: 10, points: 7, generalFeedback: 'Summary',
        criteria: [{name: 'Branch', points: null, passed: false, feedback: '<pre><code>City - Region;</code></pre>'}]
      }
    });
    component.form.patchValue({mode, feedbackLevel, submission: 'fact F { m; };'});
    await component.submit();
    fixture.detectChanges();
    const table = fixture.nativeElement.querySelector('.result-table');
    expect(table.textContent).toContain('Summary');
    expect(table.textContent.includes('7')).toBe(mode !== 'RUN');
    expect(table.textContent.includes('10')).toBe(mode !== 'RUN');
    expect(table.querySelector('pre code').textContent).toBe('City - Region;');
  });

  it('shows the escaped RUN input echo as text with line breaks', async () => {
    jest.spyOn(TestBed.inject(TaskService), 'submit').mockResolvedValue({
      submissionId: null,
      grading: {maxPoints: 10, points: 0, generalFeedback: 'a -&gt; b;\n&lt;img&gt;', criteria: []}
    });
    component.form.patchValue({mode: 'RUN', feedbackLevel: 1, submission: 'fact F { m; };'});
    await component.submit();
    fixture.detectChanges();
    const summary = fixture.nativeElement.querySelector('.dfm-summary');
    expect(summary.textContent).toBe('a -> b;\n<img>');
    expect(summary.querySelector('img')).toBeNull();
  });
});
