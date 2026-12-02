import {type ApplicationWorkspace} from '@sanity/sdk'
import {describe, expect, expectTypeOf, it} from 'vitest'

import {
  type CanvasUrl,
  type CoreApplicationUrl,
  type DashboardUrl,
  type InstallationUrl,
  type MediaLibraryUrl,
  type StudioIntentUrl,
  type StudioUrl,
  type StudioWorkspaceUrl,
  UrlBuilder,
  urlFor,
} from './urlFor'

class AcmeDocumentUrlBuilder extends UrlBuilder {
  perspective(perspective: string): this {
    return this.edit((url) => url.searchParams.set('perspective', perspective))
  }

  panel(panelId: string): this {
    return this.edit((url) => {
      url.hash = `panel/${panelId}`
    })
  }
}

class AcmeUrlBuilder extends UrlBuilder {
  static readonly namespace = 'acme'

  context(contextId: string): this {
    return this.append('contexts', contextId)
  }

  document(documentId: string): AcmeDocumentUrlBuilder {
    return this.transitionTo(AcmeDocumentUrlBuilder, 'documents', documentId)
  }
}

class PersonaUrlBuilder extends UrlBuilder {
  static readonly namespace = 'persona'

  person(personId: string): this {
    return this.append('people', personId)
  }
}

class CanvasAliasUrlBuilder extends UrlBuilder {
  static readonly namespace = 'canvas'
}

describe('studio', () => {
  it('builds studio URLs', () => {
    expect(urlFor.studios().url()).toBe('/studios/')
    expect(urlFor.studios('studio-1').url()).toBe('/studios/studio-1')
  })

  it('builds studio URLs from a slug', () => {
    expect(urlFor.studios('marketing').url()).toBe('/studios/marketing')
  })

  it.each([
    {basePath: '/', expected: '/studios/studio-1'},
    {basePath: null, expected: '/studios/studio-1'},
    {basePath: '/production', expected: '/studios/studio-1/production'},
    {basePath: '/studio/production', expected: '/studios/studio-1/studio/production'},
  ])('builds a workspace URL from its base path $basePath', ({basePath, expected}) => {
    expect(urlFor.studios('studio-1').workspace({basePath}).url()).toBe(expected)
  })

  it('builds intent URLs inside a workspace at the root and at a base path', () => {
    const intent = {id: 'document-1', type: 'article'} as const

    expect(urlFor.studios('studio-1').workspace({basePath: '/'}).intent('edit', intent).url()).toBe(
      '/studios/studio-1/intent/edit/id=document-1;type=article/',
    )
    expect(
      urlFor.studios('studio-1').workspace({basePath: '/production'}).intent('edit', intent).url(),
    ).toBe('/studios/studio-1/production/intent/edit/id=document-1;type=article/')
  })

  it('builds edit intent URLs', () => {
    expect(
      urlFor
        .studios('studio-1')
        .workspace({basePath: '/production'})
        .intent('edit', {id: 'drafts.document-1', type: 'article'})
        .url(),
    ).toBe('/studios/studio-1/production/intent/edit/id=drafts.document-1;type=article/')

    expect(urlFor.studios('studio-1').intent('edit', {id: 'document-1', mode: 'focus'}).url()).toBe(
      '/studios/studio-1/intent/edit/id=document-1;mode=focus/',
    )
  })

  it('builds create and release intent URLs', () => {
    expect(
      urlFor.studios('studio-1').intent('create', {template: 'article', type: 'article'}).url(),
    ).toBe('/studios/studio-1/intent/create/template=article;type=article/')
    expect(urlFor.studios('studio-1').intent('release', {id: 'release-1'}).url()).toBe(
      '/studios/studio-1/intent/release/id=release-1/',
    )
  })

  it('adds perspectives and comments to intent URLs', () => {
    const intent = urlFor
      .studios('studio-1')
      .intent('edit', {id: 'document/1', type: 'press release'})

    expect(intent.perspective('release/1').url()).toBe(
      '/studios/studio-1/intent/edit/id=document%2F1;type=press%20release/?perspective=release%2F1',
    )
    expect(intent.comment('comment/1').url()).toBe(
      '/studios/studio-1/intent/edit/id=document%2F1;type=press%20release;inspect=sanity%2Fcomments;comment=comment%2F1/',
    )
  })

  it('replaces an earlier comment instead of stacking one', () => {
    expect(
      urlFor
        .studios('studio-1')
        .intent('edit', {id: 'document-1'})
        .comment('comment-1')
        .comment('comment-2')
        .url(),
    ).toBe(
      '/studios/studio-1/intent/edit/id=document-1;inspect=sanity%2Fcomments;comment=comment-2/',
    )
  })

  it('builds studio task URLs', () => {
    expect(urlFor.studios('studio-1').workspace({basePath: '/'}).task('task/1').url()).toBe(
      '/studios/studio-1?selectedTask=task%2F1',
    )
    expect(urlFor.studios('studio-1').intent('edit', {id: 'document-1'}).task('task-1').url()).toBe(
      '/studios/studio-1/intent/edit/id=document-1/?selectedTask=task-1',
    )
  })

  it('builds arbitrary studio paths', () => {
    expect(urlFor.studios('studio-1').path('custom', 'document/1').url()).toBe(
      '/studios/studio-1/custom/document/1',
    )
  })

  it('encodes studio and workspace identifiers', () => {
    expect(urlFor.studios('studio/1').workspace({basePath: '/main space'}).url()).toBe(
      '/studios/studio%2F1/main%20space',
    )
  })

  it('exposes studio-specific builder interfaces', () => {
    expectTypeOf(urlFor.studios()).toEqualTypeOf<DashboardUrl>()
    expectTypeOf(urlFor.studios('studio-1')).toEqualTypeOf<StudioUrl>()
    expectTypeOf(
      urlFor.studios('studio-1').workspace({basePath: '/'}),
    ).toEqualTypeOf<StudioWorkspaceUrl>()
    expectTypeOf(urlFor.studios('studio-1').workspace).toBeCallableWith({} as ApplicationWorkspace)
    expectTypeOf(
      urlFor.studios('studio-1').intent('edit', {id: 'document-1'}),
    ).toEqualTypeOf<StudioIntentUrl>()
  })
})

