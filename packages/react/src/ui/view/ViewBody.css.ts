import {css} from '#styled-system/css'

const SCROLL_DRIVEN = '@supports (animation-timeline: scroll()) and (animation-range: 0% 100%)'

export const scrollArea = css({display: 'contents', timelineScope: '--sanity-sdk-scroll'})

export const scroller = css({
  minHeight: 0,
  scrollbarWidth: 'thin',
  scrollTimeline: '--sanity-sdk-scroll block',
})

export const scrollEdge = css({
  alignSelf: 'stretch',
  flexShrink: 0,
  position: 'relative',
  zIndex: 1,
  height: '0.5px',
  backgroundColor: 'rgb(from var(--sui-gray-500) r g b / 0.2)',
  opacity: 0,
  [SCROLL_DRIVEN]: {
    animation: 'sanity-sdk-scroll-edge linear both',
    animationTimeline: '--sanity-sdk-scroll',
  },
})

export const topEdge = css({
  '--toward': '1',
  'marginBottom': '-0.5px',
  'clipPath': 'inset(0 0 -12px 0)',
  [SCROLL_DRIVEN]: {animationRange: '0 32px'},
})

export const bottomEdge = css({
  '--toward': '-1',
  'marginTop': '-0.5px',
  'clipPath': 'inset(-12px 0 0 0)',
  [SCROLL_DRIVEN]: {animationDirection: 'reverse', animationRange: 'calc(100% - 32px) 100%'},
})
