import { Component, inject, Input, OnDestroy } from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators
} from '@angular/forms';
import { TranslocoDirective, TranslocoPipe } from '@ngneat/transloco';
import { Subscription } from 'rxjs';
import { ConfirmationService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { InputNumberModule } from 'primeng/inputnumber';
import { InputTextModule } from 'primeng/inputtext';
import { TooltipModule } from 'primeng/tooltip';

import { TaskTypeFormComponent } from '../task-type-form.component';
import { TaskForm } from '../task.form';
import { getDfmSyntaxIssue, tokenize } from './dfm-syntax.validator';
import { DfmModelEditorComponent } from './dfm-model-editor.component';
import { DfmSolutionPart, splitDfmSolution } from './dfm-solution-splitter';

interface TaskTypeForm {
  solution: FormControl<string | null>;
  evaluationCriteria: FormArray<EvaluationCriterionForm>;
}

interface EvaluationCriterionFormValue {
  name: string | null;
  points: number | null;
  subtree: string | null;
  partialSolution: boolean | null;
  allowIncorrectFactClass: boolean | null;
}

type EvaluationCriterionForm = FormGroup<{
  name: FormControl<string | null>;
  points: FormControl<number | null>;
  subtree: FormControl<string | null>;
  partialSolution: FormControl<boolean | null>;
  allowIncorrectFactClass: FormControl<boolean | null>;
}>;

@Component({
  selector: 'dke-task-type-dfm',
  standalone: true,
  imports: [
    ButtonModule,
    CheckboxModule,
    ConfirmDialogModule,
    DfmModelEditorComponent,
    InputNumberModule,
    InputTextModule,
    ReactiveFormsModule,
    TooltipModule,
    TranslocoDirective,
    TranslocoPipe
  ],
  providers: [ConfirmationService],
  templateUrl: './task-type-dfm.component.html'
})
export class TaskTypeDfmComponent extends TaskTypeFormComponent<TaskTypeForm> implements OnDestroy {

  readonly evaluationCriteria = new FormArray<EvaluationCriterionForm>([], [this.pointsTotalValidator()]);
  /** The criteria that evaluate the whole solution, which allow neither a partial solution nor a different fact. */
  wholeSolutionCriteria = new Set<EvaluationCriterionForm>();
  private parentMaxPointsSubscription?: Subscription;
  private readonly confirmationService = inject(ConfirmationService);

  constructor() {
    super();
  }

  @Input({required: false})
  override set parentForm(value: FormGroup<TaskForm> | undefined) {
    super.parentForm = value;
    this.parentMaxPointsSubscription?.unsubscribe();
    this.parentMaxPointsSubscription = value?.controls.maxPoints.valueChanges.subscribe(() =>
      this.evaluationCriteria.updateValueAndValidity()
    );
    this.evaluationCriteria.updateValueAndValidity({emitEvent: false});
  }

  override get parentForm(): FormGroup<TaskForm> | undefined {
    return super.parentForm;
  }

  override set formData(data: unknown) {
    this.evaluationCriteria.clear({emitEvent: false});
    for (const criterion of this.readCriteria(data))
      this.evaluationCriteria.push(this.createCriterionForm(criterion), {emitEvent: false});
    super.formData = data;
  }

  protected override initForm(): void {
    this.form.addControl('solution', new FormControl<string | null>(null, [
      this.nonBlankValidator,
      Validators.maxLength(5000),
      this.dfmSyntaxValidator(false)
    ]));
    this.form.addControl('evaluationCriteria', this.evaluationCriteria);
    this.form.valueChanges.subscribe(() => this.updateWholeSolutionCriteria());
  }

  addEvaluationCriterion(): void {
    this.evaluationCriteria.push(this.createCriterionForm());
    this.evaluationCriteria.markAsDirty();
  }

  removeEvaluationCriterion(index: number): void {
    this.evaluationCriteria.removeAt(index);
    this.evaluationCriteria.markAsDirty();
  }

  removeAllEvaluationCriteria(): void {
    this.confirmationService.confirm({
      header: this.translationService.translate('taskTypes.dfm.deleteCriteria.confirmHeader'),
      message: this.translationService.translate('taskTypes.dfm.deleteCriteria.confirmMessage'),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: this.translationService.translate('taskTypes.dfm.deleteCriteria.delete'),
      rejectLabel: this.translationService.translate('taskTypes.dfm.deleteCriteria.cancel'),
      accept: () => {
        this.evaluationCriteria.clear();
        this.evaluationCriteria.markAsDirty();
      }
    });
  }

  /**
   * Replaces the evaluation criteria with one criterion per part of the solution. The points are not assigned.
   *
   * @param solution A solution without syntax errors.
   */
  splitSolution(solution: string): void {
    const parts = splitDfmSolution(solution);
    if (!parts.length)
      return;
    if (!this.evaluationCriteria.length) {
      this.replaceCriteria(parts);
      return;
    }

    this.confirmationService.confirm({
      header: this.translationService.translate('taskTypes.dfm.split.confirmHeader'),
      message: this.translationService.translate('taskTypes.dfm.split.confirmMessage'),
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: this.translationService.translate('taskTypes.dfm.split.replace'),
      rejectLabel: this.translationService.translate('taskTypes.dfm.split.cancel'),
      accept: () => this.replaceCriteria(parts)
    });
  }

  ngOnDestroy(): void {
    this.parentMaxPointsSubscription?.unsubscribe();
  }

  private updateWholeSolutionCriteria(): void {
    // whitespace and comments do not make a submodel differ from the solution
    const normalize = (model: string | null) => JSON.stringify(tokenize(model ?? '').map(token => token.value));
    const solution = this.form.controls.solution.value?.trim() ? normalize(this.form.controls.solution.value) : null;
    this.wholeSolutionCriteria = new Set(this.evaluationCriteria.controls.filter(
      criterion => normalize(criterion.controls.subtree.value) === solution));
    for (const criterion of this.wholeSolutionCriteria) {
      for (const option of [criterion.controls.partialSolution, criterion.controls.allowIncorrectFactClass]) {
        if (option.value)
          option.setValue(false);
      }
    }
  }

  private replaceCriteria(parts: DfmSolutionPart[]): void {
    const occurrences = new Map<string, number>();
    this.evaluationCriteria.clear({emitEvent: false});
    for (const part of parts) {
      const name = this.translationService.translate<string>(`taskTypes.dfm.split.${part.kind}`, {name: part.name});
      // several connections may join the same fact and dimension
      const occurrence = (occurrences.get(name) ?? 0) + 1;
      occurrences.set(name, occurrence);
      const criterion = this.createCriterionForm({
        name: occurrence > 1 ? `${name} (${occurrence})` : name,
        points: null,
        subtree: part.subtree,
        partialSolution: false,
        allowIncorrectFactClass: false
      });
      criterion.controls.points.markAsTouched({onlySelf: true});
      criterion.controls.subtree.markAsTouched({onlySelf: true});
      this.evaluationCriteria.push(criterion, {emitEvent: false});
    }
    this.evaluationCriteria.markAsDirty();
    this.evaluationCriteria.updateValueAndValidity();
  }

  private readCriteria(data: unknown): EvaluationCriterionFormValue[] {
    if (typeof data !== 'object' || data === null || !('evaluationCriteria' in data) ||
      !Array.isArray(data.evaluationCriteria))
      return [];

    return data.evaluationCriteria.map(value => {
      const criterion = typeof value === 'object' && value !== null
        ? value as Record<string, unknown>
        : {};
      return {
        name: typeof criterion['name'] === 'string' ? criterion['name'] : null,
        points: typeof criterion['points'] === 'number' ? criterion['points'] : null,
        subtree: typeof criterion['subtree'] === 'string' ? criterion['subtree'] : null,
        partialSolution: typeof criterion['partialSolution'] === 'boolean' ? criterion['partialSolution'] : false,
        allowIncorrectFactClass: typeof criterion['allowIncorrectFactClass'] === 'boolean'
          ? criterion['allowIncorrectFactClass']
          : false
      };
    });
  }

  private createCriterionForm(value?: EvaluationCriterionFormValue): EvaluationCriterionForm {
    return new FormGroup({
      name: new FormControl<string | null>(value?.name ?? '', [this.nonBlankValidator, Validators.maxLength(255)]),
      points: new FormControl<number | null>(value?.points ?? null, [Validators.required, Validators.min(0)]),
      subtree: new FormControl<string | null>(value?.subtree ?? '', [
        this.nonBlankValidator,
        Validators.maxLength(5000),
        this.dfmSyntaxValidator(true)
      ]),
      partialSolution: new FormControl<boolean | null>(value?.partialSolution ?? false),
      allowIncorrectFactClass: new FormControl<boolean | null>(value?.allowIncorrectFactClass ?? false)
    });
  }

  private readonly nonBlankValidator: ValidatorFn = (control: AbstractControl): ValidationErrors | null =>
    typeof control.value === 'string' && control.value.trim().length > 0 ? null : {required: true};

  private dfmSyntaxValidator(fragment: boolean): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const value = control.value;
      if (typeof value !== 'string' || value.trim().length === 0)
        return null;
      const issue = getDfmSyntaxIssue(value, {fragment});
      return issue ? {dfmSyntax: issue} : null;
    };
  }

  private pointsTotalValidator(): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const criteria = control as FormArray<EvaluationCriterionForm>;
      if (criteria.length === 0)
        return null;

      const pointControls = criteria.controls.map(criterion => criterion.controls.points);
      if (pointControls.some(points => points.invalid || points.value === null || !Number.isFinite(points.value)))
        return null;

      const maxPoints = this.parentForm?.controls.maxPoints.value;
      if (maxPoints === null || maxPoints === undefined)
        return null;

      const total = pointControls.reduce((sum, points) => sum + (points.value ?? 0), 0);
      return Math.round(total * 100) === Math.round(maxPoints * 100)
        ? null
        : {pointsTotalMismatch: true};
    };
  }
}
