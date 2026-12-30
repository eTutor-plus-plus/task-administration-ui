import { Component, forwardRef, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTransloco, TranslocoService, TranslocoTestingModule } from '@ngneat/transloco';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ControlValueAccessor, FormControl, NG_VALUE_ACCESSOR, Validators } from '@angular/forms';
import { MonacoEditorModule } from 'ngx-monaco-editor-v2';
import { MessageService } from 'primeng/api';
import type { editor } from 'monaco-editor';

import { DfmModelEditorComponent } from './dfm-model-editor.component';
import { DfmGraphComponent } from './dfm-graph.component';
import { DfmGraph, DfmParseError } from './dfm-graph.model';
import { DfmService } from './dfm.service';
import { API_URL } from '../../app.config';
import { TranslationLoaderService } from '../../translation-loader.service';

describe('DfmModelEditorComponent', () => {
  let component: DfmModelEditorComponent;
  let fixture: ComponentFixture<DfmModelEditorComponent>;
  let control: FormControl<string | null>;
  let clipboardDescriptor: PropertyDescriptor | undefined;

  beforeEach(async () => {
    clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    await TestBed.configureTestingModule({
      imports: [DfmModelEditorComponent],
      providers: [
        MessageService,
        provideHttpClient(),
        provideHttpClientTesting(),
        {provide: API_URL, useValue: 'http://localhost'},
        provideTransloco({
          config: {
            defaultLang: 'en',
            fallbackLang: 'en',
            availableLangs: ['en', 'de'],
            prodMode: false,
            missingHandler: {
              useFallbackTranslation: true,
              logMissingKey: false
            },
            flatten: {
              aot: false
            }
          },
          loader: TranslationLoaderService
        })
      ]
    })
    .overrideComponent(DfmModelEditorComponent, {set: {template: ''}})
    .compileComponents();

    fixture = TestBed.createComponent(DfmModelEditorComponent);
    component = fixture.componentInstance;
    control = new FormControl<string | null>('');
    component.control = control;
    component.inputId = 'solution';
    fixture.detectChanges();
  });

  afterEach(() => {
    if (clipboardDescriptor)
      Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
    else
      Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('should automatically adjust the editor when its size changes', () => {
    expect(component.editorOptions.automaticLayout).toBe(true);
  });

  it('should use the labels of the model kind', () => {
    expect(component.keys.clear).toBe('taskTypes.dfm.fields.clearSolution');

    component.kind = 'submodel';

    expect(component.keys.clear).toBe('taskTypes.dfm.fields.clearSubmodel');
    expect(component.keys.copy).toBe('taskTypes.dfm.fields.copySubmodel');
    expect(component.keys.check).toBe('taskTypes.dfm.fields.checkSubmodel');
  });

  it('should clear the model and mark it as changed', () => {
      control.setValue('fact Sales { amount; };');
    control.markAsPristine();

    component.clear();

    expect(control.value).toBe('');
    expect(control.dirty).toBe(true);
  });

  it('should reset the preview when clearing the model', async () => {
    jest.spyOn(TestBed.inject(DfmService), 'parse').mockResolvedValue({nodes: [], edges: []});
      control.setValue('fact Sales { amount; };');
    await component.check();

    component.clear();

    expect(component.preview.graph).toBeNull();
    expect(component.preview.source).toBeNull();
  });

  it('should copy the model to the clipboard', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {writeText}
    });
    control.setValue('fact Sales { amount; };');

    await component.copy();

    expect(writeText).toHaveBeenCalledWith('fact Sales { amount; };');
  });

  it('should report clipboard errors', async () => {
    const error = new Error('Clipboard unavailable');
    const writeText = jest.fn().mockRejectedValue(error);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {writeText}
    });
    const addMessage = jest.spyOn(TestBed.inject(MessageService), 'add');
    const consoleError = jest.spyOn(console, 'error').mockImplementation();

    await component.copy();

    expect(consoleError).toHaveBeenCalledWith('[DfmModelEditorComponent] Could not copy text to clipboard', error);
    expect(addMessage).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'error',
      key: 'global'
    }));
    consoleError.mockRestore();
  });

  it('should load the graph preview', async () => {
    const graph: DfmGraph = {
      nodes: [{id: 'f', label: 'Sales', type: 'FACT', optional: false, details: []}],
      edges: []
    };
    const parse = jest.spyOn(TestBed.inject(DfmService), 'parse').mockResolvedValue(graph);
        control.setValue('fact Sales { amount; };');

    await component.check();

    expect(parse).toHaveBeenCalledWith('fact Sales { amount; };');
    expect(component.preview.graph).toEqual(graph);
    expect(component.preview.source).toBe('fact Sales { amount; };');
    expect(component.preview.errors).toEqual([]);
    expect(component.preview.loading).toBe(false);
  });

  it('should show all parse errors in the preview', async () => {
    const errors = [
      {message: 'Unexpected token', line: 2, column: 5},
      {message: 'Missing }', line: 4, column: null}
    ];
    jest.spyOn(TestBed.inject(DfmService), 'parse').mockRejectedValue(new DfmParseError(errors));
    control.setValue('invalid');

    await component.check();

    expect(component.preview.graph).toBeNull();
    expect(component.preview.errors).toEqual(errors);
  });

  it('marks exclusive ranges and insertion points and ignores stale positions', async () => {
    const errors = [
      {message: 'Token', line: 1, column: 1, endLine: 1, endColumn: 4},
      {message: 'Missing ;', line: 1, column: 4, endLine: 1, endColumn: 4}
    ];
    const set = jest.fn();
    const setSelection = jest.fn();
    const onDidChangeModelContent = jest.fn().mockReturnValue({dispose: jest.fn()});
    const instance = {
      createDecorationsCollection: () => ({set}), onDidChangeModelContent,
      getModel: () => ({getLineCount: () => 1, getLineMaxColumn: () => 4}),
      setSelection, focus: jest.fn(), revealRangeInCenterIfOutsideViewport: jest.fn()
    };
    control.setValue('abc');
    component.initEditor(instance as unknown as editor.IStandaloneCodeEditor);
    jest.spyOn(TestBed.inject(DfmService), 'parse').mockRejectedValue(new DfmParseError(errors));
    await component.check();
    expect(set.mock.calls.at(-1)[0]).toHaveLength(2);
    component.selectIssue(errors[0]);
    expect(setSelection).toHaveBeenCalledWith({startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 4});
    component.selectIssue(errors[1]);
    expect(setSelection).toHaveBeenLastCalledWith({startLineNumber: 1, startColumn: 4, endLineNumber: 1, endColumn: 4});
    control.setValue('new');
    onDidChangeModelContent.mock.calls[0][0]();
    component.selectIssue(errors[0]);
    expect(set).toHaveBeenLastCalledWith([]);
    expect(setSelection).toHaveBeenCalledTimes(2);
  });

  it('should request the errors again when the language changes', async () => {
    const english = [{message: 'Expected ;', line: 1, column: 12}];
    const german = [{message: 'Erwartet wurde ;', line: 1, column: 12}];
    const parse = jest.spyOn(TestBed.inject(DfmService), 'parse')
      .mockRejectedValueOnce(new DfmParseError(english))
      .mockRejectedValueOnce(new DfmParseError(german));
    control.setValue('fact F { a b; };');
    await component.check();
    expect(component.preview.errors).toEqual(english);

    TestBed.inject(TranslocoService).setActiveLang('de');
    await fixture.whenStable();

    expect(parse).toHaveBeenCalledTimes(2);
    expect(parse).toHaveBeenLastCalledWith('fact F { a b; };');
    expect(component.preview.errors).toEqual(german);
  });

  it('should request the errors for the checked model, not for later changes', async () => {
    const parse = jest.spyOn(TestBed.inject(DfmService), 'parse')
      .mockRejectedValue(new DfmParseError([{message: 'Error', line: 1, column: 1}]));
    control.setValue('fact F { a b; };');
    await component.check();
    control.setValue('something else');

    TestBed.inject(TranslocoService).setActiveLang('de');
    await fixture.whenStable();

    expect(parse).toHaveBeenLastCalledWith('fact F { a b; };');
  });

  it('should not request the preview again when the language changes without errors', async () => {
    const parse = jest.spyOn(TestBed.inject(DfmService), 'parse').mockResolvedValue({nodes: [], edges: []});
    control.setValue('fact F { a; };');
    await component.check();

    TestBed.inject(TranslocoService).setActiveLang('de');
    await fixture.whenStable();

    expect(parse).toHaveBeenCalledTimes(1);
    expect(component.preview.graph).toEqual({nodes: [], edges: []});
  });

  it('should not request the preview when the language changes before a check', async () => {
    const parse = jest.spyOn(TestBed.inject(DfmService), 'parse');

    TestBed.inject(TranslocoService).setActiveLang('de');
    await fixture.whenStable();

    expect(parse).not.toHaveBeenCalled();
  });

  it('should show a generic error if the preview is not available', async () => {
    jest.spyOn(TestBed.inject(DfmService), 'parse').mockRejectedValue(new Error('offline'));
        control.setValue('fact Sales { amount; };');

    await component.check();

    expect(component.preview.graph).toBeNull();
    expect(component.preview.errors).toHaveLength(1);
    expect(component.preview.errors[0].message).toBeTruthy();
    expect(component.preview.errors[0].line).toBeNull();
  });

  it('should not request a preview for blank models', async () => {
    const parse = jest.spyOn(TestBed.inject(DfmService), 'parse');
    control.setValue('   ');

    await component.check();

    expect(parse).not.toHaveBeenCalled();
  });

  it('should validate submodels without requesting a graph', async () => {
    const parse = jest.spyOn(TestBed.inject(DfmService), 'parse');
    const validate = jest.spyOn(TestBed.inject(DfmService), 'validateFragment').mockResolvedValue();
    component.kind = 'submodel';
    control.setValue('hierarchy h { a; };');

    await component.check();

    expect(parse).not.toHaveBeenCalled();
    expect(validate).toHaveBeenCalledWith('hierarchy h { a; };');
    expect(component.preview.graph).toBeNull();
    expect(component.preview.source).toBe('hierarchy h { a; };');
    expect(component.preview.valid).toBe(true);
    expect(component.preview.errors).toEqual([]);
  });

  it('should show all submodel errors and reload them in the selected language', async () => {
    const english = [{message: 'Error', line: 1, column: 2}, {message: 'Another error', line: 2, column: 1}];
    const german = [{message: 'Fehler', line: 1, column: 2}];
    const validate = jest.spyOn(TestBed.inject(DfmService), 'validateFragment')
      .mockRejectedValueOnce(new DfmParseError(english))
      .mockRejectedValueOnce(new DfmParseError(german));
    component.kind = 'submodel';
    control.setValue('invalid fragment');

    await component.check();
    expect(component.preview.errors).toEqual(english);
    expect(component.preview.valid).toBe(false);
    control.setValue('edited fragment');
    TestBed.inject(TranslocoService).setActiveLang('de');
    await fixture.whenStable();

    expect(validate).toHaveBeenLastCalledWith('invalid fragment');
    expect(component.preview.errors).toEqual(german);
    expect(component.preview.graph).toBeNull();
  });

  it('should show an error when fragment validation is unavailable', async () => {
    jest.spyOn(TestBed.inject(DfmService), 'validateFragment').mockRejectedValue(new Error('offline'));
    component.kind = 'submodel';
    control.setValue('dimension D { D; };');

    await component.check();

    expect(component.preview.valid).toBe(false);
    expect(component.preview.errors).toHaveLength(1);
    expect(component.preview.errors[0].message).toBeTruthy();
  });

  it('should reload fragment errors if the language changes during validation', async () => {
    let reject!: (error: Error) => void;
    const validate = jest.spyOn(TestBed.inject(DfmService), 'validateFragment')
      .mockReturnValueOnce(new Promise<void>((_resolve, fail) => reject = fail))
      .mockRejectedValueOnce(new DfmParseError([{message: 'Fehler', line: 1, column: 1}]));
    component.kind = 'submodel';
    control.setValue('invalid fragment');
    const pending = component.check();
    TestBed.inject(TranslocoService).setActiveLang('de');
    reject(new DfmParseError([{message: 'Error', line: 1, column: 1}]));

    await pending;
    await fixture.whenStable();

    expect(validate).toHaveBeenCalledTimes(2);
    expect(validate).toHaveBeenLastCalledWith('invalid fragment');
    expect(component.preview.errors[0].message).toBe('Fehler');
  });

  it('should discard a fragment result after the editor is cleared', async () => {
    let finish!: () => void;
    jest.spyOn(TestBed.inject(DfmService), 'validateFragment')
      .mockReturnValue(new Promise<void>(resolve => finish = resolve));
    component.kind = 'submodel';
    control.setValue('dimension D { D; };');
    const pending = component.check();

    component.clear();
    finish();
    await pending;

    expect(component.preview.valid).toBe(false);
    expect(component.preview.source).toBeNull();
    expect(component.preview.loading).toBe(false);
  });

  it('should hide the preview when dismissed', async () => {
    jest.spyOn(TestBed.inject(DfmService), 'parse').mockResolvedValue({nodes: [], edges: []});
      control.setValue('fact Sales { amount; };');
    await component.check();

    component.dismiss();

    expect(component.preview.graph).toBeNull();
    expect(component.preview.source).toBeNull();
    expect(component.preview.errors).toEqual([]);
    expect(control.value).toBe('fact Sales { amount; };');
  });

  it('should report PNG download errors', async () => {
    const error = new Error('Canvas unavailable');
    const graphComponent = new DfmGraphComponent();
    jest.spyOn(graphComponent, 'downloadPng').mockRejectedValue(error);
    const addMessage = jest.spyOn(TestBed.inject(MessageService), 'add');
    const consoleError = jest.spyOn(console, 'error').mockImplementation();

    await component.download(graphComponent);

    expect(consoleError).toHaveBeenCalledWith(
      '[DfmModelEditorComponent] Could not download DFM preview as PNG',
      error
    );
    expect(addMessage).toHaveBeenCalledWith(expect.objectContaining({
      severity: 'error',
      key: 'global'
    }));
    consoleError.mockRestore();
  });
});

