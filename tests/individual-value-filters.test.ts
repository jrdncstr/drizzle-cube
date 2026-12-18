import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { QueryExecutor } from '../src/server/executor'
import { QueryValidationError } from '../src/server/query-validation-error'
import type { Cube, Filter } from '../src/server/types'
import { testSecurityContexts } from './helpers/enhanced-test-data'
import { getTestCubes } from './helpers/test-cubes'
import { createTestDatabaseExecutor } from './helpers/test-database'

describe('String dimensions that display multiple values', () => {
  let executor: QueryExecutor
  let cubes: Map<string, Cube>
  let close: () => void
  const member = 'Employees.labels'
  const display = 'Alpha | 25%_Beta'

  beforeAll(async () => {
    const db = await createTestDatabaseExecutor()
    close = db.close
    executor = new QueryExecutor(db.executor)
    cubes = await getTestCubes(['Employees'])
    const employees = cubes.get('Employees')
    if (!employees) throw new Error('Missing Employees fixture')
    cubes.set('Employees', {
      ...employees,
      dimensions: {
        ...employees.dimensions,
        labels: {
          name: 'labels',
          type: 'string',
          sql: sql`'Alpha | 25%_Beta'`,
          contains: match => sql`${match(sql`'Alpha'`)} OR ${match(sql`'25%_Beta'`)}`
        }
      }
    })
  })

  afterAll(() => close?.())

  async function labels(filters: Filter[]) {
    const result = await executor.execute(cubes, { dimensions: [member], filters }, testSecurityContexts.org1)
    return result.data
  }

  it('keeps the display value for selection and equality', async () => {
    expect(await labels([{ member, operator: 'equals', values: [display] }])).toEqual([{ [member]: display }])
    expect(await labels([{ member, operator: 'contains', values: ['a | 2'], compareAs: 'categoryKey' }])).toEqual([{ [member]: display }])
  })

  it('matches any literal substring within an individual value', async () => {
    expect(await labels([{ member, operator: 'contains', values: ['missing', '25%_b'] }])).toEqual([{ [member]: display }])
    expect(await labels([{ member, operator: 'contains', values: ['a | 2'] }])).toEqual([])
  })

  it('negates the entire predicate for multiple search terms', async () => {
    expect(await labels([{ member, operator: 'notContains', values: ['missing', 'pha'] }])).toEqual([])
    expect(await labels([{ member, operator: 'notContains', values: [display] }])).toEqual([{ [member]: display }])
  })

  it('rejects empty search terms before evaluating the predicate', async () => {
    await expect(labels([{ member, operator: 'contains', values: [''] }])).rejects.toThrow(QueryValidationError)
  })

  it('combines item matches with other conditions', async () => {
    expect(await labels([{ and: [
      { member, operator: 'contains', values: ['alpha'] },
      { member, operator: 'notContains', values: ['beta'] }
    ] }])).toEqual([])
  })
})
