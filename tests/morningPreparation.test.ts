import { describe,it,expect } from 'vitest';
import { authorizedMorningJob } from '../server/morningPreparation';
describe('morning job access',()=>{
  const secret='a'.repeat(48);
  it('fails closed for absent/weak/wrong credentials',()=>{
    expect(authorizedMorningJob(undefined,secret)).toBe(false);
    expect(authorizedMorningJob('Bearer short','short')).toBe(false);
    expect(authorizedMorningJob('Bearer '+ 'b'.repeat(48),secret)).toBe(false);
    expect(authorizedMorningJob('Bearer '+secret,undefined)).toBe(false);
    expect(authorizedMorningJob('Bearer '+secret,secret)).toBe(true);
  });
});