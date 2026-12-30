import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTransloco, TranslocoTestingModule } from '@ngneat/transloco';
import { FormArray, FormControl, FormGroup, UntypedFormGroup } from '@angular/forms';
import { By } from '@angular/platform-browser';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TreeNode, ConfirmationService } from 'primeng/api';
import { ConfirmDialog } from 'primeng/confirmdialog';
import { Tooltip } from 'primeng/tooltip';

import { DfmModelEditorComponent } from './dfm-model-editor.component';
import { TaskTypeDfmComponent } from './task-type-dfm.component';
import { StatusEnum } from '../../api';
import { TranslationLoaderService } from '../../translation-loader.service';
import { TaskForm } from '../task.form';

describe('TaskTypeDfmComponent', () => {
  let component: TaskTypeDfmComponent;
  let fixture: ComponentFixture<TaskTypeDfmComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TaskTypeDfmComponent],
      providers: [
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
    .overrideComponent(TaskTypeDfmComponent, {set: {template: ''}})
    .compileComponents();

    fixture = TestBed.createComponent(TaskTypeDfmComponent);
    component = fixture.componentInstance;
    component.formGroup = new UntypedFormGroup({});
    component.parentForm = createParentForm(10);
    component.formData = null;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should not add grading settings for exam tasks', () => {
    component.parentForm!.controls.examTask.setValue(true);

    expect(component.form.contains('allowGrading')).toBe(false);
  });

  it('should add and remove evaluation criteria', () => {
    component.addEvaluationCriterion();

    expect(component.evaluationCriteria.length).toBe(1);
    expect(component.evaluationCriteria.at(0).controls.subtree.touched).toBe(false);

    component.removeEvaluationCriterion(0);
    expect(component.evaluationCriteria.length).toBe(0);
  });

  it('should delete all criteria only after confirmation and update the form', () => {
    component.formData = {
      solution: 'fact Sales { amount; };',
      evaluationCriteria: [
        {name: 'First', points: 2, subtree: 'fact Sales { amount; };'},
        {name: 'Second', points: 3, subtree: 'fact Sales { amount; };'}
      ]
    };
    const confirm = jest.spyOn(fixture.debugElement.injector.get(ConfirmationService), 'confirm');
    const values: unknown[] = [];
    component.form.valueChanges.subscribe(value => values.push(value));

    component.removeAllEvaluationCriteria();

    expect(component.evaluationCriteria.length).toBe(2);
    expect(component.evaluationCriteria.pristine).toBe(true);
    expect(component.evaluationCriteria.hasError('pointsTotalMismatch')).toBe(true);
    confirm.mock.calls[0][0].accept!();

    expect(component.evaluationCriteria.length).toBe(0);
    expect(component.form.controls.evaluationCriteria.value).toEqual([]);
    expect(component.evaluationCriteria.dirty).toBe(true);
    expect(component.form.dirty).toBe(true);
    expect(component.evaluationCriteria.hasError('pointsTotalMismatch')).toBe(false);
    expect(values).toHaveLength(1);
  });

  it('should split the solution into criteria without points', () => {
    component.splitSolution('fact Sales { amount; }; dimension Time { Time; }; Sales - Time; Sales -[b]- Time;');

    expect(component.evaluationCriteria.controls.map(criterion => criterion.controls.name.value)).toEqual([
      'taskTypes.dfm.split.fact', 'taskTypes.dfm.split.dimension', 'taskTypes.dfm.split.connection',
      'taskTypes.dfm.split.connection (2)', 'taskTypes.dfm.split.solution'
    ]);
    expect(component.evaluationCriteria.controls.every(criterion => criterion.controls.points.value === null)).toBe(true);
    expect(component.evaluationCriteria.controls.every(criterion =>
      criterion.controls.points.touched && criterion.controls.points.hasError('required')
    )).toBe(true);
    expect(component.evaluationCriteria.controls.every(criterion =>
      criterion.controls.subtree.touched && !criterion.controls.subtree.hasError('required')
    )).toBe(true);
    expect(component.evaluationCriteria.dirty).toBe(true);
  });

  it('should distribute the maximum points and block splitting if they are too few', () => {
    const solution = 'fact Sales { amount; }; dimension Time { Time; }; Sales - Time;';
    component.form.controls.solution.setValue(solution);
    component.splitOptions.controls.autoPoints.setValue(true);
    expect(component.splitBlockedReason).toBeNull();

    component.splitSolution(solution);

    expect(component.evaluationCriteria.controls.map(criterion => criterion.controls.points.value))
      .toEqual([3, 3, 2, 2]);
    expect(component.evaluationCriteria.errors).toBeNull();

    component.parentForm!.controls.maxPoints.setValue(3);
    expect(component.splitBlockedReason).toBeTruthy();
    component.splitOptions.controls.withoutSolution.setValue(true);
    expect(component.splitBlockedReason).toBeNull();
  });

  it('should reject decimal criterion points', () => {
    component.formData = {
      solution: 'fact Sales { amount; };',
      evaluationCriteria: [{name: 'Revenue', points: 2.5, subtree: 'fact Sales { amount; };'}]
    };

    const points = component.evaluationCriteria.at(0).controls.points;
    expect(points.hasError('wholeNumber')).toBe(true);
    expect(points.touched).toBe(true);
  });

  it('should replace existing criteria only after confirmation', () => {
    const confirm = jest.spyOn(fixture.debugElement.injector.get(ConfirmationService), 'confirm');
    component.addEvaluationCriterion();

    component.splitSolution('fact Sales { amount; };');

    expect(component.evaluationCriteria.at(0).controls.subtree.value).toBe('');
    confirm.mock.calls[0][0].accept!();
    expect(component.evaluationCriteria.length).toBe(2);
    expect(component.evaluationCriteria.at(0).controls.subtree.value).toBe('fact Sales { amount; };');
    expect(component.evaluationCriteria.controls.every(criterion => criterion.controls.points.touched)).toBe(true);
    expect(component.evaluationCriteria.controls.every(criterion => criterion.controls.subtree.touched)).toBe(true);
  });

  it('requires a submodel for generated dimensions, hierarchies and connections with references', () => {
    component.splitSolution([
      'fact F { a; };',
      'dimension D { D - {shared} H; };',
      'dimension E { E - {shared} H; };',
      'hierarchy H { level - {cross} C; };',
      'dimension G { G - {cross} C; };',
      'hierarchy C { value; };',
      'F - D;', 'F - E;', 'F - G;'
    ].join('\n'));

    const controls = component.evaluationCriteria.controls;
    expect(controls).toHaveLength(10);
    for (const index of [1, 2, 3, 4, 6, 7, 8]) {
      expect(controls[index].controls.name.value).toBeTruthy();
      expect(controls[index].controls.subtree.value).toBe('');
      expect(controls[index].controls.subtree.touched).toBe(true);
      expect(controls[index].controls.subtree.hasError('required')).toBe(true);
    }
    expect(controls[5].controls.subtree.value).toBe('hierarchy C { value; };');
    expect(controls[9].controls.subtree.value).toContain('fact F { a; };');
  });

  it('should disable the evaluation options only for criteria with the whole solution', () => {
    const solution = 'fact Sales { amount; }; dimension Time { Time; }; Sales - Time;';
    const options = {partialSolution: true, allowIncorrectFactClass: true};
    component.formData = {
      solution,
      evaluationCriteria: [
        {name: 'All', points: 5, subtree: `// all\n${solution}`, ...options},
        {name: 'Time', points: 5, subtree: 'dimension Time { Time; };', ...options}
      ]
    };
    const [whole, time] = component.evaluationCriteria.controls;

    expect(component.wholeSolutionCriteria.has(whole)).toBe(true);
    expect(whole.value).toMatchObject({partialSolution: false, allowIncorrectFactClass: false});
    expect(component.wholeSolutionCriteria.has(time)).toBe(false);
    expect(time.value).toMatchObject(options);

    time.controls.subtree.setValue(solution);
    expect(time.value).toMatchObject({partialSolution: false, allowIncorrectFactClass: false});

    component.form.controls.solution.setValue('fact Sales { total; };');
    expect(component.wholeSolutionCriteria.size).toBe(0);
  });

  it('should load evaluation criteria when editing a task', () => {
    component.formData = {
      solution: 'fact Sales { amount; }; dimension Time { Time; }; Sales - Time;',
      evaluationCriteria: [{
        name: 'Revenue',
        points: 10,
        subtree: 'fact Sales { amount; };',
        partialSolution: true,
        allowIncorrectFactClass: false
      }]
    };

    expect(component.evaluationCriteria.length).toBe(1);
    expect(component.evaluationCriteria.at(0).getRawValue()).toEqual({
      name: 'Revenue',
      points: 10,
          subtree: 'fact Sales { amount; };',
      partialSolution: true,
      allowIncorrectFactClass: false
    });
    expect(component.form.controls.evaluationCriteria.value).toEqual([{
      name: 'Revenue',
      points: 10,
          subtree: 'fact Sales { amount; };',
      partialSolution: true,
      allowIncorrectFactClass: false
    }]);
  });

  it('should allow no evaluation criteria', () => {
    component.formData = {
        solution: 'fact Sales { amount; };',
      evaluationCriteria: []
    };

    expect(component.evaluationCriteria.valid).toBe(true);
    expect(component.evaluationCriteria.errors).toBeNull();
  });

  it('should reject invalid criteria point totals', () => {
    component.formData = {
        solution: 'fact Sales { amount; };',
      evaluationCriteria: [{
        name: 'Revenue',
        points: 9,
        subtree: 'fact Sales { amount; };',
        partialSolution: false,
        allowIncorrectFactClass: false
      }]
    };

    expect(component.evaluationCriteria.hasError('pointsTotalMismatch')).toBe(true);
    expect(component.form.invalid).toBe(true);

    component.parentForm?.controls.maxPoints.setValue(9);
    expect(component.evaluationCriteria.hasError('pointsTotalMismatch')).toBe(false);
  });

  it('should validate DFM syntax and the solution length', () => {
    component.form.controls.solution.setValue(
      'fact Sales { amount; }; dimension Calendar { Calendar - Year - Month; }; Sales - Calendar;'
    );
    expect(component.form.controls.solution.valid).toBe(true);

    component.form.controls.solution.setValue('not a valid DFM model');
    expect(component.form.controls.solution.hasError('dfmSyntax')).toBe(true);

    component.form.controls.solution.setValue('x'.repeat(5001));
    expect(component.form.controls.solution.hasError('maxlength')).toBe(true);

    component.formData = {
      solution: 'fact Sales { amount; };',
      evaluationCriteria: [{
        name: 'Revenue',
        points: 10,
        subtree: 'not a valid DFM model',
        partialSolution: false,
        allowIncorrectFactClass: false
      }]
    };
    expect(component.evaluationCriteria.at(0).controls.subtree.hasError('dfmSyntax')).toBe(true);
  });

  it('should require a hierarchy to be referenced twice in the solution but not in a criterion', () => {
    const singleReference = 'hierarchy h { a; }; dimension d { d - {shared} h; };';
    component.form.controls.solution.setValue(singleReference);
    expect(component.form.controls.solution.hasError('dfmSyntax')).toBe(true);

    component.form.controls.solution.setValue(
      'hierarchy h { a; }; dimension d { d - x - {shared} h; d - y - {shared} h; };'
    );
    expect(component.form.controls.solution.valid).toBe(true);

    component.formData = {
      solution: 'fact Sales { amount; };',
      evaluationCriteria: [{
        name: 'Hierarchy',
        points: 10,
        subtree: singleReference,
        partialSolution: false,
        allowIncorrectFactClass: false
      }]
    };
    expect(component.evaluationCriteria.at(0).controls.subtree.hasError('dfmSyntax')).toBe(false);
  });

  it('should reject whitespace-only criterion names and submodels', () => {
    component.formData = {
      solution: 'fact Sales { amount; };',
      evaluationCriteria: [{
        name: '   ',
        points: 10,
        subtree: '   ',
        partialSolution: false,
        allowIncorrectFactClass: false
      }]
    };

    const criterion = component.evaluationCriteria.at(0);
    expect(criterion.controls.name.hasError('required')).toBe(true);
    expect(criterion.controls.subtree.hasError('required')).toBe(true);
  });
});

