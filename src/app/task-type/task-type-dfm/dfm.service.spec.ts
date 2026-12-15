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
});
