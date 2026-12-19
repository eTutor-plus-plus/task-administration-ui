import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideTransloco } from '@ngneat/transloco';
import { MessageService } from 'primeng/api';
import { By } from '@angular/platform-browser';
import { Component, forwardRef, Input } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

import { TaskFormComponent } from './task-form.component';
import { translocoTestConfig } from '../../../translation-loader.service.spec';
import { API_URL } from '../../../app.config';
import { DkeEditorComponent } from '../../../layout';
import { DFM_DESCRIPTION_DE, DFM_DESCRIPTION_EN } from '../../../task-type/task-type-dfm/dfm-description-template';

@Component({
  selector: 'dke-editor',
  standalone: true,
  template: '',
  providers: [{provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => TestEditorComponent), multi: true}]
})
class TestEditorComponent implements ControlValueAccessor {
  @Input() height = 0;
  value: string | null = null;

  writeValue(value: string | null): void {
    this.value = value;
  }

  registerOnChange(): void {}
  registerOnTouched(): void {}
}

describe('TaskFormComponent', () => {
  let component: TaskFormComponent;
  let fixture: ComponentFixture<TaskFormComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TaskFormComponent],
      providers: [
        provideHttpClient(),
        provideRouter([]),
        provideTransloco(translocoTestConfig),
        MessageService,
        {provide: API_URL, useValue: 'http://localhost'}
      ]
    }).overrideComponent(TaskFormComponent, {
      remove: {imports: [DkeEditorComponent]},
      add: {imports: [TestEditorComponent]}
    }).compileComponents();

    fixture = TestBed.createComponent(TaskFormComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('inserts the German and English DFM templates into the editors', () => {
    component.form.controls.taskType.setValue('dfm');
    expect(component.componentForm).toBeDefined();
    component.componentForm = undefined;
    fixture.detectChanges();

    expect(component.form.controls.descriptionDe.value).toBe(DFM_DESCRIPTION_DE);
    expect(component.form.controls.descriptionEn.value).toBe(DFM_DESCRIPTION_EN);
    const editors = fixture.debugElement.queryAll(By.directive(TestEditorComponent));
    expect(editors[0].componentInstance.value).toBe(DFM_DESCRIPTION_DE);
    expect(editors[1].componentInstance.value).toBe(DFM_DESCRIPTION_EN);

    const german = new DOMParser().parseFromString(DFM_DESCRIPTION_DE, 'text/html');
    const english = new DOMParser().parseFromString(DFM_DESCRIPTION_EN, 'text/html');
    expect(german.querySelectorAll('li')).toHaveLength(6);
    expect(english.querySelectorAll('li')).toHaveLength(6);
    expect(Array.from(german.querySelectorAll('strong'), element => element.textContent)).toEqual([
      '*** UML-Diagramm hier einfügen ***',
      'Ihre Aufgabe:',
      '*** Definition der Faktklasse ***',
      '*** Festlegung der Attributnamen ***',
      '*** Festlegung zu Grafting und Pruning ***',
      '*** Festlegung zu mehrfachen Kanten ***',
      '*** Weitere Festlegungen ***'
    ]);
    expect(german.body.textContent).toContain('Kommentaren ("//")');
    expect(Array.from(english.querySelectorAll('strong'), element => element.textContent)).toEqual([
      '*** Insert UML Diagram here ***',
      'Your Task:',
      '*** Definition of the fact class ***',
      '*** Definition for attribute names ***',
      '*** Definition for grafting and pruning ***',
      '*** Definition for multiple arcs ***',
      '*** Other Definitions ***'
    ]);
    expect(english.body.textContent).toContain('comments ("//")');
  });

  it('fills only empty descriptions and preserves existing text', () => {
    component.form.controls.descriptionDe.setValue('<p>Eigene Beschreibung</p>');
    component.form.controls.descriptionEn.setValue('<p><br></p>');
    component.form.controls.taskType.setValue('dfm');

    expect(component.form.controls.descriptionDe.value).toBe('<p>Eigene Beschreibung</p>');
    expect(component.form.controls.descriptionEn.value).toBe(DFM_DESCRIPTION_EN);
  });

  it('does not overwrite image-only descriptions', () => {
    component.form.controls.descriptionDe.setValue('<img src="diagram.png">');
    component.form.controls.descriptionEn.setValue('<p>&nbsp;</p>');
    component.form.controls.taskType.setValue('dfm');

    expect(component.form.controls.descriptionDe.value).toBe('<img src="diagram.png">');
    expect(component.form.controls.descriptionEn.value).toBe(DFM_DESCRIPTION_EN);
  });

  it('does not insert templates for another task type', () => {
    component.form.controls.taskType.setValue('sql');

    expect(component.form.controls.descriptionDe.value).toBe(' ');
    expect(component.form.controls.descriptionEn.value).toBe(' ');
  });

  it('removes only unchanged DFM templates when switching task type', () => {
    component.form.controls.taskType.setValue('dfm');
    component.form.controls.descriptionDe.setValue('<p>Bearbeitete Vorlage</p>');
    component.form.controls.taskType.setValue('sql');

    expect(component.form.controls.descriptionDe.value).toBe('<p>Bearbeitete Vorlage</p>');
    expect(component.form.controls.descriptionEn.value).toBe('');

    component.form.controls.taskType.setValue('dfm');
    expect(component.form.controls.descriptionDe.value).toBe('<p>Bearbeitete Vorlage</p>');
    expect(component.form.controls.descriptionEn.value).toBe(DFM_DESCRIPTION_EN);
  });

  it('does not insert templates when loading an existing DFM task', () => {
    component.originalEntity = {
      id: 1,
      organizationalUnitId: 1,
      title: 'Existing task',
      descriptionDe: '',
      descriptionEn: '',
      difficulty: 1,
      maxPoints: 1,
      taskType: 'dfm',
      status: 'DRAFT',
      moodleSynced: false,
      examTask: false,
      createdBy: null,
      createdDate: null,
      lastModifiedBy: null,
      lastModifiedDate: null
    };
    component.form.patchValue({...component.originalEntity, taskCategoryIds: []});

    expect(component.form.controls.descriptionDe.value).toBe('');
    expect(component.form.controls.descriptionEn.value).toBe('');
  });
});
