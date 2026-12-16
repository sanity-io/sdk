import {WarningOutlineIcon} from '@sanity/icons/WarningOutline'
import {describe, expect, it, vi} from 'vitest'

import {fireEvent, render, screen} from '../../../test/test-utils'
import {ViewBanner} from './ViewBanner'
import {ViewBody} from './ViewBody'
import {ViewButton} from './ViewButton'
import {ViewFooter} from './ViewFooter'
import {ViewHeader} from './ViewHeader'

describe('ViewHeader', () => {
  it('shows the title as a heading at the given level', () => {
    render(<ViewHeader level={4} title="Watchlist" />)

    expect(screen.getByRole('heading', {level: 4, name: 'Watchlist'})).toBeInTheDocument()
  })

  it('shows the note beside the title, outside the heading', () => {
    render(<ViewHeader note="12 documents" title="Watchlist" />)

    expect(screen.getByRole('heading', {level: 2, name: 'Watchlist'})).toBeInTheDocument()
    expect(screen.getByText('12 documents')).toBeVisible()
  })

  it('shows actions and the content below the title', () => {
    render(
      <ViewHeader
        actions={<ViewButton text="Copy" />}
        below={<p>Spring drop: 3 documents left to review</p>}
        title="Watchlist"
      />,
    )

    expect(screen.getByRole('button', {name: 'Copy'})).toBeVisible()
    expect(screen.getByText('Spring drop: 3 documents left to review')).toBeVisible()
  })
})

describe('ViewBanner', () => {
  it('shows its message and action', () => {
    const onReview = vi.fn()

    render(
      <ViewBanner
        action={<ViewButton onClick={onReview} text="Review" />}
        icon={WarningOutlineIcon}
        tone="caution"
      >
        3 documents need review
      </ViewBanner>,
    )

    expect(screen.getByText('3 documents need review')).toBeVisible()
    fireEvent.click(screen.getByRole('button', {name: 'Review'}))
    expect(onReview).toHaveBeenCalledOnce()
  })
})

describe('ViewBody', () => {
  it('shows its content', () => {
    render(<ViewBody>Trailhead Shell Jacket</ViewBody>)

    expect(screen.getByText('Trailhead Shell Jacket')).toBeVisible()
  })
})

describe('ViewFooter', () => {
  it('shows its content', () => {
    render(
      <ViewFooter>
        <ViewButton text="Clear all" />
      </ViewFooter>,
    )

    expect(screen.getByRole('button', {name: 'Clear all'})).toBeVisible()
  })
})