@Component({
  selector: 'ngx-monaco-editor',
  standalone: true,
  template: '',
  providers: [{provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => TestMonacoEditorComponent), multi: true}]
})
class TestMonacoEditorComponent implements ControlValueAccessor {
  @Input() options: unknown;
  writeValue(): void {}
  registerOnChange(): void {}
  registerOnTouched(): void {}
}

describe('DfmModelEditorComponent template', () => {
  let fixture: ComponentFixture<DfmModelEditorComponent>;
  let component: DfmModelEditorComponent;
  const validateFragment = jest.fn();
  const parse = jest.fn();

  beforeEach(async () => {
    validateFragment.mockReset().mockResolvedValue(undefined);
    parse.mockReset();
    await TestBed.configureTestingModule({
      imports: [
        DfmModelEditorComponent,
        TranslocoTestingModule.forRoot({
          langs: {en: {taskTypes: {dfm: {
            fields: {checkSubmodel: 'Check submodel', subtree: 'Submodel'},
            errors: {invalidSyntax: 'Local error'},
            check: {valid: 'Submodel is valid', outdated: 'Check result is outdated'},
            graph: {position: 'line {{line}}, column {{column}}'}
          }}, validation: {required: '{{field}} must not be empty!'}}},
          translocoConfig: {availableLangs: ['en'], defaultLang: 'en'},
          preloadLangs: true
        })
      ],
      providers: [MessageService, {provide: DfmService, useValue: {parse, validateFragment}}]
    }).overrideComponent(DfmModelEditorComponent, {
      remove: {imports: [MonacoEditorModule]},
      add: {imports: [TestMonacoEditorComponent]}
    }).compileComponents();
    fixture = TestBed.createComponent(DfmModelEditorComponent);
    component = fixture.componentInstance;
    component.kind = 'submodel';
    component.inputId = 'submodel';
    component.control = new FormControl<string | null>('dimension D { D; };');
    fixture.detectChanges();
  });

  it('checks a submodel with the hammer and displays a result without a graph', async () => {
    const hammer = fixture.nativeElement.querySelector('button[aria-label="Check submodel"]') as HTMLButtonElement;
    expect(hammer).toBeTruthy();
    hammer.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(validateFragment).toHaveBeenCalledWith('dimension D { D; };');
    expect(parse).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Submodel is valid');
    expect(fixture.nativeElement.querySelector('dke-dfm-graph')).toBeNull();

    component.control.setValue('dimension D { D - level; };');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Check result is outdated');
  });

  it('shows the required error when a touched submodel becomes empty', () => {
    component.control.addValidators(Validators.required);
    component.control.markAsTouched();
    component.control.setValue('');
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Submodel must not be empty!');

    component.control.setValue('dimension D { D; };');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Submodel must not be empty!');
  });

  it('shows fragment errors with positions and marks them outdated after editing', async () => {
    validateFragment.mockRejectedValue(new DfmParseError([{message: 'Invalid', line: 2, column: 3}]));
    (fixture.nativeElement.querySelector('button[aria-label="Check submodel"]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Invalid');
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('line 2, column 3');
    expect(fixture.nativeElement.textContent).not.toContain('Submodel is valid');
    component.control.setValue('new content');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Check result is outdated');
  });

  it('shows the local syntax issue only after the hammer was used for the current content', async () => {
    const issue = {line: 1, column: 1};
    component.control.setErrors({dfmSyntax: issue});
    component.control.markAsDirty();
    fixture.detectChanges();
    expect(component.localIssue).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Local error');

    await component.check();
    fixture.detectChanges();
    expect(component.localIssue).toBe(issue);
    expect(fixture.nativeElement.textContent).toContain('Local error');

    component.control.setValue('dimension D { D - x; };');
    component.control.setErrors({dfmSyntax: issue});
    fixture.detectChanges();
    expect(component.localIssue).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Local error');
  });

  it('requests a split only for a solution without syntax errors', async () => {
    component.kind = 'solution';
    const split = jest.fn();
    component.split.subscribe(split);

    parse.mockRejectedValueOnce(new DfmParseError([{message: 'Invalid', line: 1, column: 1}]));
    await component.requestSplit();
    parse.mockRejectedValueOnce(new Error('unavailable'));
    await component.requestSplit();
    parse.mockResolvedValue({nodes: [], edges: []});
    component.control.setErrors({dfmSyntax: {line: 1, column: 1}});
    await component.requestSplit();
    expect(split).not.toHaveBeenCalled();
    expect(component.control.touched).toBe(true);

    component.control.setErrors(null);
    await component.requestSplit();
    expect(split).toHaveBeenCalledWith('dimension D { D; };');
  });

  it('disables the split button and explains why', () => {
    component.kind = 'solution';
    component.control.setValue('dimension D { D; };');
    component.splitBlockedReason = 'Too few points';
    fixture.detectChanges();

    expect(component.splitTooltip).toBe('Too few points');
    const button = fixture.nativeElement.querySelector('.dfm-split-action button') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it('disables the hammer for blank content', () => {
    component.control.setValue('  ');
    fixture.detectChanges();
    const hammer = fixture.nativeElement.querySelector('button[aria-label="Check submodel"]') as HTMLButtonElement;
    expect(hammer.disabled).toBe(true);
  });

  it.each(['solution', 'submodel'] as const)(
    'prefers current server errors without showing source or correction excerpts in the %s field',
    async kind => {
      component.kind = kind;
      component.control.setErrors({dfmSyntax: {line: 1, column: 1}});
      component.control.markAsDirty();
      const error = new DfmParseError([{
        message: 'Missing semicolon', line: 1, column: 16, endLine: 1, endColumn: 16,
        sourceFragment: '<b>D</b>', suggestedCorrection: '<b>D</b>;'
      }]);
      if (kind === 'solution')
        parse.mockRejectedValue(error);
      else
        validateFragment.mockRejectedValue(error);
      await component.check();
      fixture.detectChanges();
      const root = fixture.nativeElement;
      expect(root.textContent).toContain('Missing semicolon');
      expect(root.textContent).not.toContain('Local error');
      expect(root.textContent).not.toContain('<b>D</b>');
      expect(root.textContent).not.toContain('Source:');
      expect(root.textContent).not.toContain('Suggested correction:');
      expect(root.querySelector('code b')).toBeNull();
      expect(component.control.value).toBe('dimension D { D; };');
    }
  );
});
