import {type SortOrderingItem} from '@sanity/types'

/**
 * Returns a sort term that moves null values to the requested end, or
 * `undefined` when the direction already puts them there.
 *
 * GROQ has no `nulls first` / `nulls last` keyword. By default `asc` sorts
 * nulls last and `desc` sorts nulls first, so a term is only needed when
 * `nulls` asks for the opposite. The term sorts ascending on
 * `select(defined(field) => …)` before the field's own term.
 */
function getNullsTerm({field, direction, nulls}: SortOrderingItem): string | undefined {
  if (!nulls) return undefined

  const dir = (direction || 'asc').toLowerCase()
  const needsOverride = (dir === 'desc' && nulls === 'last') || (dir === 'asc' && nulls === 'first')
  if (!needsOverride) return undefined

  const target = field.trim()
  return nulls === 'last'
    ? `select(defined(${target}) => 0, 1)`
    : `select(defined(${target}) => 1, 0)`
}

/**
 * Builds the GROQ `| order(…)` pipe for `orderings`, or an empty string when
 * no orderings are given. Honors each item's `nulls` option.
 *
 * @internal
 */
export function buildOrderClause(orderings: SortOrderingItem[] | undefined): string {
  if (!orderings) return ''

  const terms = orderings.flatMap((ordering) => {
    const fieldTerm = [ordering.field, (ordering.direction || '').toLowerCase()]
      .map((str) => str.trim())
      .filter(Boolean)
      .join(' ')
    const nullsTerm = getNullsTerm(ordering)
    return nullsTerm ? [nullsTerm, fieldTerm] : [fieldTerm]
  })

  return `| order(${terms.join(',')})`
}
