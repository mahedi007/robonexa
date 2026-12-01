import { describe, expect, it } from 'vitest';
import { parseEmbeddings } from '../src/embed';

describe('parseEmbeddings', () => {
  it('reads bge-style { shape, data: number[][] }', () => {
    expect(parseEmbeddings({ shape: [2, 2], data: [[1, 2], [3, 4]] })).toEqual([[1, 2], [3, 4]]);
  });
  it('reads OpenAI-style { data: [{ index, embedding }] } in index order', () => {
    expect(parseEmbeddings({ object: 'list', data: [
      { object: 'embedding', index: 1, embedding: [3, 4] },
      { object: 'embedding', index: 0, embedding: [1, 2] },
    ] })).toEqual([[1, 2], [3, 4]]);
  });
  it('returns null for unknown shapes', () => {
    expect(parseEmbeddings({ response: 'x' })).toBeNull();
    expect(parseEmbeddings(undefined)).toBeNull();
  });
});

import { rrf, rrfWeighted } from '../src/lexical';
describe('fusion', () => {
  it('equal RRF lets two lexical lists outvote dense', () => {
    expect(rrf([['A', 'B'], ['C'], ['C']])[0]).toBe('C');
  });
  it('weighted RRF keeps the dense winner on top', () => {
    expect(rrfWeighted([['A', 'B'], ['C'], ['C']], [1, 0.3, 0.3])[0]).toBe('A');
  });
});
