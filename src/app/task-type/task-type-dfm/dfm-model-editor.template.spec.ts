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

  it('disables the hammer for blank content', () => {
    component.control.setValue('  ');
    fixture.detectChanges();
    const hammer = fixture.nativeElement.querySelector('button[aria-label="Check submodel"]') as HTMLButtonElement;
    expect(hammer.disabled).toBe(true);
  });
});
