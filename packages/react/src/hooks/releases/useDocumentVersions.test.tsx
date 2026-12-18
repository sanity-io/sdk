import {type DocumentVersions, getDocumentVersionsState} from '@sanity/sdk'
import {act, renderHook} from '@testing-library/react'
import {BehaviorSubject} from 'rxjs'
import {beforeEach, describe, expect, it, vi} from 'vitest'

import {ResourceProvider} from '../../context/ResourceProvider'
import {useDocumentVersions} from './useDocumentVersions'

vi.mock('@sanity/sdk', async () => {
  const actual = await vi.importActual('@sanity/sdk')
  return {...actual, getDocumentVersionsState: vi.fn()}
})

function mockStateSource(initial: DocumentVersions | undefined) {
  const subject = new BehaviorSubject<DocumentVersions | undefined>(initial)
  vi.mocked(getDocumentVersionsState).mockReturnValue({
    subscribe: (callback?: () => void) => {
      const subscription = subject.subscribe(() => callback?.())
      return () => subscription.unsubscribe()
    },
    getCurrent: () => subject.getValue(),
    observable: subject,
  })
  return subject
}

const wrapper = ({children}: {children: React.ReactNode}) => (
  <ResourceProvider projectId="p" dataset="d" fallback={<p>Loading...</p>}>
    {children}
  </ResourceProvider>
)

const handle = {documentId: 'drafts.a', documentType: 'book'}

describe('useDocumentVersions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('suspends until the first result, then resolves with it', async () => {
    const subject = mockStateSource(undefined)
    const {result} = renderHook(
      () => {
        try {
          return useDocumentVersions(handle)
        } catch (thrown) {
          return thrown
        }
      },
      {wrapper},
    )

    expect(result.current).toBeInstanceOf(Promise)
    const value: DocumentVersions = {draft: {_id: 'drafts.a', _updatedAt: '1'}, versions: []}
    subject.next(value)
    await expect(result.current).resolves.toEqual(value)
  })

  it('passes the handle with the resource from context and updates when the value changes', () => {
    const subject = mockStateSource({versions: []})
    const {result} = renderHook(() => useDocumentVersions(handle), {wrapper})

    expect(result.current).toEqual({versions: []})
    expect(getDocumentVersionsState).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        documentId: 'drafts.a',
        resource: expect.objectContaining({projectId: 'p', dataset: 'd'}),
      }),
    )

    const next: DocumentVersions = {
      versions: [{_id: 'versions.r1.a', _updatedAt: '2', releaseName: 'r1'}],
    }
    act(() => subject.next(next))
    expect(result.current).toEqual(next)
  })
})
