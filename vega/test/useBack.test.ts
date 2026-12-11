import {addBackHandler, BACK_OVERLAY, BACK_SCREEN, BACK_STACK, dispatchBack} from '../src/focus/useBack';

describe('the Back button', () => {
  const removals: (() => void)[] = [];
  const add = (handler: () => boolean, level: number) => removals.push(addBackHandler(handler, level));
  afterEach(() => removals.splice(0).forEach(r => r()));

  it('asks a menu first, then the screen, then the stack', () => {
    const asked: string[] = [];
    // Added in the order React runs effects: the screen's before the stack's that holds it.
    add(() => (asked.push('screen'), false), BACK_SCREEN);
    add(() => (asked.push('stack'), false), BACK_STACK);
    add(() => (asked.push('menu'), false), BACK_OVERLAY);
    expect(dispatchBack()).toBe(false);
    expect(asked).toEqual(['menu', 'screen', 'stack']);
  });

  it('stops at the first that deals with it', () => {
    const asked: string[] = [];
    add(() => (asked.push('stack'), true), BACK_STACK);
    add(() => (asked.push('screen'), true), BACK_SCREEN);
    expect(dispatchBack()).toBe(true);
    expect(asked).toEqual(['screen']);
  });

  it('asks the latest first on the same level, and forgets removed ones', () => {
    const asked: string[] = [];
    add(() => (asked.push('older'), false), BACK_OVERLAY);
    const remove = addBackHandler(() => (asked.push('newer'), true), BACK_OVERLAY);
    expect(dispatchBack()).toBe(true);
    remove();
    expect(dispatchBack()).toBe(false);
    expect(asked).toEqual(['newer', 'older']);
  });

  it('lets the app go back to the launcher when nothing deals with it', () => {
    expect(dispatchBack()).toBe(false);
  });
});
