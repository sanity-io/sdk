import {describe, expect, it} from 'vitest'

import {buildOrderClause} from './buildOrderClause'

describe('buildOrderClause', () => {
  it('returns an empty string when no orderings are given', () => {
    expect(buildOrderClause(undefined)).toBe('')
  })

  it('builds field and direction terms', () => {
    expect(
      buildOrderClause([
        {field: 'releaseYear', direction: 'desc'},
        {field: 'title', direction: 'asc'},
      ]),
    ).toBe('| order(releaseYear desc,title asc)')
  })

  it('adds no term when nulls matches the direction default', () => {
    expect(
      buildOrderClause([
        {field: 'a', direction: 'asc', nulls: 'last'},
        {field: 'b', direction: 'desc', nulls: 'first'},
      ]),
    ).toBe('| order(a asc,b desc)')
  })

  it('moves nulls last for a descending sort', () => {
    expect(buildOrderClause([{field: 'releaseYear', direction: 'desc', nulls: 'last'}])).toBe(
      '| order(select(defined(releaseYear) => 0, 1),releaseYear desc)',
    )
  })

  it('moves nulls first for an ascending sort', () => {
    expect(buildOrderClause([{field: 'releaseYear', direction: 'asc', nulls: 'first'}])).toBe(
      '| order(select(defined(releaseYear) => 1, 0),releaseYear asc)',
    )
  })

  it('places each nulls term directly before its own field', () => {
    expect(
      buildOrderClause([
        {field: 'title', direction: 'asc'},
        {field: 'releaseYear', direction: 'desc', nulls: 'last'},
      ]),
    ).toBe('| order(title asc,select(defined(releaseYear) => 0, 1),releaseYear desc)')
  })

  it('normalizes direction case and trims the field', () => {
    expect(
      buildOrderClause([{field: ' releaseYear ', direction: 'DESC' as 'desc', nulls: 'last'}]),
    ).toBe('| order(select(defined(releaseYear) => 0, 1),releaseYear desc)')
  })
})