describe('coreApp', () => {
  it('builds collection and application URLs', () => {
    expect(urlFor.applications().url()).toBe('/applications/')
    expect(urlFor.applications('app-1').url()).toBe('/applications/app-1')
    expect(urlFor.applications('app-1').path('documents', 'document/1').url()).toBe(
      '/applications/app-1/documents/document/1',
    )
  })

  it('builds application URLs from a slug', () => {
    expect(urlFor.applications('inbox').url()).toBe('/applications/inbox')
  })

  it('appends a path that is already encoded without encoding it again', () => {
    expect(
      urlFor
        .applications('app-1')
        .encodedPath('structure/media.tag;id%2Cinspect%3Dsanity%252Fcomments')
        .url(),
    ).toBe('/applications/app-1/structure/media.tag;id%2Cinspect%3Dsanity%252Fcomments')
  })

  it('encodes only what a path cannot hold, and joins a path that starts with a slash once', () => {
    expect(urlFor.applications('app-1').encodedPath('//movies/caf%C3%A9 noir').url()).toBe(
      '/applications/app-1/movies/caf%C3%A9%20noir',
    )
  })

  it('leaves the URL as it is for an empty path', () => {
    expect(urlFor.applications('app-1').encodedPath('').url()).toBe('/applications/app-1')
  })

  it('exposes application-specific builder interfaces', () => {
    expectTypeOf(urlFor.applications()).toEqualTypeOf<DashboardUrl>()
    expectTypeOf(urlFor.applications('app-1')).toEqualTypeOf<CoreApplicationUrl>()
  })
})

describe('installation', () => {
  it('builds installation URLs at their slug', () => {
    expect(urlFor.installations('context').url()).toBe('/context')
    expect(urlFor.installations('my app').path('documents', 'document/1').url()).toBe(
      '/my%20app/documents/document/1',
    )
    expect(urlFor.installations('context').encodedPath('movies/caf%C3%A9').url()).toBe(
      '/context/movies/caf%C3%A9',
    )
  })

  it('exposes the installation builder interface', () => {
    expectTypeOf(urlFor.installations('context')).toEqualTypeOf<InstallationUrl>()
  })
})

