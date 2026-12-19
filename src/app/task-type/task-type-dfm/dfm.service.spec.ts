import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { TranslocoService, TranslocoTestingModule } from '@ngneat/transloco';

import { DfmService } from './dfm.service';
import { DfmGraph, DfmParseError } from './dfm-graph.model';
import { API_URL } from '../../app.config';
import { langInterceptor } from '../../auth';

describe('DfmService', () => {
  let service: DfmService;
  let httpTestingController: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {provide: API_URL, useValue: 'http://localhost'}
      ]
    });
    service = TestBed.inject(DfmService);
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpTestingController.verify());

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should send the model as plain text and return the graph', async () => {
    const graph: DfmGraph = {
      nodes: [{id: 'f', label: 'Sales', type: 'FACT', optional: false, details: ['Revenue']}],
      edges: []
    };

    const promise = service.parse('fact Sales { Revenue; };');

    const req = httpTestingController.expectOne('http://localhost/api/forward/dfm/api/dfm/parse');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toBe('fact Sales { Revenue; };');
    expect(req.request.headers.get('Content-Type')).toBe('text/plain');
    req.flush(graph);

    await expect(promise).resolves.toEqual(graph);
  });

  it('should validate a fragment without requesting a graph', async () => {
    const source = 'hierarchy h { a; }; dimension d { d - {shared} h; };';
    const promise = service.validateFragment(source);
    const req = httpTestingController.expectOne('http://localhost/api/forward/dfm/api/dfm/parse-fragment');

    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Content-Type')).toBe('text/plain');
    expect(req.request.body).toBe(source);
    req.flush(null, {status: 204, statusText: 'No Content'});

    await expect(promise).resolves.toBeUndefined();
  });

  it.each([400, 413])('should return fragment errors for status %s', async status => {
    jest.spyOn(console, 'error').mockImplementation();
    const promise = service.validateFragment('invalid');
    httpTestingController.expectOne('http://localhost/api/forward/dfm/api/dfm/parse-fragment')
      .flush({errors: [{message: 'Invalid fragment', line: 2, column: 3}]}, {status, statusText: 'Error'});

    await expect(promise).rejects.toMatchObject({
      errors: [{message: 'Invalid fragment', line: 2, column: 3}]
    });
  });

  it('should propagate fragment transport errors', async () => {
    jest.spyOn(console, 'error').mockImplementation();
    const promise = service.validateFragment('dimension D { D; };');
    httpTestingController.expectOne('http://localhost/api/forward/dfm/api/dfm/parse-fragment')
      .flush('error', {status: 503, statusText: 'Service Unavailable'});

    await expect(promise).rejects.not.toBeInstanceOf(DfmParseError);
  });

  it('should throw a parse error with position for invalid models', async () => {
    jest.spyOn(console, 'error').mockImplementation();

    const promise = service.parse('invalid');

    httpTestingController.expectOne('http://localhost/api/forward/dfm/api/dfm/parse')
      .flush({errors: [{message: 'Unexpected token', line: 1, column: 3}, {message: 'Missing ;', line: 2}]},
        {status: 400, statusText: 'Bad Request'});

    const error = await promise.catch(e => e);
    expect(error).toBeInstanceOf(DfmParseError);
    expect(error.message).toBe('Unexpected token\nMissing ;');
    expect(error.errors).toEqual([
      {message: 'Unexpected token', line: 1, column: 3},
      {message: 'Missing ;', line: 2, column: null}
    ]);
  });

  it('should rethrow a bad request without a list of errors', async () => {
    jest.spyOn(console, 'error').mockImplementation();

    const promise = service.parse('invalid');

    httpTestingController.expectOne('http://localhost/api/forward/dfm/api/dfm/parse')
      .flush({errors: []}, {status: 400, statusText: 'Bad Request'});

    const error = await promise.catch(e => e);
    expect(error).not.toBeInstanceOf(DfmParseError);
  });

  it('preserves diagnostic metadata but ignores malformed optional fields', async () => {
    jest.spyOn(console, 'error').mockImplementation();
    const diagnostic = {
      message: 'Expected ;', code: 'EXPECTED_SEMICOLON_CONNECTION', line: 1, column: 6,
      endLine: 1, endColumn: 6, sourceFragment: 'F - D', suggestedCorrection: 'F - D;'
    };
    const promise = service.parse('F - D');
    httpTestingController.expectOne('http://localhost/api/forward/dfm/api/dfm/parse')
      .flush({errors: [diagnostic, {
        message: 'Invalid', line: 2, column: 3, endLine: 1, endColumn: 1, sourceFragment: 5, suggestedCorrection: {}
      }]}, {status: 400, statusText: 'Bad Request'});
    const error = await promise.catch(e => e);
    expect(error.errors).toEqual([diagnostic, {message: 'Invalid', line: 2, column: 3}]);
  });

  it('should reject a graph containing a multiple recursive connection', async () => {
    jest.spyOn(console, 'error').mockImplementation();
    const graph: DfmGraph = {
      nodes: [{id: 'worker', label: 'worker', type: 'LEVEL', optional: false, details: []}],
      edges: [{source: 'worker', target: 'worker', connectionType: 'MULTIPLE', optional: true, label: 'role'}]
    };
    const promise = service.parse('dimension worker { worker (=[role]=) worker; };');
    httpTestingController.expectOne('http://localhost/api/forward/dfm/api/dfm/parse').flush(graph);
    await expect(promise).rejects.toThrow('Backend returned a multiple recursive connection.');
  });

  it('should rethrow other errors', async () => {
    jest.spyOn(console, 'error').mockImplementation();

    const promise = service.parse('fact A { x; };');

    httpTestingController.expectOne('http://localhost/api/forward/dfm/api/dfm/parse')
      .flush('error', {status: 503, statusText: 'Service Unavailable'});

    const error = await promise.catch(e => e);
    expect(error).not.toBeInstanceOf(DfmParseError);
  });
});

