import {ApiError, NetworkError, requestHeaders, requestJson, USER_AGENT} from '../src/api/http';
import {fakeFetch} from './fakeFetch';

describe('requestHeaders', () => {
  it('always sends X-Requested-With and the app, a token and a JSON type only when there are some', () => {
    expect(requestHeaders({})).toEqual({
      Accept: 'application/json',
      'X-Requested-With': 'reelhouse',
      'User-Agent': USER_AGENT,
    });
    const h = requestHeaders({token: 't0k', body: {a: 1}});
    expect(h.Authorization).toBe('Bearer t0k');
    expect(h['Content-Type']).toBe('application/json');
    expect(USER_AGENT).toMatch(/^Reelhouse-Vega\/\d+\.\d+\.\d+$/);
  });
});

describe('requestJson', () => {
  const url = 'http://r:8484/api/x';

  it('reads a JSON answer and sends the body as JSON', async () => {
    const {fetch, calls} = fakeFetch({[`POST ${url}`]: {body: {ok: true}}});
    expect(await requestJson(fetch, url, {method: 'POST', body: {n: 2}})).toEqual({ok: true});
    expect(calls[0].body).toEqual({n: 2});
  });

  it('sends {} for a change without a body, nothing for a GET', async () => {
    const {fetch, calls} = fakeFetch({[`POST ${url}`]: {body: {}}, [`GET ${url}`]: {body: {}}});
    await requestJson(fetch, url, {method: 'POST'});
    await requestJson(fetch, url);
    expect(calls[0].body).toEqual({});
    expect(calls[1].body).toBeUndefined();
  });

  it("gives Reelhouse's own error message", async () => {
    const {fetch} = fakeFetch({[`GET ${url}`]: {status: 401, body: {error: 'That pairing code is wrong'}}});
    await expect(requestJson(fetch, url)).rejects.toEqual(new ApiError(401, 'That pairing code is wrong'));
  });

  it('says what answered when the error has no message', async () => {
    const {fetch} = fakeFetch({[`GET ${url}`]: {status: 502, body: '<html>Bad gateway</html>'}});
    await expect(requestJson(fetch, url)).rejects.toMatchObject({status: 502, message: 'Reelhouse answered 502'});
  });

  it('turns no network into a NetworkError', async () => {
    const {fetch} = fakeFetch({[`GET ${url}`]: {fail: 'Network request failed'}});
    await expect(requestJson(fetch, url)).rejects.toEqual(new NetworkError('Network request failed'));
  });

  it('gives up after the time limit', async () => {
    const {fetch} = fakeFetch({[`GET ${url}`]: {hang: true}});
    await expect(requestJson(fetch, url, {timeoutMs: 20})).rejects.toEqual(new NetworkError('No answer within 1 s'));
  });

  it('takes an empty success answer as {}', async () => {
    const {fetch} = fakeFetch({[`POST ${url}`]: {status: 204}});
    expect(await requestJson(fetch, url, {method: 'POST'})).toEqual({});
  });
});
