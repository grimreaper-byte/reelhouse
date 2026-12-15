// This TV's name in Reelhouse: a typed name tidied as the server tidies it, the name Reelhouse gives it (numbered
// as a second stick of the same model, or renamed elsewhere) kept, and the rename call.

import {ApiError} from '../src/api/http';
import {ReelhouseApi} from '../src/api/reelhouse';
import {cleanDeviceName, DEVICE_NAME_MAX, followServerName, nameProblem} from '../src/deviceName';
import {ProfileStore} from '../src/store/profileStore';
import {fakeFetch} from './fakeFetch';
import {memoryStore, PROFILE} from './profileStore.test';

const BASE = 'http://reelhouse.test:8599';

describe('a typed name', () => {
  test('line breaks, tabs and doubled spaces go, as Reelhouse would take them out', () => {
    expect(cleanDeviceName('  Living\nroom \t TV  ')).toBe('Living room TV');
    expect(cleanDeviceName('Bedroom')).toBe('Bedroom');
  });

  test('empty or too long is said before anything is sent', () => {
    expect(nameProblem('   ')).toBe('A name is required');
    expect(nameProblem('x'.repeat(DEVICE_NAME_MAX + 1))).toBe('A name can be up to 80 characters');
    expect(nameProblem('x'.repeat(DEVICE_NAME_MAX))).toBeNull();
    // Spaces that are taken out don't count.
    expect(nameProblem(` ${'x'.repeat(DEVICE_NAME_MAX)}  `)).toBeNull();
  });
});

describe('the name Reelhouse has for this TV', () => {
  test('a second stick of the same model was numbered: kept, so Settings and the remote answers say it', async () => {
    const kv = memoryStore();
    const store = new ProfileStore(kv);
    await store.save(PROFILE);
    await followServerName(store, {device: {id: 'abc', name: 'Amazon AFTCA002 (2)'}});
    expect(store.profile?.deviceName).toBe('Amazon AFTCA002 (2)');
    // Kept for the next start.
    expect((await new ProfileStore(kv).load())?.deviceName).toBe('Amazon AFTCA002 (2)');
  });

  test('the same name, or an older Reelhouse that sends none: nothing is written', async () => {
    const kv = memoryStore();
    const store = new ProfileStore(kv);
    await store.save(PROFILE);
    const update = jest.spyOn(store, 'update');
    await followServerName(store, {device: {id: 'abc', name: PROFILE.deviceName}});
    await followServerName(store, {});
    await followServerName(store, {device: null});
    expect(update).not.toHaveBeenCalled();
    expect(store.profile?.deviceName).toBe(PROFILE.deviceName);
  });

  test('signed out meanwhile: nothing comes back', async () => {
    const store = new ProfileStore(memoryStore());
    await followServerName(store, {device: {id: 'abc', name: 'Bedroom'}});
    expect(store.profile).toBeNull();
  });
});

describe('renaming', () => {
  const api = (answers: Parameters<typeof fakeFetch>[0]) => {
    const f = fakeFetch(answers);
    return {api: new ReelhouseApi({fetch: f.fetch, base: () => BASE, token: () => 'tok'}), calls: f.calls};
  };

  test('PATCH with the name; the answer is the name as Reelhouse keeps it', async () => {
    const {api: a, calls} = api({[`PATCH ${BASE}/api/me/devices/ab%2Fc`]: {body: {name: 'Bedroom'}}});
    await expect(a.renameDevice('ab/c', 'Bedroom')).resolves.toBe('Bedroom');
    expect(calls[0].body).toEqual({name: 'Bedroom'});
    expect(calls[0].headers.Authorization).toBe('Bearer tok');
    expect(calls[0].headers['X-Requested-With']).toBe('reelhouse');
  });

  test("another app's name: Reelhouse's reason, for the box to show", async () => {
    const {api: a} = api({
      [`PATCH ${BASE}/api/me/devices/abc`]: {status: 409, body: {error: 'Another of your apps is already called that'}},
    });
    await expect(a.renameDevice('abc', 'Pixel 8')).rejects.toEqual(
      new ApiError(409, 'Another of your apps is already called that'),
    );
  });
});