describe('Media Library', () => {
  it('builds media library URLs', () => {
    expect(urlFor.mediaLibrary().url()).toBe('/media')
    expect(urlFor.mediaLibrary().asset('asset/1').url()).toBe('/media/assets/asset%2F1')
    expect(urlFor.mediaLibrary().collection('collection/1').url()).toBe(
      '/media/collections/collection%2F1',
    )
  })

  it('exposes the Media Library builder interface', () => {
    expectTypeOf(urlFor.mediaLibrary()).toEqualTypeOf<MediaLibraryUrl>()
  })
})

describe('Canvas', () => {
  it('builds Canvas URLs', () => {
    expect(urlFor.canvas().document('document/1').url()).toBe('/canvas/doc/document%2F1')
  })

  it('exposes the Canvas builder interface', () => {
    expectTypeOf(urlFor.canvas()).toEqualTypeOf<CanvasUrl>()
  })
})

describe('UrlBuilder', () => {
  it('returns relative and absolute URL forms', () => {
    const origin = 'https://dashboard.sanity.io'
    const builder = new UrlBuilder(new URL('/applications/app-1', origin))
    const absolute = new URL('/applications/app-1', origin)

    expect(builder.toString()).toBe('/applications/app-1')
    expect(builder.url()).toBe('/applications/app-1')
    expect(builder.toURL({origin})).toEqual(absolute)
    expect(builder.url({origin})).toBe(absolute.href)
  })

  it('keeps builders immutable', () => {
    const builder = new AcmeUrlBuilder(new URL('https://dashboard.sanity.io/acme'))

    builder.context('context-1')

    expect(builder.url()).toBe('/acme')
  })

  it('extends the URL builder with custom builder classes', () => {
    const extendedUrlFor = urlFor.extend({acme: AcmeUrlBuilder})
    const reextendedUrlFor = extendedUrlFor.extend({persona: PersonaUrlBuilder})

    expect(
      extendedUrlFor
        .acme()
        .context('context/1')
        .document('document/1')
        .perspective('published')
        .panel('review 1')
        .url(),
    ).toBe(
      '/acme/contexts/context%2F1/documents/document%2F1?perspective=published#panel/review%201',
    )
    expect(reextendedUrlFor.persona().person('person/1').url()).toBe('/persona/people/person%2F1')
    expect(reextendedUrlFor.acme().url()).toBe('/acme')
    expect(urlFor).not.toHaveProperty('acme')

    expectTypeOf(extendedUrlFor.acme()).toEqualTypeOf<AcmeUrlBuilder>()
    expectTypeOf(
      extendedUrlFor.acme().document('document-1'),
    ).toEqualTypeOf<AcmeDocumentUrlBuilder>()
    expectTypeOf(reextendedUrlFor.persona()).toEqualTypeOf<PersonaUrlBuilder>()
  })

  it('rejects duplicate URL namespaces', () => {
    const extendedUrlFor = urlFor.extend({acme: AcmeUrlBuilder})

    expect(() => urlFor.extend({canvas: AcmeUrlBuilder} as never)).toThrow(
      'URL builder "canvas" already exists',
    )
    expect(() => urlFor.extend({canvasAlias: CanvasAliasUrlBuilder})).toThrow(
      'URL namespace "canvas" already exists',
    )
    expect(() => extendedUrlFor.extend({acmeAlias: AcmeUrlBuilder})).toThrow(
      'URL namespace "acme" already exists',
    )
    expect(() => urlFor.extend({first: AcmeUrlBuilder, second: AcmeUrlBuilder})).toThrow(
      'URL namespace "acme" already exists',
    )
  })

  it('builds the home URL', () => {
    expect(urlFor.home().url()).toBe('/')
    expectTypeOf(urlFor.home()).toEqualTypeOf<DashboardUrl>()
  })
})