@Component({selector: 'dke-dfm-model-editor', standalone: true, template: ''})
class TestDfmModelEditorComponent {
  @Input() inputId = '';
  @Input() kind = '';
  @Input() control!: FormControl<string | null>;
  @Input() height = 0;
  @Input() loading = false;
  @Output() split = new EventEmitter<string>();
}

describe('TaskTypeDfmComponent template', () => {
  let fixture: ComponentFixture<TaskTypeDfmComponent>;
  let component: TaskTypeDfmComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        TaskTypeDfmComponent,
        NoopAnimationsModule,
        TranslocoTestingModule.forRoot({
          langs: {en: {taskTypes: {dfm: {
            fields: {
              points: 'Points',
              removeAllCriteria: 'Delete all evaluation criteria',
              removeCriterion: 'Remove criterion'
            },
            deleteCriteria: {
              confirmHeader: 'Delete all evaluation criteria',
              confirmMessage: 'Delete all criteria and points?',
              delete: 'Delete',
              cancel: 'Cancel'
            }
          }}, validation: {required: '{{field}} must not be empty!'}}},
          translocoConfig: {availableLangs: ['en'], defaultLang: 'en'},
          preloadLangs: true
        })
      ]
    }).overrideComponent(TaskTypeDfmComponent, {
      remove: {imports: [DfmModelEditorComponent]},
      add: {imports: [TestDfmModelEditorComponent]}
    }).compileComponents();

    fixture = TestBed.createComponent(TaskTypeDfmComponent);
    component = fixture.componentInstance;
    component.formGroup = new UntypedFormGroup({});
    component.formData = null;
    fixture.detectChanges();
  });

  it('disables the delete-all button when empty, loading or read-only', () => {
    const button = fixture.nativeElement.querySelector(
      'button[aria-label="Delete all evaluation criteria"]'
    ) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(fixture.debugElement.query(By.css('p-button[tooltipPosition="top"]')).injector.get(Tooltip).content)
      .toBe('Delete all evaluation criteria');

    component.addEvaluationCriterion();
    fixture.detectChanges();
    expect(button.disabled).toBe(false);

    const loading = jest.spyOn(component, 'loading', 'get').mockReturnValue(true);
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    loading.mockReturnValue(false);
    component.form.disable();
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
  });

  it('shows a tooltip on each individual criterion delete button', () => {
    component.addEvaluationCriterion();
    component.addEvaluationCriterion();
    fixture.detectChanges();

    const buttons = fixture.debugElement.queryAll(By.directive(Tooltip))
      .filter(element => element.injector.get(Tooltip).content === 'Remove criterion');
    expect(buttons).toHaveLength(2);
    expect(buttons.every(button =>
      button.nativeElement.querySelector('button[aria-label="Remove criterion"]')
    )).toBe(true);

    (buttons[0].nativeElement.querySelector('button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.evaluationCriteria.length).toBe(1);
  });

  it('applies the increased line height to both criterion inputs', () => {
    component.addEvaluationCriterion();
    fixture.detectChanges();

    const name = fixture.nativeElement.querySelector('#criterion-name-0') as HTMLInputElement;
    const points = fixture.nativeElement.querySelector('#criterion-points-0') as HTMLInputElement;
    expect(name.classList.contains('line-height-3')).toBe(true);
    expect(points.classList.contains('line-height-3')).toBe(true);
  });

  it('shows required point errors immediately after splitting and clears them when points are entered', () => {
    component.splitSolution('fact Sales { amount; };');
    fixture.detectChanges();

    const pointErrors = () => Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('p-inputnumber + small')
    ).map(error => error.textContent?.trim());

    expect(pointErrors()).toEqual(['Points must not be empty!', 'Points must not be empty!']);

    component.evaluationCriteria.at(0).controls.points.setValue(0);
    fixture.detectChanges();
    expect(pointErrors()).toEqual(['', 'Points must not be empty!']);

    component.addEvaluationCriterion();
    fixture.detectChanges();
    expect(pointErrors()).toEqual(['', 'Points must not be empty!']);
  });

  it('greys out both checkboxes for the whole solution and explains them', () => {
    component.form.controls.solution.setValue('fact Sales { amount; }; dimension Time { Time; }; '
      + 'dimension Shop { Shop; }; Sales - Time; Sales - Shop;');
    component.splitSolution(component.form.controls.solution.value!);
    fixture.detectChanges();

    for (const id of ['criterion-partial-', 'criterion-incorrect-class-']) {
      const boxes = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll(`input[id^="${id}"]`));
      expect(boxes.map(box => (box as HTMLInputElement).disabled)).toEqual([false, false, false, false, false, true]);
    }
    expect(fixture.debugElement.queryAll(By.css('.surface-ground .field-checkbox'))
      .filter(element => element.injector.get(Tooltip, null))).toHaveLength(12);
  });

  it('preserves criteria on cancellation and deletes them on confirmation', async () => {
    component.addEvaluationCriterion();
    component.addEvaluationCriterion();
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector(
      'button[aria-label="Delete all evaluation criteria"]'
    ) as HTMLButtonElement;

    button.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alertdialog"]')).toBeTruthy();
    expect(fixture.debugElement.query(By.directive(ConfirmDialog)).componentInstance.option('message'))
      .toBe('Delete all criteria and points?');
    expect(component.evaluationCriteria.length).toBe(2);
    (fixture.nativeElement.querySelector('.p-confirm-dialog-reject') as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.evaluationCriteria.length).toBe(2);

    button.click();
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.p-confirm-dialog-accept') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.evaluationCriteria.length).toBe(0);
    expect(button.disabled).toBe(true);
  });
});

function createParentForm(maxPoints: number): FormGroup<TaskForm> {
  return new FormGroup<TaskForm>({
    organizationalUnitId: new FormControl<number | null>(1),
    title: new FormControl<string | null>('DFM task'),
    descriptionDe: new FormControl<string | null>(''),
    descriptionEn: new FormControl<string | null>(''),
    difficulty: new FormControl<number | null>(1),
    maxPoints: new FormControl<number | null>(maxPoints),
    taskType: new FormControl<string | null>('dfm'),
    status: new FormControl<StatusEnum | null>(StatusEnum.DRAFT),
    taskGroupId: new FormControl<number | null>(null),
    taskCategoryIds: new FormArray<FormControl<TreeNode | null>>([]),
    examTask: new FormControl<boolean | null>(false),
    additionalData: new UntypedFormGroup({})
  });
}