describe('DfmService language', () => {
  let service: DfmService;
  let httpTestingController: HttpTestingController;
  let translocoService: TranslocoService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TranslocoTestingModule.forRoot({translocoConfig: {availableLangs: ['en', 'de'], defaultLang: 'en'}})],
      providers: [
        provideHttpClient(withInterceptors([langInterceptor])),
        provideHttpClientTesting(),
        {provide: API_URL, useValue: 'http://localhost'}
      ]
    });
    service = TestBed.inject(DfmService);
    httpTestingController = TestBed.inject(HttpTestingController);
    translocoService = TestBed.inject(TranslocoService);
  });

  afterEach(() => httpTestingController.verify());

  it.each(['de', 'en'])('should request the errors in the active language %s', async language => {
    jest.spyOn(console, 'error').mockImplementation();
    translocoService.setActiveLang(language);

    const promise = service.parse('fact F { a b; };');

    const req = httpTestingController.expectOne('http://localhost/api/forward/dfm/api/dfm/parse');
    expect(req.request.headers.get('Accept-Language')).toBe(language);
    req.flush({errors: [{message: 'Fehler', line: 1, column: 12}]}, {status: 400, statusText: 'Bad Request'});

    const error = await promise.catch(e => e);
    expect(error.errors).toEqual([{message: 'Fehler', line: 1, column: 12}]);
  });

  it('should request fragment errors in the active language', async () => {
    jest.spyOn(console, 'error').mockImplementation();
    translocoService.setActiveLang('de');
    const promise = service.validateFragment('fact F { a b; };');
    const req = httpTestingController.expectOne('http://localhost/api/forward/dfm/api/dfm/parse-fragment');

    expect(req.request.headers.get('Accept-Language')).toBe('de');
    req.flush({errors: [{message: 'Fehler', line: 1, column: 12}]}, {status: 400, statusText: 'Bad Request'});
    await expect(promise).rejects.toBeInstanceOf(DfmParseError);
  });
});
