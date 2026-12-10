import {describe, expect, it, onTestFinished, vi} from 'vitest'

import {screen} from '../../../test/test-utils'
import {panelRoot, renderInView, tileRoot} from '../../../test/views'
import * as AppTile from './AppTile'

describe('AppTile', () => {
  it("shows the view's title as a level 3 heading", () => {
    renderInView(
      <AppTile.Root>
        <AppTile.Header />
        <AppTile.Body>Drop Desk</AppTile.Body>
      </AppTile.Root>,
      tileRoot({title: 'Recent apps'}),
    )

    expect(screen.getByRole('heading', {level: 3, name: 'Recent apps'})).toBeInTheDocument()
    expect(screen.getByText('Drop Desk')).toBeInTheDocument()
  })

  it("sets data-size to the tile's size", () => {
    renderInView(<AppTile.Root data-testid="tile" />, tileRoot({size: 'small'}))

    expect(screen.getByTestId('tile')).toHaveAttribute('data-size', 'small')
  })

  it('throws when AppTile.Root renders in a panel view', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => consoleError.mockRestore())

    expect(() => renderInView(<AppTile.Root />, panelRoot())).toThrow(
      'useTile must be called inside a tile view, not a panel view',
    )
  })
})
