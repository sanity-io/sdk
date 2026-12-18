import {describe, expect, it} from 'vitest'

import {createDocumentVersionsQuery, toDocumentVersions} from './documentVersionsQuery'

describe('createDocumentVersionsQuery', () => {
  it('gives each ID its own versionOf subquery with a matching parameter', () => {
    const {query, params} = createDocumentVersionsQuery(['a', 'b.c'])

    expect(query).toBe(
      '[*[sanity::versionOf($id0)] | order(_id asc){_id, _updatedAt},' +
        '*[sanity::versionOf($id1)] | order(_id asc){_id, _updatedAt}]',
    )
    expect(params).toEqual({id0: 'a', id1: 'b.c'})
  })
})

describe('toDocumentVersions', () => {
  it('sorts published, draft and release versions and reads the release name from the ID', () => {
    expect(
      toDocumentVersions([
        {_id: 'a.b', _updatedAt: '1'},
        {_id: 'drafts.a.b', _updatedAt: '2'},
        {_id: 'versions.r1.a.b', _updatedAt: '3'},
        {_id: 'versions.r2.a.b', _updatedAt: '4'},
      ]),
    ).toEqual({
      published: {_id: 'a.b', _updatedAt: '1'},
      draft: {_id: 'drafts.a.b', _updatedAt: '2'},
      versions: [
        {_id: 'versions.r1.a.b', _updatedAt: '3', releaseName: 'r1'},
        {_id: 'versions.r2.a.b', _updatedAt: '4', releaseName: 'r2'},
      ],
    })
  })

  it('returns an empty version list for a document with no versions', () => {
    expect(toDocumentVersions([])).toEqual({versions: []})
  })
})
