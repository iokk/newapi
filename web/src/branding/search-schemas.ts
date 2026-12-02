/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { z } from 'zod'

/**
 * Coerce scalar query values (?aff=1234, ?legacy=1, ?search=404, ?tag=4) into
 * strings while rejecting null/objects/arrays safely via `.catch(undefined)`.
 */
export const optionalSearchString = z
  .preprocess((value) => {
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      return String(value)
    }
    return undefined
  }, z.string().optional())
  .catch(undefined)

export const optionalSearchBoolean = z.boolean().optional().catch(undefined)

export const optionalSearchNumber = z.number().optional().catch(undefined)

export const brandSignInSearchSchema = z.object({
  redirect: optionalSearchString,
  aff: optionalSearchString,
  legacy: optionalSearchString,
})

export const brandSignUpSearchSchema = z.object({
  redirect: optionalSearchString,
  aff: optionalSearchString,
})

export const brandPricingSearchSchema = z.object({
  search: optionalSearchString,
  sort: optionalSearchString,
  vendor: optionalSearchString,
  group: optionalSearchString,
  quotaType: optionalSearchString,
  endpointType: optionalSearchString,
  tag: optionalSearchString,
  tokenUnit: z.enum(['M', 'K']).optional().catch(undefined),
  view: z.enum(['card', 'table']).optional().catch(undefined),
  rechargePrice: optionalSearchBoolean,
})
