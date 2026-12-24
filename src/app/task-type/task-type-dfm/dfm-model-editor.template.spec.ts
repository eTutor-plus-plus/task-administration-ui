import { Component, forwardRef, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ControlValueAccessor, FormControl, NG_VALUE_ACCESSOR } from '@angular/forms';
import { TranslocoTestingModule } from '@ngneat/transloco';
import { MonacoEditorModule } from 'ngx-monaco-editor-v2';
import { MessageService } from 'primeng/api';

import { DfmModelEditorComponent } from './dfm-model-editor.component';
import { DfmParseError } from './dfm-graph.model';
import { DfmService } from './dfm.service';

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
            fields: {checkSubmodel: 'Check submodel'},
            errors: {invalidSyntax: 'Local error'},
            check: {valid: 'Submodel is valid', outdated: 'Check result is outdated'},
            graph: {position: 'line {{line}}, column {{column}}'}
          }}}},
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
