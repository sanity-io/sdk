import {describe, expect, it, onTestFinished, vi} from 'vitest'

import {fireEvent, screen} from '../../../test/test-utils'
import {panelRoot, renderInView, tileRoot} from '../../../test/views'
import * as AppPanel from './AppPanel'

describe('AppPanel', () => {
  it("shows the view's title as the panel heading", () => {
    renderInView(
      <AppPanel.Root>
        <AppPanel.Header />
        <AppPanel.Body>Trailhead Shell Jacket</AppPanel.Body>
      </AppPanel.Root>,
      panelRoot({title: 'Favorites'}),
    )

    expect(screen.getByRole('heading', {level: 2, name: 'Favorites'})).toBeInTheDocument()
    expect(screen.getByText('Trailhead Shell Jacket')).toBeInTheDocument()
  })

  it('calls onClose when Close panel is clicked', () => {
    const onClose = vi.fn()

    renderInView(
      <AppPanel.Root>
        <AppPanel.Header />
      </AppPanel.Root>,
      panelRoot({onClose}),
    )

    fireEvent.click(screen.getByRole('button', {name: 'Close panel'}))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('shows the Header title instead of the view title', () => {
    renderInView(
      <AppPanel.Root>
        <AppPanel.Header title="Starred documents" />
      </AppPanel.Root>,
      panelRoot({title: 'Favorites'}),
    )

    expect(screen.getByRole('heading', {name: 'Starred documents'})).toBeInTheDocument()
    expect(screen.queryByRole('heading', {name: 'Favorites'})).not.toBeInTheDocument()
  })

  it('shows its own actions beside the close button, named by closeLabel', () => {
    renderInView(
      <AppPanel.Root>
        <AppPanel.Header actions={<AppPanel.Button text="Clear all" />} closeLabel="Stäng" />
      </AppPanel.Root>,
      panelRoot(),
    )

    expect(screen.getByRole('button', {name: 'Clear all'})).toBeInTheDocument()
    expect(screen.getByRole('button', {name: 'Stäng'})).toBeInTheDocument()
  })

  it('hides a hidden Body', () => {
    renderInView(
      <AppPanel.Root>
        <AppPanel.Body hidden>Trailhead Shell Jacket</AppPanel.Body>
        <AppPanel.Body>Drop Desk</AppPanel.Body>
      </AppPanel.Root>,
      panelRoot(),
    )

    expect(screen.getByText('Trailhead Shell Jacket')).not.toBeVisible()
    expect(screen.getByText('Drop Desk')).toBeVisible()
  })

  it('throws when AppPanel.Root renders in a tile view', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    onTestFinished(() => consoleError.mockRestore())

    expect(() => renderInView(<AppPanel.Root />, tileRoot())).toThrow(
      'usePanel must be called inside a panel view, not a tile view',
    )
  })
})
