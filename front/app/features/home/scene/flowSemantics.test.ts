import { describe, expect, it } from 'vitest'
import { FLOWS } from './flowSemantics'
import { STATION_DEFS } from './stations'

describe('首页路段语义', () => {
  it('恰好 11 段，起止站与十站坐标表的编号一致', () => {
    const marksById = new Map(STATION_DEFS.map(({ id, mark }) => [id, mark]))
    expect(Object.fromEntries(FLOWS.map(({ id, from, to }) => [id, [marksById.get(from), marksById.get(to)]]))).toEqual({
      'harbor': ['①', '②'],
      'port-road': ['②', '③'],
      'trunk-tag': ['③', '④'],
      'furnace-feed': ['④', '④'],
      'trunk-embedding': ['④', '⑤'],
      'board-cable': ['⑤', '⑦'],
      'report-cable': ['⑦', '⑧'],
      'paper': ['⑧', '⑩'],
      'reflux': ['⑨', '①'],
      'reader-path': ['⑩', '⑨'],
      'search-branch': ['⑤', '⑥'],
    })
    expect(FLOWS).toHaveLength(11)
  })

  it('恰好 8 类实体，只读支线用空中载体成组运标签和向量', () => {
    const entities = new Set(FLOWS.flatMap(({ entity }) => typeof entity === 'string' ? [entity] : entity))
    expect(entities).toEqual(new Set(['feed', 'article', 'tag', 'embedding', 'clue', 'report', 'reader', 'candidate-feed']))
    const branch = FLOWS.find(({ id }) => id === 'search-branch')!
    expect(branch.entity).toEqual(['tag', 'embedding'])
    expect(branch.carrier).toBe('air')
  })

  it('④ 投料自环和打标来料共用同一速率和密度来源', () => {
    const incoming = FLOWS.find(({ id }) => id === 'trunk-tag')
    const feed = FLOWS.find(({ id }) => id === 'furnace-feed')
    expect(incoming).toMatchObject({ driver: 'tag', loadFrom: 'tag' })
    expect(feed).toMatchObject({ driver: incoming?.driver, loadFrom: incoming?.loadFrom })
  })
})
